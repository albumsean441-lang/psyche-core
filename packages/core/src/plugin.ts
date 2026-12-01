import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ConsolidatePayload,
  ConsolidateResponse,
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
  VisibilityPolicy,
  VolatileExperimentConfig,
} from '../../protocol/src/index.ts';
import {
  CompanionStorage,
  TOKENIZER_VERSION,
  buildFtsMatchExpr,
  tokenize,
  type ApplyConsolidationResult,
} from '../../storage/src/index.ts';
import {
  GovernanceLedger,
  ProviderCircuitBreaker,
  type CreateThetaInput,
} from '../../governance/src/index.ts';
import {
  SparseCueEmitter,
  buildFrozenL0Prefix,
  buildL1StateShiftMessage,
  compileAndLockL0Revision,
  sanitizeOutboundReply,
  type L0CompileInput,
} from '../../prompt/src/index.ts';
import {
  CompanionColdCompactor,
  createDefaultEmbeddingProvider,
  executeRecallRead,
  extractMemoriesFromTurns,
  type DshSurfaceNodeView,
  type DshSurfaceSessionLike,
  type EmbeddingProvider,
  type RealDshSessionLike,
} from '../../memory/src/index.ts';
import {
  SidecarClient,
  SidecarProcessManager,
  resolveDefaultPythonBin,
} from '../../sidecar-client/src/index.ts';
import {
  Config,
  resolveCompanionLabConfig,
  type CompanionLabConfig,
} from './config.ts';
import {
  formatContextBudgetReport,
  inspectSessionEvents,
  type ContextBudgetReport,
} from './context-inspector.ts';
import { InputDebouncer, type TimerScheduler } from './debounce.ts';
import {
  createDshLlmBridge,
  type DshLlmRoute,
  type DshNativeLlmServiceLike,
} from './dsh-llm-bridge.ts';
import { MinimalFastGate } from './fast-gate.ts';
import { IdentityBindingResolver } from './identity-resolver.ts';

export interface DshContextLike {
  on(event: string, listener: (...args: any[]) => unknown): () => void;
  effect?(cleanup: () => (() => void) | Promise<void> | void): void;
  inject?(deps: readonly string[], callback: (subCtx: DshContextLike) => void): void;
  get?(key: string): any;
  logger?: {
    info?(...args: unknown[]): void;
    warn?(...args: unknown[]): void;
    error?(...args: unknown[]): void;
  };
  llm?: DshLlmLike | DshNativeLlmServiceLike;
  agentDefaultModel?: {
    currentSelection?(): DshLlmRoute | null | undefined;
  };
  sessions?: {
    flush?(session: unknown): Promise<void>;
  };
  systemPrompt?: {
    section(spec: { name: string; order: number; text: string | ((ctx: any) => string) }): () => void;
    context(spec: { name: string; order: number; text: (ctx: any) => string }): () => void;
  };
  tools?: {
    register(tool: {
      name: string;
      description: string;
      parameters?: Record<string, unknown>;
      output?: {
        schema: Record<string, unknown>;
        render(args: unknown, value: unknown): Array<{ type: 'text'; text: string }>;
      };
      execute: (args: any, execCtx: any) => Promise<unknown>;
    }): () => void;
  };
  commands?: {
    register(command: {
      name: string;
      description: string;
      handler: (invocation: any) => Promise<{ kind: 'success' | 'error'; text: string }>;
    }): () => void;
  };
}

export interface DshAgentLike {
  readonly id: string;
  readonly session: RealDshSessionLike & {
    requestHeader?(): { readonly config?: { readonly provider?: string; readonly model?: string } } | null | undefined;
  };
  readonly options?: { readonly provider?: string; readonly model?: string };
  runMaintenance?<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T>;
}

export const name = 'dsh-companion-lab';
export const inject = ['sessions', 'systemPrompt', 'tools', 'llm'];
export { Config };

function escapeTemplateBraces(text: string): string {
  // DSH system-prompt interpolates `{{var}}` strictly; prevent persona text from breaking assembly
  return text.replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }');
}

function wrapL0SectionText(body: string): string {
  const safe = escapeTemplateBraces(body.trim());
  if (safe.includes('# Companion Core Persona') && safe.includes('<!-- /companion-l0 -->')) {
    return safe;
  }
  return `# Companion Core Persona (L0 — Frozen)\n${safe}\n<!-- /companion-l0 -->`;
}

function stripUndefinedJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveDefaultPythonRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../../../python'),
    resolve(here, '../../python'),
    resolve(process.cwd(), 'python'),
  ];
  for (const dir of candidates) {
    if (existsSync(resolve(dir, 'companion_lab', 'server.py'))) {
      return dir;
    }
  }
  return candidates[0];
}

function buildDshPluginNoticeMessage(text: string, summary: string) {
  const boundedSummary = summary.length <= 120 ? summary : `${summary.slice(0, 119)}…`;
  return Object.freeze({
    id: randomUUID(),
    role: 'user' as const,
    content: Object.freeze([Object.freeze({ type: 'text' as const, text })]),
    source: Object.freeze({
      kind: 'plugin' as const,
      plugin: 'dsh-companion-lab',
      form: 'notice' as const,
      summary: boundedSummary,
    }),
  });
}

