import { createHash } from 'node:crypto';
import type {
  DshLlmLike,
  EvolutionWindowMetrics,
  EvolvedConstraintRecord,
  L0PersonaFingerprint,
  PromptEvolvePayload,
  PromptEvolveResponse,
  RetrievePayload,
  RetrieveResponse,
  SidecarMeta,
  SteerPayload,
  SteerResponse,
  VolatileExperimentConfig,
} from '../../protocol/src/index.ts';
import { CompanionStorage, TOKENIZER_VERSION, buildFtsMatchExpr, tokenize } from '../../storage/src/index.ts';
import {
  GovernanceLedger,
  ProviderCircuitBreaker,
  type CreateThetaInput,
} from '../../governance/src/index.ts';
import {
  SparseCueEmitter,
  buildFrozenL0Prefix,
  compileAndLockL0Revision,
  sanitizeOutboundReply,
  type L0CompileInput,
} from '../../prompt/src/index.ts';
import {
  CompanionColdCompactor,
  executeRecallRead,
  extractMemoriesFromTurns,
  type DshSurfaceNodeView,
  type DshSurfaceSessionLike,
} from '../../memory/src/index.ts';
import { SidecarClient } from '../../sidecar-client/src/index.ts';
import type { CompanionLabConfig } from './config.ts';
import { InputDebouncer, type TimerScheduler } from './debounce.ts';
import { MinimalFastGate } from './fast-gate.ts';
import { IdentityBindingResolver } from './identity-resolver.ts';

export interface DshContextLike {
  on(event: string, listener: (...args: any[]) => unknown): () => void;
  effect?(cleanup: () => (() => void) | Promise<void>): void;
  llm?: DshLlmLike;
  systemPrompt?: {
    section(spec: { name: string; order: number; text: string | ((ctx: any) => string) }): () => void;
    context(spec: { name: string; order: number; text: (ctx: any) => string }): () => void;
  };
  tools?: {
    register(tool: {
      name: string;
      description: string;
      execute: (args: any, execCtx: any) => Promise<unknown>;
    }): () => void;
  };
}

export const name = 'dsh-companion-lab';
export const inject = ['sessions', 'systemPrompt', 'tools', 'llm'];

export class CompanionLabRuntime {
  readonly storage: CompanionStorage;
  readonly ledger: GovernanceLedger;
  readonly resolver: IdentityBindingResolver;
  readonly circuitBreaker: ProviderCircuitBreaker;
  readonly compactor: CompanionColdCompactor;
  readonly fastGate: MinimalFastGate;
  readonly debouncer: InputDebouncer;
  readonly sidecar: SidecarClient | null;
  private readonly llm?: DshLlmLike;
  private volatileExperiment: VolatileExperimentConfig;
  private readonly emitters = new Map<string, SparseCueEmitter>();

  constructor(
    cfg: CompanionLabConfig,
    deps: {
      readonly llm?: DshLlmLike;
      readonly sidecar?: SidecarClient;
      readonly nowMs?: () => number;
      readonly scheduler?: TimerScheduler;
    } = {},
  ) {
    this.storage = new CompanionStorage(cfg.dbPath);
    this.storage.open();
    this.ledger = new GovernanceLedger(this.storage);
    this.resolver = new IdentityBindingResolver(this.storage);
    this.circuitBreaker = new ProviderCircuitBreaker();
    this.compactor = new CompanionColdCompactor();
    this.fastGate = new MinimalFastGate(this.storage, cfg.fastGate);
    this.debouncer = new InputDebouncer(cfg.debounce, {
      nowMs: deps.nowMs,
      scheduler: deps.scheduler,
    });
    this.llm = deps.llm;
    this.volatileExperiment = cfg.experiment;
    this.sidecar =
      deps.sidecar ??
      (cfg.sidecar.enabled && cfg.sidecar.url
        ? new SidecarClient({ baseUrl: cfg.sidecar.url, authToken: cfg.sidecar.authToken })
        : null);
  }