function extractTextFromDshMessages(messages: readonly unknown[]): string {
  const texts: string[] = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const m = msg as Record<string, unknown>;
    const source = m.source && typeof m.source === 'object' ? (m.source as Record<string, unknown>) : null;
    if (
      source?.kind === 'plugin' ||
      source?.kind === 'runtime-context' ||
      source?.kind === 'compact-checkpoint'
    ) {
      continue;
    }
    if (Array.isArray(m.content)) {
      for (const block of m.content) {
        if (block && typeof block === 'object' && (block as Record<string, unknown>).type === 'text') {
          const t = String((block as Record<string, unknown>).text ?? '').trim();
          if (t) texts.push(t);
        }
      }
    }
  }
  return texts.join('\n').trim();
}

export class CompanionLabRuntime {
  readonly config: CompanionLabConfig;
  readonly storage: CompanionStorage;
  readonly ledger: GovernanceLedger;
  readonly resolver: IdentityBindingResolver;
  readonly circuitBreaker: ProviderCircuitBreaker;
  readonly compactor: CompanionColdCompactor;
  readonly fastGate: MinimalFastGate;
  readonly debouncer: InputDebouncer;
  readonly embedder: EmbeddingProvider;
  private sidecarClient: SidecarClient | null;
  private sidecarProcess: SidecarProcessManager | null = null;
  private sidecarStartPromise: Promise<SidecarClient | null> | null = null;
  private readonly llm?: DshLlmLike;
  private volatileExperiment: VolatileExperimentConfig;
  private activeL0TextValue = '';
  private activeL0HashValue = '';
  private readonly emitters = new Map<string, SparseCueEmitter>();
  private readonly steeringStates = new Map<string, Record<string, unknown>>();
  private readonly l1Epochs = new Map<string, number>();
  private readonly replyAuditStats = new Map<
    string,
    {
      replyCount: number;
      antiManipulationCount: number;
      dsmlLeakCount: number;
      questionEndingCount: number;
      totalChars: number;
      charLengths: number[];
    }
  >();

  constructor(
    cfg: CompanionLabConfig,
    deps: {
      readonly llm?: DshLlmLike;
      readonly sidecar?: SidecarClient;
      readonly embedder?: EmbeddingProvider;
      readonly nowMs?: () => number;
      readonly scheduler?: TimerScheduler;
    } = {},
  ) {
    this.config = cfg;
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

    const embApiKey =
      cfg.embeddings?.apiKey ??
      (cfg.embeddings?.apiKeyEnv ? process.env[cfg.embeddings.apiKeyEnv] : undefined);
    this.embedder =
      deps.embedder ??
      createDefaultEmbeddingProvider({
        baseUrl: cfg.embeddings?.baseUrl,
        apiKey: embApiKey,
        model: cfg.embeddings?.model,
        localDims: cfg.embeddings?.localDims ?? 128,
      });

    this.sidecarClient =
      deps.sidecar ??
      (cfg.sidecar.enabled && cfg.sidecar.url
        ? new SidecarClient({ baseUrl: cfg.sidecar.url, authToken: cfg.sidecar.authToken })
        : null);
  }

  get sidecar(): SidecarClient | null {
    return this.sidecarClient;
  }

  get activeL0Text(): string {
    return this.activeL0TextValue;
  }

  get activeL0Hash(): string {
    return this.activeL0HashValue;
  }

  setActiveL0(text: string, hash: string): void {
    this.activeL0TextValue = wrapL0SectionText(text);
    this.activeL0HashValue = hash;
  }

  async ensureSidecarStarted(): Promise<SidecarClient | null> {
    if (this.sidecarClient) return this.sidecarClient;
    if (!this.config.sidecar.enabled) return null;
    if (this.sidecarStartPromise) return this.sidecarStartPromise;

    this.sidecarStartPromise = (async () => {
      try {
        const proc = new SidecarProcessManager();
        const url = await proc.start({
          pythonBin: this.config.sidecar.pythonBin ?? resolveDefaultPythonBin(),
          pythonRootDir: this.config.sidecar.pythonRootDir ?? resolveDefaultPythonRoot(),
          host: this.config.sidecar.host ?? '127.0.0.1',
          port: this.config.sidecar.port ?? 0,
          authToken: this.config.sidecar.authToken,
        });
        this.sidecarProcess = proc;
        this.sidecarClient = new SidecarClient({
          baseUrl: url,
          authToken: this.config.sidecar.authToken,
        });
        return this.sidecarClient;
      } catch {
        this.sidecarStartPromise = null;
        return null;
      }
    })();

    return this.sidecarStartPromise;
  }

  async compileAndLockL0(params: {
    readonly input: L0CompileInput;
    readonly nowIso: string;
    readonly llm?: DshLlmLike;
    readonly thetaTemplate?: Omit<CreateThetaInput, 'roleId' | 'authorEffectiveAt' | 'governanceLineage'> & {
      readonly governanceLineage: Omit<CreateThetaInput['governanceLineage'], 'l0Rev' | 'l0Hash'>;
    };
  }) {
    const result = await compileAndLockL0Revision({
      storage: this.storage,
      input: params.input,
      nowIso: params.nowIso,
      llm: params.llm ?? this.llm,
      ledger: this.ledger,
      thetaTemplate: params.thetaTemplate,
    });
    this.setActiveL0(result.revision.renderedL0Text, result.revision.l0Hash);
    return result;
  }