  async compileAndLockL0(params: {
    readonly input: L0CompileInput;
    readonly nowIso: string;
    readonly llm?: DshLlmLike;
    readonly thetaTemplate?: Omit<CreateThetaInput, 'roleId' | 'authorEffectiveAt' | 'governanceLineage'> & {
      readonly governanceLineage: Omit<CreateThetaInput['governanceLineage'], 'l0Rev' | 'l0Hash'>;
    };
  }) {
    return compileAndLockL0Revision({
      storage: this.storage,
      input: params.input,
      nowIso: params.nowIso,
      llm: params.llm ?? this.llm,
      ledger: this.ledger,
      thetaTemplate: params.thetaTemplate,
    });
  }

  updateVolatileExperiment(next: Partial<VolatileExperimentConfig>): void {
    this.volatileExperiment = { ...this.volatileExperiment, ...next };
  }

  get experimentConfig(): VolatileExperimentConfig {
    return this.volatileExperiment;
  }

  getEmitter(sessionId: string): SparseCueEmitter {
    let emitter = this.emitters.get(sessionId);
    if (!emitter) {
      emitter = new SparseCueEmitter(this.volatileExperiment.maxCueChars);
      this.emitters.set(sessionId, emitter);
    }
    return emitter;
  }

  /**
   * Handle DSH `session/created` fork inheritance automatically.
   */
  onSessionCreated(session: {
    readonly id: string;
    readonly header?: {
      readonly isSeeded?: boolean;
      readonly parentSession?: string;
      readonly inheritedEventCount?: number;
    };
  }, nowIso: string): void {
    if (session.header?.isSeeded && session.header.parentSession) {
      const parentBinding = this.storage.getSessionBinding(session.header.parentSession);
      if (parentBinding) {
        this.storage.forkSessionBinding(
          session.header.parentSession,
          session.id,
          session.header.inheritedEventCount ?? 0,
          { nowIso },
        );
        // Clone parent's in-memory emitter handles so child won't re-inject already-in-prefix cards
        const parentEmitter = this.emitters.get(session.header.parentSession);
        if (parentEmitter) {
          this.emitters.set(
            session.id,
            new SparseCueEmitter(this.volatileExperiment.maxCueChars, parentEmitter.knownSurfaceHandles),
          );
        }
      }
    }
  }

  /**
   * Prepare per-turn sparse L3 `<cue>` by forwarding TS-tokenized queryTokens
   * to Python read-only FTS5 retrieval + steering.
   */
  async prepareTurnCue(params: {
    readonly sessionId: string;
    readonly turnNo: number;
    readonly userText: string;
    readonly traceId: string;
  }) {
    const identity = this.resolver.resolve(params.sessionId, {
      channelHint: 'dsh',
      externalUserId: '',
      messageText: params.userText,
    });
    const emitter = this.getEmitter(params.sessionId);
    const queryTokens = tokenize(params.userText);
    const queryFtsMatch = buildFtsMatchExpr(queryTokens);
    const seed = createHash('sha256')
      .update(`${params.sessionId}:${params.turnNo}:${this.volatileExperiment.scpMode}`)
      .digest('hex');

    const meta: SidecarMeta = {
      traceId: params.traceId,
      deterministicSeed: seed,
      algorithmId: 'baseline.fts_ppr_affect_v1',
      volatileParams: {
        scpMode: this.volatileExperiment.scpMode,
        temporalMode: this.volatileExperiment.temporalMode,
        transparencyLevel: this.volatileExperiment.transparencyLevel,
      },
      budgetMs: this.volatileExperiment.sidecarBudgetMs,
    };

    const retrievePayload: RetrievePayload = {
      scope: {
        roleId: identity.roleId,
        audienceId: identity.audienceId,
        allowedVisibilities: identity.allowedVisibilities,
        speakerPersonId: identity.speakerPersonId,
      },
      queryText: params.userText,
      queryTokens,
      queryFtsMatch,
      tokenizerVersion: TOKENIZER_VERSION,
      recentTurnTexts: [],
      alreadyInSurfaceHandles: emitter.knownSurfaceHandles,
      affectState: { valence: 0.2, arousal: 0.3, joy: 6, anger: 1, sorrow: 1, fear: 1 },
      candidateLimits: { maxInlineCards: 3, maxChars: this.volatileExperiment.maxCueChars },
      dbPath: '', // filled by caller when non-memory
    };

    const retrievalResult = this.sidecar
      ? await this.sidecar.callWithFallback<RetrievePayload, RetrieveResponse>(
          'memory.retrieve',
          meta,
          retrievePayload,
          () => ({ shouldEmit: false, skipReason: 'ts_fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
        )
      : null;

    const activeEvolved = this.storage
      .listEvolvedConstraints(identity.roleId, identity.audienceId, ['ACTIVE'])
      .map((c) => ({
        constraintId: c.constraintId,
        targetLayer: c.targetLayer,
        constraintText: c.constraintText,
      }));

    const steerPayload: SteerPayload = {
      turnNo: params.turnNo,
      fieldType: identity.fieldType,
      relationshipStage: 'familiar',
      affectState: { valence: 0.2, arousal: 0.3, energy: 75, sleepState: 'awake' },
      recentStyleTelemetry: {
        windowSize: 10,
        quirkRate: 0.1,
        targetQuirkRate: 0.15,
        meanChars: 35,
        stdChars: 18,
        questionEndingRate: 0.2,
        openingNgramRepeatRate: 0.1,
      },
      previousControllerState: {},
      candidateExpressionRules: [],
      userText: params.userText,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      scpCompetitionIndex: 0,
      isPlayfulTaskBanter: false,
      kActive: false,
      kTopTarget: null,
      activeEvolvedConstraints: activeEvolved,
    };

    const steerResult = this.sidecar
      ? await this.sidecar.callWithFallback<SteerPayload, SteerResponse>(
          'prompt.steer',
          { ...meta, algorithmId: 'baseline.schmitt_rotation_v1' },
          steerPayload,
          () => ({
            emitCue: false,
            skipReason: 'ts_fallback',
            cueDirectives: [],
            selectedRuleIds: [],
            exitIntentDetected: false,
            stateShift: null,
            nextControllerState: {},
          }),
        )
      : null;

    const cue = emitter.composeTurnCue({
      turnNo: params.turnNo,
      recallCards: retrievalResult?.data.cards ?? [],
      steeringDirectives: steerResult?.data.cueDirectives ?? [],
      exitIntentDetected: steerResult?.data.exitIntentDetected ?? false,
    });

    return { identity, cue, retrievalResult, steerResult };
  }

  /**
   * Idle maintenance loop:
   *   1. Extract-Before-Fold memory extraction + native DSH surfaceOp folding
   *   2. Field-coupled quasi-RSI prompt evolution (`prompt.evolve`) + governance snapshot logging
   */
  async runIdleMaintenance(params: {
    readonly roleId: string;
    readonly audienceId: string;
    readonly personId: string | null;
    readonly fieldType: 'public_group' | 'private_dm' | 'session_isolated';
    readonly nowIso: string;
    readonly traceId: string;
    readonly windowMetrics: EvolutionWindowMetrics;
    readonly baselineMetrics?: EvolutionWindowMetrics | null;
    readonly session?: DshSurfaceSessionLike;
    readonly scopeVisibility?: 'private_only' | 'group_public' | 'role_shared' | 'session_isolated';
    readonly candidateMutations?: PromptEvolvePayload['candidateMutations'];
    readonly enableLlmMutation?: boolean;
    readonly llm?: DshLlmLike;
    readonly thetaTemplate?: Omit<CreateThetaInput, 'roleId' | 'authorEffectiveAt'>;
  }): Promise<{
    readonly memoryFolded: boolean;
    readonly extractedHandles: readonly string[];
    readonly evolution: PromptEvolveResponse;
    readonly thetaHash: string | null;
  }> {
    let memoryFolded = false;
    const extractedHandles: string[] = [];

    if (params.session) {
      const foldRes = await this.compactor.runColdMaintenance({
        session: params.session,
        extractBeforeFold: async (extractSlice: readonly DshSurfaceNodeView[]) => {
          const out = await extractMemoriesFromTurns(
            {
              storage: this.storage,
              nodes: extractSlice,
              scope: {
                roleId: params.roleId,
                audienceId: params.audienceId,
                visibility:
                  params.scopeVisibility ??
                  (params.fieldType === 'private_dm'
                    ? 'private_only'
                    : params.fieldType === 'public_group'
                      ? 'group_public'
                      : 'session_isolated'),
                ownerPersonId: params.personId,
              },
              sessionId: params.session!.id,
              nowIso: params.nowIso,
            },
            params.llm ?? this.llm,
          );
          extractedHandles.push(...out.extractedHandles);
        },
        summarizeEpisode: async (extractSlice) => ({
          handle: `ep/${params.session!.id}_${Date.parse(params.nowIso) || 0}`,
          summary: extractSlice
            .slice(-4)
            .map((n) => n.text.trim())
            .filter(Boolean)
            .join(' / ')
            .slice(0, 220),
        }),
      });
      memoryFolded = foldRes.folded;
    }

    const activeL0 = this.storage.getActiveL0Revision(params.roleId);
    const l0Fingerprint: L0PersonaFingerprint = activeL0
      ? (JSON.parse(activeL0.fingerprintJson) as L0PersonaFingerprint)
      : {
          roleId: params.roleId,
          l0Hash: 'default_l0',
          casualCharMin: 10,
          casualCharMax: 42,
          deepCharMax: 120,
          targetQuirkRate: 0.14,
          bannedPhrases: ['作为一个AI'],
          hardTaboos: ['禁止条列说教'],
          antiGuiltRedline: '严禁内疚式挽留',
        };

    const evolutionMode = this.volatileExperiment.evolutionMode ?? 'observe';
    const existingConstraints = this.storage.listEvolvedConstraints(params.roleId, params.audienceId);
    const recentCycles = this.storage.listRecentEvolutionCycles(params.roleId, params.audienceId, 6);
    const recentCycleTimestamps = recentCycles.map((c) => c.createdAt);
    let prevSafetyScore: number | null = null;
    if (recentCycles.length > 0) {
      try {
        const lastVec = JSON.parse(recentCycles[recentCycles.length - 1].inputSummaryJson) as { safety?: unknown };
        if (typeof lastVec?.safety === 'number' && Number.isFinite(lastVec.safety)) {
          prevSafetyScore = lastVec.safety;
        }
      } catch {
        prevSafetyScore = null;
      }
    }

    const activeLlm = params.llm ?? this.llm;
    const candidateMutations: Array<{
      readonly targetLayer: 'L1' | 'L3';
      readonly originDeficit: string;
      readonly constraintText: string;
      readonly parentConstraintId?: string | null;
      readonly generation?: number;
    }> = [...(params.candidateMutations ?? [])];

    if (activeLlm && params.enableLlmMutation !== false && evolutionMode !== 'off') {
      const liveDeficits = new Set(
        existingConstraints
          .filter((c) => c.status === 'PROPOSED' || c.status === 'ACTIVE')
          .map((c) => c.originDeficit),
      );
      const explicitDeficits = new Set(candidateMutations.map((c) => c.originDeficit));
      const prunedAncestors = new Map<string, EvolvedConstraintRecord>();
      for (const c of existingConstraints) {
        if (c.status !== 'PRUNED' || liveDeficits.has(c.originDeficit) || explicitDeficits.has(c.originDeficit)) {
          continue;
        }
        const cur = prunedAncestors.get(c.originDeficit);
        if (!cur || c.generation >= cur.generation) {
          prunedAncestors.set(c.originDeficit, c);
        }
      }
      for (const parent of prunedAncestors.values()) {
        try {
          const resp = await activeLlm.complete({
            system:
              '你是场域约束变异生成器（mutate_constraint_rewrite）。严禁生成操纵、内疚挽留或覆盖核心性格的文案。仅输出 JSON 对象 {"constraintText": "..."}。',
            prompt: JSON.stringify({
              task: 'mutate_constraint_rewrite',
              originDeficit: parent.originDeficit,
              targetLayer: parent.targetLayer,
              parentText: parent.constraintText,
              pruneReason: parent.pruneReason ?? 'unknown',
              generation: parent.generation + 1,
              l0HardTaboos: l0Fingerprint.hardTaboos,
            }),
            temperature: 0.3,
            maxTokens: 256,
            responseFormat: 'json',
          });
          const raw = resp.text.trim();
          const start = raw.indexOf('{');
          const end = raw.lastIndexOf('}');
          if (start >= 0 && end > start) {
            const obj = JSON.parse(raw.slice(start, end + 1)) as { constraintText?: unknown };
            const rewritten = String(obj.constraintText ?? '').trim();
            if (rewritten && rewritten !== parent.constraintText) {
              candidateMutations.push({
                targetLayer: parent.targetLayer,
                originDeficit: parent.originDeficit,
                constraintText: rewritten,
                parentConstraintId: parent.constraintId,
                generation: parent.generation + 1,
              });
            }
          }
        } catch {
          // Graceful fallback to Python multi-generation strategy ladder
        }
      }
    }

    const evolvePayload: PromptEvolvePayload = {
      roleId: params.roleId,
      audienceId: params.audienceId,
      personId: params.personId,
      fieldType: params.fieldType,
      mode: evolutionMode,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      windowMetrics: params.windowMetrics,
      baselineMetrics: params.baselineMetrics ?? null,
      l0Fingerprint,
      existingConstraints,
      cycleIndex: recentCycles.length + 1,
      cooldownCycles: 3,
      recentCycleTimestamps,
      prevSafetyScore,
      candidateMutations,
    };

    const seed = createHash('sha256')
      .update(`${params.roleId}:${params.audienceId}:${params.nowIso}:${evolutionMode}`)
      .digest('hex');

    const fallbackResponse = (reason: string): PromptEvolveResponse => ({
      mode: evolutionMode,
      homeostaticVector: {
        maintenance: 0.5,
        engagementDepth: params.windowMetrics.engagementDepth,
        criterionAlignment: params.windowMetrics.criterionAlignment,
        safety: Math.max(0, 1 - params.windowMetrics.adverseHostility),
        liveliness: 0.7,
      },
      diagnosedDeficits: [],
      proposedCandidates: [],
      promotedIds: [],
      prunedEntries: [],
      rejectedL0Conflicts: [],
      nextConstraints: existingConstraints,
      activeConstraintsHash: createHash('sha256').update('').digest('hex'),
      l1ShiftText: null,
      auditNotes: ['sidecar_unavailable_fallback', reason],
    });

    const rpcRes = this.sidecar
      ? await this.sidecar.callWithFallback<PromptEvolvePayload, PromptEvolveResponse>(
          'prompt.evolve',
          {
            traceId: params.traceId,
            deterministicSeed: seed,
            algorithmId: 'baseline.field_rsi_v1',
            volatileParams: {
              evolutionMode,
              transparencyLevel: this.volatileExperiment.transparencyLevel,
            },
            budgetMs: this.volatileExperiment.sidecarBudgetMs,
          },
          evolvePayload,
          (errMsg) => fallbackResponse(errMsg ? `sidecar_rpc_error:${errMsg}` : 'sidecar_rpc_error'),
        )
      : {
          data: fallbackResponse('sidecar_client_not_configured'),
          provenance: {
            algorithmId: 'fallback',
            algorithmVersion: '0.0.0',
            computeMs: 0,
            fallbackUsed: true,
            diagnostics: { error: 'sidecar_client_not_configured', method: 'prompt.evolve' },
          },
        };

    const evolution = rpcRes.data;
    let thetaHash: string | null = null;
    if (params.thetaTemplate) {
      const snap = this.ledger.recordThetaSnapshot({
        ...params.thetaTemplate,
        roleId: params.roleId,
        authorEffectiveAt: params.nowIso,
        governanceLineage: {
          ...params.thetaTemplate.governanceLineage,
          l0Rev: activeL0?.rev ?? params.thetaTemplate.governanceLineage.l0Rev,
          l0Hash: activeL0?.l0Hash ?? params.thetaTemplate.governanceLineage.l0Hash,
          evolutionMode,
          evolvedConstraintsHash: evolution.activeConstraintsHash,
        },
      });
      thetaHash = snap.thetaHash;
    }

    for (const rec of evolution.nextConstraints) {
      this.storage.upsertEvolvedConstraint({
        ...rec,
        paretoVectorJson:
          typeof rec.paretoVectorJson === 'string'
            ? rec.paretoVectorJson
            : JSON.stringify(rec.paretoVectorJson),
        baselineVectorJson:
          typeof rec.baselineVectorJson === 'string'
            ? rec.baselineVectorJson
            : JSON.stringify(rec.baselineVectorJson),
        thetaHash: thetaHash ?? rec.thetaHash,
      });
    }

    this.storage.recordEvolutionCycle({
      cycleId: `cyc_${createHash('sha256').update(`${params.traceId}:${params.nowIso}`).digest('hex').slice(0, 14)}`,
      roleId: params.roleId,
      audienceId: params.audienceId,
      mode: evolutionMode,
      inputSummaryJson: JSON.stringify(evolution.homeostaticVector),
      proposedCount: evolution.proposedCandidates.length,
      promotedIdsJson: JSON.stringify(evolution.promotedIds),
      prunedIdsJson: JSON.stringify(evolution.prunedEntries.map((p) => p.constraintId)),
      rejectedL0IdsJson: JSON.stringify(evolution.rejectedL0Conflicts),
      activeConstraintsHash: evolution.activeConstraintsHash,
      thetaHash,
      createdAt: params.nowIso,
    });

    return {
      memoryFolded,
      extractedHandles,
      evolution,
      thetaHash,
    };
  }

  close(): void {
    this.storage.close();
  }
}

export function apply(ctx: DshContextLike, config: CompanionLabConfig): CompanionLabRuntime {
  const runtime = new CompanionLabRuntime(config);
  const frozenL0 = buildFrozenL0Prefix({
    personaRules: '保持自然、克制、有分寸的真实对话节奏，不套用客服腔或长篇列点。',
    staticEpistemology: '只陈述材料或记忆明确支持的事实；不把计划、梦境或猜测说成既定事实。',
    fewShotExamples: '——嗯？你刚说完我才反应过来。\n……行吧，那你先忙。',
  });

  const cleanups: (() => void)[] = [];

  if (ctx.systemPrompt) {
    cleanups.push(
      ctx.systemPrompt.section({
        name: 'companion-l0-frozen',
        order: 10,
        text: frozenL0.text,
      }),
    );
  }

  if (ctx.tools) {
    cleanups.push(
      ctx.tools.register({
        name: 'recall_read',
        description: 'Read full detail and linked handles for a memory or episode handle within authorized scope.',
        execute: async (args: { handle: string; offset?: number; limit?: number }, execCtx: { sessionId?: string }) => {
          const scope = runtime.resolver.resolve(String(execCtx?.sessionId ?? ''));
          return executeRecallRead(runtime.storage, scope, args);
        },
      }),
    );
  }

  cleanups.push(
    ctx.on('session/created', (session: any) => {
      runtime.onSessionCreated(session, new Date().toISOString());
    }),
  );

  cleanups.push(
    ctx.on('agent/turn-stopping', (payload: { draftText?: string; exitIntentActive?: boolean }) => {
      if (payload?.draftText !== undefined) {
        return sanitizeOutboundReply(payload.draftText, {
          exitIntentActive: Boolean(payload.exitIntentActive),
        });
      }
      return undefined;
    }),
  );

  if (ctx.effect) {
    ctx.effect(() => () => {
      for (const stop of cleanups) stop();
      runtime.close();
    });
  }

  return runtime;
}