  ensureSessionBoundIfConfigured(sessionId: string, nowIso: string): void {
    const existing = this.storage.getSessionBinding(sessionId);
    if (existing) return;
    const autoBind = this.config.autoBindDefaultScope;
    if (!autoBind) return;

    this.storage.upsertRole({
      roleId: autoBind.roleId,
      displayName: autoBind.roleId,
      activeL0Rev: 1,
      configJson: '{}',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    let personId: string | null = null;
    if (autoBind.personId) {
      personId = autoBind.personId;
      this.storage.upsertPerson({
        personId,
        privacyHash: createHash('sha256').update(`person:${personId}`).digest('hex'),
        canonicalName: autoBind.personName ?? personId,
        profileJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    this.storage.upsertAudience({
      audienceId: autoBind.audienceId,
      roleId: autoBind.roleId,
      kind: autoBind.kind,
      visibilityPolicy: autoBind.visibilityPolicy,
      defaultPersonId: personId,
      externalScope: `dsh:${sessionId}`,
      addressRulesJson: '{}',
      createdAt: nowIso,
    });

    this.storage.bindSession({
      sessionId,
      roleId: autoBind.roleId,
      audienceId: autoBind.audienceId,
      lane: 'persona',
      lockedL0Rev: 1,
      l0Hash: this.activeL0HashValue || 'default_l0',
      toolsHash: 'dsh_tools',
      l1Epoch: 0,
      stickyProvider: this.config.llmRoute?.provider ?? null,
      stickyModel: this.config.llmRoute?.model ?? null,
      experimentRunId: null,
      experimentArm: null,
      lastCompactedSeq: -1,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: '{}',
      forkInheritedAt: null,
      lastActiveAt: nowIso,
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
   * Supports both real DSH `SessionHeader` (`parentSession` + `seedLength`)
   * and legacy test mocks (`isSeeded` + `parentSession` + `inheritedEventCount`).
   */
  onSessionCreated(
    session: {
      readonly id: string;
      readonly header?: {
        readonly isSeeded?: boolean;
        readonly parentSession?: string;
        readonly inheritedEventCount?: number;
        readonly seedLength?: number;
      };
    },
    nowIso: string,
  ): void {
    const parentId = session.header?.parentSession;
    const isForked = Boolean(
      parentId &&
        (session.header?.isSeeded ||
          (typeof session.header?.seedLength === 'number' && session.header.seedLength > 0)),
    );
    if (isForked && parentId) {
      const parentBinding = this.storage.getSessionBinding(parentId);
      if (parentBinding) {
        this.storage.forkSessionBinding(
          parentId,
          session.id,
          session.header?.seedLength ?? session.header?.inheritedEventCount ?? 0,
          { nowIso },
        );
        // Clone parent's in-memory emitter handles so child won't re-inject already-in-prefix cards
        const parentEmitter = this.emitters.get(parentId);
        if (parentEmitter) {
          this.emitters.set(
            session.id,
            new SparseCueEmitter(this.volatileExperiment.maxCueChars, parentEmitter.knownSurfaceHandles),
          );
        }
        return;
      }
    }
    this.ensureSessionBoundIfConfigured(session.id, nowIso);
  }

  recordAssistantReplyAudit(audienceId: string, replyText: string, exitIntentActive = false) {
    const sanitized = sanitizeOutboundReply(replyText, { exitIntentActive });
    let stats = this.replyAuditStats.get(audienceId);
    if (!stats) {
      stats = {
        replyCount: 0,
        antiManipulationCount: 0,
        dsmlLeakCount: 0,
        questionEndingCount: 0,
        totalChars: 0,
        charLengths: [],
      };
      this.replyAuditStats.set(audienceId, stats);
    }
    stats.replyCount += 1;
    if (sanitized.antiGuiltIntercepted) stats.antiManipulationCount += 1;
    if (sanitized.dsmlDetected) stats.dsmlLeakCount += 1;
    const trimmed = replyText.trim();
    if (/[?？]$/.test(trimmed)) stats.questionEndingCount += 1;
    stats.totalChars += trimmed.length;
    stats.charLengths.push(trimmed.length);
    if (stats.charLengths.length > 20) stats.charLengths.shift();
    return sanitized;
  }

  buildWindowMetricsFromAudit(audienceId: string): EvolutionWindowMetrics {
    const stats = this.replyAuditStats.get(audienceId);
    const n = stats?.replyCount ?? 0;
    const meanChars = n > 0 ? stats!.totalChars / n : 40;
    const lens = stats?.charLengths ?? [];
    const variance =
      lens.length > 1
        ? lens.reduce((acc, x) => acc + (x - meanChars) ** 2, 0) / lens.length
        : 100;
    const stdChars = Math.sqrt(variance);
    return {
      maintenance: 0.72,
      engagementDepth: 0.65,
      criterionAlignment: 0.78,
      adverseHostility: 0.05,
      styleTelemetry: {
        windowSize: Math.max(1, lens.length),
        quirkRate: 0.16,
        targetQuirkRate: 0.14,
        meanChars: Number(meanChars.toFixed(1)),
        stdChars: Number(stdChars.toFixed(1)),
        questionEndingRate: n > 0 ? Number((stats!.questionEndingCount / n).toFixed(3)) : 0.15,
        openingNgramRepeatRate: 0.08,
      },
      pKMean: 0.12,
      pKMax: 0.22,
      kActiveRate: 0.0,
      topAttributionTarget: null,
      exitIntentCount: 0,
      interjectionWeight: 0.7,
      acknowledgedCount: 0,
      ignoredCount: 0,
      refusalCount: 0,
      floodTriggerCount: 0,
      symbolicCompetitionMean: 0.0,
      playfulBanterCount: 0,
      antiManipulationCount: stats?.antiManipulationCount ?? 0,
      privacyLeakCount: 0,
      dsmlLeakCount: stats?.dsmlLeakCount ?? 0,
      abnormalRefusalCount: 0,
      agentReplyCount: Math.max(1, n),
    };
  }

  /**
   * Prepare per-turn sparse L3 `<cue>` (and optional L1 `<state-shift>`) by forwarding
   * TS-tokenized queryTokens + dense queryVector to Python read-only hybrid retrieval + steering.
   */
  async prepareTurnCue(params: {
    readonly sessionId: string;
    readonly turnNo: number;
    readonly userText: string;
    readonly traceId: string;
    readonly recentTurnTexts?: readonly string[];
  }) {
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const identity = this.resolver.resolve(params.sessionId, {
      channelHint: 'dsh',
      externalUserId: '',
      messageText: params.userText,
    });
    const emitter = this.getEmitter(params.sessionId);
    const queryTokens = tokenize(params.userText);
    const queryFtsMatch = buildFtsMatchExpr(queryTokens);

    let queryVector: number[] | null = null;
    let embeddingModelId: string | null = null;
    if (params.userText.trim().length > 0) {
      try {
        const emb = await this.embedder.embedOne(params.userText);
        if (emb.vector.length > 0) {
          queryVector = Array.from(emb.vector);
          embeddingModelId = emb.modelId;
        }
      } catch {
        // Vector failure never blocks lexical retrieval
      }
    }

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

    const dbPath = this.storage.getDbPath();
    const canQueryDbFromSidecar = dbPath !== ':memory:' && dbPath.trim().length > 0;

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
      queryVector,
      embeddingModelId,
      recentTurnTexts: params.recentTurnTexts ?? [],
      alreadyInSurfaceHandles: emitter.knownSurfaceHandles,
      affectState: { valence: 0.2, arousal: 0.3, joy: 6, anger: 1, sorrow: 1, fear: 1 },
      candidateLimits: { maxInlineCards: 3, maxChars: this.volatileExperiment.maxCueChars },
      dbPath,
    };

    const retrievalResult =
      sidecar && canQueryDbFromSidecar
        ? await sidecar.callWithFallback<RetrievePayload, RetrieveResponse>(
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

    const auditMetrics = this.buildWindowMetricsFromAudit(identity.audienceId);
    const steerPayload: SteerPayload = {
      turnNo: params.turnNo,
      fieldType: identity.fieldType,
      relationshipStage: 'familiar',
      affectState: { valence: 0.2, arousal: 0.3, energy: 75, sleepState: 'awake' },
      recentStyleTelemetry: auditMetrics.styleTelemetry,
      previousControllerState: this.steeringStates.get(identity.audienceId) ?? {},
      candidateExpressionRules: [],
      userText: params.userText,
      transparencyLevel: this.volatileExperiment.transparencyLevel,
      scpCompetitionIndex: 0,
      isPlayfulTaskBanter: false,
      kActive: false,
      kTopTarget: null,
      activeEvolvedConstraints: activeEvolved,
    };

    const steerResult = sidecar
      ? await sidecar.callWithFallback<SteerPayload, SteerResponse>(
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

    if (steerResult?.data.nextControllerState) {
      this.steeringStates.set(identity.audienceId, steerResult.data.nextControllerState);
    }

    let stateShiftMessage: { readonly role: 'user' | 'system'; readonly text: string } | null = null;
    if (steerResult?.data.stateShift) {
      const nextEpoch = (this.l1Epochs.get(params.sessionId) ?? 0) + 1;
      this.l1Epochs.set(params.sessionId, nextEpoch);
      stateShiftMessage = buildL1StateShiftMessage(
        {
          epoch: nextEpoch,
          reason: steerResult.data.stateShift.reason,
          text: steerResult.data.stateShift.text,
        },
        this.volatileExperiment.l1Transport,
        false,
      );
    }

    const cue = emitter.composeTurnCue({
      turnNo: params.turnNo,
      recallCards: retrievalResult?.data.cards ?? [],
      steeringDirectives: steerResult?.data.cueDirectives ?? [],
      exitIntentDetected: steerResult?.data.exitIntentDetected ?? false,
    });

    return { identity, cue, stateShiftMessage, retrievalResult, steerResult };
  }

  /**
   * Execute Python Sidecar `memory.consolidate` (strictly read-only in Python) and
   * apply the returned Write Intents transactionally in TypeScript `CompanionStorage`.
   */
  async runConsolidation(params: {
    readonly roleId: string;
    readonly audienceId: string;
    readonly nowIso: string;
    readonly traceId: string;
    readonly allowedVisibilities?: readonly VisibilityPolicy[];
    readonly fadeMemAgeThreshold?: number;
    readonly fadeMemCooldownDays?: number;
  }): Promise<{
    readonly response: ConsolidateResponse;
    readonly applied: ApplyConsolidationResult;
    readonly fallbackUsed: boolean;
  }> {
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const dbPath = this.storage.getDbPath();
    const emptyResponse: ConsolidateResponse = {
      scannedCount: 0,
      memoryUpdates: [],
      newConflicts: [],
      edgeIntents: [],
      invalidateEdges: [],
      stats: { reinforcedCount: 0, agedCount: 0, conflictCount: 0, supersededCount: 0 },
    };

    if (!sidecar || !dbPath || dbPath === ':memory:') {
      return {
        response: emptyResponse,
        applied: { updatedMemories: 0, insertedConflicts: 0, linkedEdges: 0, invalidatedEdges: 0 },
        fallbackUsed: true,
      };
    }

    const seed = createHash('sha256')
      .update(`consolidate:${params.roleId}:${params.audienceId}:${params.nowIso}`)
      .digest('hex');

    const payload: ConsolidatePayload = {
      dbPath,
      roleId: params.roleId,
      audienceId: params.audienceId,
      nowIso: params.nowIso,
      allowedVisibilities: params.allowedVisibilities,
      fadeMemAgeThreshold: params.fadeMemAgeThreshold,
      fadeMemCooldownDays: params.fadeMemCooldownDays,
    };

    const rpc = await sidecar.callWithFallback<ConsolidatePayload, ConsolidateResponse>(
      'memory.consolidate',
      {
        traceId: params.traceId,
        deterministicSeed: seed,
        algorithmId: 'baseline.living_consolidate_v1',
        volatileParams: {
          idleFoldMinutes: this.volatileExperiment.idleFoldMinutes,
        },
        budgetMs: Math.max(this.volatileExperiment.sidecarBudgetMs, 1000),
      },
      payload,
      () => emptyResponse,
    );

    const applied = !rpc.provenance.fallbackUsed
      ? this.storage.applyConsolidationIntents(rpc.data, params.nowIso)
      : { updatedMemories: 0, insertedConflicts: 0, linkedEdges: 0, invalidatedEdges: 0 };

    return {
      response: rpc.data,
      applied,
      fallbackUsed: rpc.provenance.fallbackUsed,
    };
  }

  /**
   * Idle maintenance loop:
   *   1. Extract-Before-Fold memory extraction (with embeddings + recall graph edges) +
   *      episode digest registration (`derived_from` / `episodic_anchor`) + native DSH `surfaceOp: replace`
   *   2. LivingMemory consolidation (`memory.consolidate` read-only Python -> TS transactional write-back)
   *   3. Field-coupled quasi-RSI prompt evolution (`prompt.evolve`) + governance snapshot logging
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
    readonly session?: DshSurfaceSessionLike | RealDshSessionLike;
    readonly retainRecentTurns?: number;
    readonly minFoldNodes?: number;
    readonly scopeVisibility?: VisibilityPolicy;
    readonly candidateMutations?: PromptEvolvePayload['candidateMutations'];
    readonly enableLlmMutation?: boolean;
    readonly llm?: DshLlmLike;
    readonly thetaTemplate?: Omit<CreateThetaInput, 'roleId' | 'authorEffectiveAt'>;
  }): Promise<{
    readonly memoryFolded: boolean;
    readonly extractedHandles: readonly string[];
    readonly digestHandle: string | null;
    readonly consolidation: {
      readonly response: ConsolidateResponse;
      readonly applied: ApplyConsolidationResult;
      readonly fallbackUsed: boolean;
    };
    readonly evolution: PromptEvolveResponse;
    readonly thetaHash: string | null;
  }> {
    const activeLlm = params.llm ?? this.llm;
    const visibility: VisibilityPolicy =
      params.scopeVisibility ??
      (params.fieldType === 'private_dm'
        ? 'private_only'
        : params.fieldType === 'public_group'
          ? 'group_public'
          : 'session_isolated');

    let memoryFolded = false;
    let digestHandle: string | null = null;
    const extractedHandles: string[] = [];

    if (params.session) {
      const sessionId = params.session.id;
      const foldRes = await this.compactor.runColdMaintenance({
        session: params.session,
        retainRecentTurns: params.retainRecentTurns,
        minFoldNodes: params.minFoldNodes,
        storage: this.storage,
        scope: {
          roleId: params.roleId,
          audienceId: params.audienceId,
          visibility,
          ownerPersonId: params.personId,
        },
        nowIso: params.nowIso,
        embedder: this.embedder,
        extractBeforeFold: async (extractSlice: readonly DshSurfaceNodeView[]) => {
          const out = await extractMemoriesFromTurns(
            {
              storage: this.storage,
              nodes: extractSlice,
              scope: {
                roleId: params.roleId,
                audienceId: params.audienceId,
                visibility,
                ownerPersonId: params.personId,
              },
              sessionId,
              nowIso: params.nowIso,
              embedder: this.embedder,
            },
            activeLlm,
          );
          extractedHandles.push(...out.extractedHandles);
          return out.extractedHandles;
        },
        summarizeEpisode: async (extractSlice) => {
          const digestKey = `${sessionId}_${Date.parse(params.nowIso) || Date.now()}`;
          if (activeLlm && extractSlice.length > 0) {
            try {
              const transcript = extractSlice
                .map((n) => `[${n.type === 'user/message' ? 'USER' : 'ASSISTANT'}] ${n.text.trim()}`)
                .join('\n');
              const resp = await activeLlm.complete({
                system:
                  '你是会话前情摘要器。请把下面这段即将折叠的对话浓缩成 2~3 句简洁、客观的前情背景摘要（不超过180字），保留关键事实、约定与未完话题，禁止编造细节。',
                prompt: transcript,
                temperature: 0.2,
                maxTokens: 512,
              });
              const summarized = resp.text.trim();
              if (summarized.length >= 10) {
                return {
                  handle: `ep/${digestKey}`,
                  summary: summarized.slice(0, 320),
                };
              }
            } catch {
              // Graceful deterministic fallback below
            }
          }
          return {
            handle: `ep/${digestKey}`,
            summary: extractSlice
              .slice(-4)
              .map((n) => n.text.trim())
              .filter(Boolean)
              .join(' / ')
              .slice(0, 220),
          };
        },
      });
      memoryFolded = foldRes.folded;
      digestHandle = foldRes.digestHandle;
      if (memoryFolded) {
        this.getEmitter(sessionId).clearSurfaceHandles();
      }
    }

    // Step 2: LivingMemory consolidation (read-only Python -> transactional TS write-back)
    const consolidation = await this.runConsolidation({
      roleId: params.roleId,
      audienceId: params.audienceId,
      nowIso: params.nowIso,
      traceId: `${params.traceId}:consolidate`,
      allowedVisibilities: [visibility, 'role_shared'],
    });

    // Step 3: Field-coupled quasi-RSI prompt evolution
    const sidecar = this.sidecarClient ?? (this.config.sidecar.enabled ? await this.ensureSidecarStarted() : null);
    const activeL0 = this.storage.getActiveL0Revision(params.roleId);
    const l0Fingerprint: L0PersonaFingerprint = activeL0
      ? (JSON.parse(activeL0.fingerprintJson) as L0PersonaFingerprint)
      : {
          roleId: params.roleId,
          l0Hash: this.activeL0HashValue || 'default_l0',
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
              '你是场域约束变异生成器（mutate_constraint_rewrite）。生成的一句话行为提醒必须使用像老朋友聊天指导一样的温暖大白话，严禁出现“场域/排位/位次/议题/算法/核验/不硬编/锚点”等学术或工单黑话，严禁操纵、内疚挽留或覆盖核心性格。仅输出 JSON 对象 {"constraintText": "..."}。',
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
            maxTokens: 1024,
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

    const rpcRes = sidecar
      ? await sidecar.callWithFallback<PromptEvolvePayload, PromptEvolveResponse>(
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
      digestHandle,
      consolidation,
      evolution,
      thetaHash,
    };
  }

  /**
   * Run idle maintenance inside DSH's exclusive `agent.runMaintenance()` lock,
   * followed by durable session log flush (`ctx.sessions.flush`).
   */
  async runAgentIdleMaintenance(
    agent: DshAgentLike,
    opts: {
      readonly flush?: (session: unknown) => Promise<void>;
      readonly nowIso?: string;
      readonly retainRecentTurns?: number;
      readonly minFoldNodes?: number;
      readonly llm?: DshLlmLike;
    } = {},
  ) {
    const nowIso = opts.nowIso ?? new Date().toISOString();
    this.ensureSessionBoundIfConfigured(agent.id, nowIso);
    const scope = this.resolver.resolve(agent.id);
    const work = async () => {
      const result = await this.runIdleMaintenance({
        roleId: scope.roleId,
        audienceId: scope.audienceId,
        personId: scope.speakerPersonId,
        fieldType: scope.fieldType,
        scopeVisibility: scope.allowedVisibilities[0] ?? 'session_isolated',
        nowIso,
        traceId: `maint_${agent.id}_${Date.now()}`,
        windowMetrics: this.buildWindowMetricsFromAudit(scope.audienceId),
        session: agent.session,
        retainRecentTurns: opts.retainRecentTurns,
        minFoldNodes: opts.minFoldNodes,
        llm: opts.llm,
      });
      if (opts.flush) {
        await opts.flush(agent.session);
      }
      return result;
    };

    if (typeof agent.runMaintenance === 'function') {
      return agent.runMaintenance(async () => work());
    }
    return work();
  }

  inspectSessionContext(session: { readonly id?: string; readonly events: readonly unknown[] }): ContextBudgetReport {
    return inspectSessionEvents(session.events, {
      sessionId: session.id ?? null,
      expectedL0Text: this.activeL0TextValue || null,
    });
  }

  async closeAsync(): Promise<void> {
    if (this.sidecarProcess) {
      await this.sidecarProcess.stop();
      this.sidecarProcess = null;
    }
    this.sidecarClient = null;
    this.sidecarStartPromise = null;
    this.storage.close();
  }

  close(): void {
    if (this.sidecarProcess) {
      void this.sidecarProcess.stop();
      this.sidecarProcess = null;
    }
    this.sidecarClient = null;
    this.sidecarStartPromise = null;
    this.storage.close();
  }
}

const RECALL_READ_PARAMS_SCHEMA = {
  type: 'object',
  properties: {
    handle: {
      type: 'string',
      description: 'Recall handle to inspect (e.g. mem/..., ep/..., slice/..., person/...)',
    },
    offset: {
      type: 'integer',
      description: 'Character offset into the content slice (default 0)',
    },
    limit: {
      type: 'integer',
      description: 'Maximum characters to return (200..8000, default 4000)',
    },
  },
  required: ['handle'],
  additionalProperties: false,
};

const RECALL_READ_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    handle: { type: 'string' },
    objectType: { type: 'string' },
    preview: { type: 'string' },
    contentSlice: { type: 'string' },
    totalChars: { type: 'integer' },
    nextOffset: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
    metadata: { type: 'object', additionalProperties: true },
    linkedHandles: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
    errorCode: { type: 'string' },
    error: { type: 'string' },
  },
  required: ['found', 'handle'],
  additionalProperties: false,
};

const MOUNTED_RUNTIMES = new WeakMap<object, CompanionLabRuntime>();

export function getCompanionRuntime(ctx: object): CompanionLabRuntime | undefined {
  return MOUNTED_RUNTIMES.get(ctx);
}

export function mountCompanionLab(
  ctx: DshContextLike,
  rawConfig: CompanionLabConfig | Record<string, unknown> = {},
): CompanionLabRuntime {
  const config = resolveCompanionLabConfig(rawConfig);
  let lastObservedRoute: DshLlmRoute | null =
    config.llmRoute?.provider && config.llmRoute?.model
      ? { provider: config.llmRoute.provider, model: config.llmRoute.model }
      : null;

  const resolveActiveRoute = (): DshLlmRoute | null => {
    if (lastObservedRoute) return lastObservedRoute;
    const defaultSel =
      (ctx.get?.('agentDefaultModel') as DshContextLike['agentDefaultModel'] | undefined)?.currentSelection?.() ??
      ctx.agentDefaultModel?.currentSelection?.();
    if (defaultSel?.provider && defaultSel?.model) {
      return { provider: defaultSel.provider, model: defaultSel.model };
    }
    return null;
  };

  const llmBridge = ctx.llm
    ? createDshLlmBridge(ctx.llm, { resolveRoute: resolveActiveRoute })
    : undefined;

  const runtime = new CompanionLabRuntime(config, { llm: llmBridge });
  MOUNTED_RUNTIMES.set(ctx as object, runtime);
  if ((ctx as Record<string, unknown>).root && typeof (ctx as Record<string, unknown>).root === 'object') {
    MOUNTED_RUNTIMES.set((ctx as Record<string, unknown>).root as object, runtime);
  }

  // Prepare frozen L0 persona section (load locked DB revision if present, else build default)
  const roleId = config.roleId ?? 'companion-default';
  const existingLockedL0 = runtime.storage.getActiveL0Revision(roleId);
  let l0Body = '';
  let l0Hash = '';
  if (existingLockedL0) {
    l0Body = existingLockedL0.renderedL0Text;
    l0Hash = existingLockedL0.l0Hash;
  } else {
    const frozenL0 = buildFrozenL0Prefix({
      personaRules:
        config.l0Persona?.personaBrief?.trim() ||
        '保持自然、克制、有分寸的真实对话节奏，不套用客服腔或长篇列点。',
      staticEpistemology:
        '只陈述材料或记忆明确支持的事实；不把计划、梦境或猜测说成既定事实。遇到不确定的细节可调用 recall_read 查证。',
      fewShotExamples:
        config.l0Persona?.sampleUtterances?.length
          ? config.l0Persona.sampleUtterances.join('\n')
          : '——嗯？你刚说完我才反应过来。\n……行吧，那你先忙。',
    });
    l0Body = frozenL0.text;
    l0Hash = frozenL0.l0Hash;
  }

  runtime.setActiveL0(l0Body, l0Hash);

  const cleanups: (() => void)[] = [];

  if (ctx.systemPrompt) {
    cleanups.push(
      ctx.systemPrompt.section({
        name: 'companion-l0-frozen',
        order: 10,
        text: () => runtime.activeL0Text,
      }),
    );
  }

  if (ctx.tools) {
    cleanups.push(
      ctx.tools.register({
        name: 'recall_read',
        description:
          'Read full detail, provenance metadata, and linked Chain-of-Recall handles (memories, episode digests, turn slices, person cards) within the authorized 3D scope.',
        parameters: RECALL_READ_PARAMS_SCHEMA,
        output: {
          schema: RECALL_READ_OUTPUT_SCHEMA,
          render: (_args, value) => {
            const v = (value ?? {}) as Record<string, unknown>;
            if (v.found === false) {
              return [
                {
                  type: 'text',
                  text: `[recall_read ERROR ${String(v.errorCode ?? 'NOT_FOUND')}] ${String(v.error ?? 'Handle not found')}`,
                },
              ];
            }
            return [{ type: 'text', text: JSON.stringify(v, null, 2) }];
          },
        },
        execute: async (
          args: { handle: string; offset?: number; limit?: number },
          execCtx: { agent?: { id?: string }; sessionId?: string },
        ) => {
          const sessionId = String(execCtx?.agent?.id ?? execCtx?.sessionId ?? '');
          runtime.ensureSessionBoundIfConfigured(sessionId, new Date().toISOString());
          const scope = runtime.resolver.resolve(sessionId);
          const result = executeRecallRead(runtime.storage, scope, args, new Date().toISOString());
          return stripUndefinedJson(result);
        },
      }),
    );
  }

  // Register `/context` slash command (budget breakdown modeled on bowenliang123/dsh-context)
  const registerContextCommand = (commandsSvc: NonNullable<DshContextLike['commands']>) => {
    cleanups.push(
      commandsSvc.register({
        name: 'context',
        description: 'Inspect Companion Lab context budget (Frozen L0, L1/L3 injections, tools, conversation, compactions)',
        handler: async (invocation: { agent?: DshAgentLike }) => {
          if (!invocation?.agent?.session) {
            return { kind: 'error', text: 'No active session attached to /context.' };
          }
          const report = runtime.inspectSessionContext(invocation.agent.session);
          return {
            kind: 'success',
            text: formatContextBudgetReport(report),
          };
        },
      }),
    );
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['commands'], (subCtx) => {
      if (subCtx.commands) registerContextCommand(subCtx.commands);
    });
  } else if (ctx.commands) {
    registerContextCommand(ctx.commands);
  }

  cleanups.push(
    ctx.on('session/created', (session: any) => {
      runtime.onSessionCreated(session, new Date().toISOString());
    }),
  );

  // Active context takeover in DSH `agent/pre-step` waterfall
  cleanups.push(
    ctx.on('agent/pre-step', async (payload: any, next: any) => {
      const agent = payload?.agent as DshAgentLike | undefined;
      const messages = Array.isArray(payload?.messages) ? payload.messages : [];
      const turn = Number(payload?.turn ?? 1);
      const step = Number(payload?.step ?? 1);

      // Capture routed provider/model so internal ctx.llm auxiliary calls match the active session
      const hdrCfg = agent?.session?.requestHeader?.()?.config;
      if (hdrCfg?.provider && hdrCfg?.model) {
        lastObservedRoute = { provider: hdrCfg.provider, model: hdrCfg.model };
      } else if (agent?.options?.provider && agent?.options?.model) {
        lastObservedRoute = { provider: agent.options.provider, model: agent.options.model };
      }

      const decision = typeof next === 'function' ? await next() : { kind: 'enter', messages };
      if (!decision || decision.kind !== 'enter' || !agent?.id) {
        return decision;
      }

      // Only inject L1/L3 cues at step 1 of each turn (avoid repeating during tool-call loops)
      if (step !== 1) return decision;

      const userText = extractTextFromDshMessages(decision.messages ?? messages);
      if (!userText) return decision;

      const nowIso = new Date().toISOString();
      runtime.ensureSessionBoundIfConfigured(agent.id, nowIso);

      try {
        const prepared = await runtime.prepareTurnCue({
          sessionId: agent.id,
          turnNo: turn,
          userText,
          traceId: `prestep_${agent.id}_t${turn}`,
        });

        const appended: unknown[] = [];
        if (prepared.stateShiftMessage) {
          appended.push(
            buildDshPluginNoticeMessage(
              prepared.stateShiftMessage.text,
              `L1 state-shift (turn ${turn})`,
            ),
          );
        }
        if (prepared.cue.emitted && prepared.cue.renderedText.trim().length > 0) {
          appended.push(
            buildDshPluginNoticeMessage(
              prepared.cue.renderedText,
              `L3 turn cue (${prepared.cue.recallHandles.length} recall handles)`,
            ),
          );
        }

        if (appended.length > 0) {
          return {
            kind: 'enter',
            messages: [...(decision.messages ?? []), ...appended],
          };
        }
      } catch (err) {
        ctx.logger?.warn?.(
          `dsh-companion-lab pre-step cue failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return decision;
    }),
  );

  // Outbound turn inspection & backwards-compatible sanitizer hook
  cleanups.push(
    ctx.on('agent/turn-stopping', (payload: any) => {
      // Backwards-compatible unit-test path
      if (payload?.draftText !== undefined) {
        return sanitizeOutboundReply(String(payload.draftText), {
          exitIntentActive: Boolean(payload.exitIntentActive),
        });
      }
      // Real DSH host payload: { agent, turn, signal }
      const agent = payload?.agent as DshAgentLike | undefined;
      const turn = Number(payload?.turn ?? -1);
      if (!agent?.session?.events || !agent.id) return undefined;
      const events = agent.session.events;
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (ev.type !== 'assistant/message') continue;
        const data = ev.data as Record<string, unknown> | undefined;
        if (turn >= 0 && Number(data?.turn ?? -1) !== turn) continue;
        const msg = data?.message as Record<string, unknown> | undefined;
        const content = Array.isArray(msg?.content) ? msg.content : [];
        const replyText = content
          .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
          .map((b: any) => b.text)
          .join('\n')
          .trim();
        if (replyText) {
          const scope = runtime.resolver.resolve(agent.id);
          runtime.recordAssistantReplyAudit(scope.audienceId, replyText, false);
        }
        break;
      }
      return undefined;
    }),
  );

  // Kick off background Python Sidecar startup if enabled without an explicit URL
  if (config.sidecar.enabled && !config.sidecar.url) {
    void runtime.ensureSidecarStarted();
  }

  if (ctx.effect) {
    ctx.effect(() => async () => {
      for (const stop of cleanups) {
        try {
          stop();
        } catch {
          // ignore cleanup errors
        }
      }
      MOUNTED_RUNTIMES.delete(ctx as object);
      await runtime.closeAsync();
    });
  }

  return runtime;
}

/**
 * Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`).
 * Matches `bowenliang123/dsh-context` and DSH core bundle conventions.
 */
export function apply(
  ctx: DshContextLike,
  rawConfig: CompanionLabConfig | Record<string, unknown> = {},
): CompanionLabRuntime {
  return mountCompanionLab(ctx, rawConfig);
}
