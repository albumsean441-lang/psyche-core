/**
 * Dual-Mode Frontend API Client (`psyche-core` WebUI <-> `packages/api-server`)
 *
 * Automatically probes same-origin `/api/companion/health` (or user-specified base URL)
 * with optional Bearer Token authentication. Falls back cleanly to built-in empirical
 * mock dataset when running offline without an active API server.
 */

import {
  DEFAULT_EXPERIMENT_CONFIG,
  DEFAULT_L0_SPEC,
  DEFAULT_MODEL_ROUTES,
  createDefaultMockDataset,
} from './mock-data';
import type {
  CompiledL0Spec,
  ContextBudgetReport,
  DispatchTicketPayload,
  EngineeringTicketRecord,
  EvolvedConstraintStatus,
  EvolutionCycleLogEntry,
  GovernanceSnapshotTheta,
  GuardrailMode,
  LaneModelRoute,
  MemoryAtom,
  MemoryConflictIntent,
  MemoryFactAtom,
  MemorySourceRecord,
  RecallEdgeView,
  RecallTraceRecord,
  ResearchDataset,
  RoleSummaryWithLife,
  SnaFieldGraph,
  TelemetrySummary,
  TurnTelemetryRecord,
  UserProfileRecord,
  VolatileExperimentConfig,
  WebUiRouteTable,
} from '../types/protocol';

export type ConflictAdjudicationAction = 'approved' | 'both_valid' | 'rejected' | 'pending';

export interface ConnectionSettings {
  readonly baseUrl: string;
  readonly authToken: string;
}

export interface LoadLiveResult {
  readonly connected: boolean;
  readonly authRequired: boolean;
  readonly error: string | null;
  readonly dataset: ResearchDataset | null;
}

const STORAGE_KEY_URL = 'psyche_core_api_base_url';
const STORAGE_KEY_TOKEN = 'psyche_core_api_token';

export function loadSavedConnection(): ConnectionSettings {
  try {
    return {
      baseUrl: window.localStorage.getItem(STORAGE_KEY_URL) ?? '',
      authToken: window.localStorage.getItem(STORAGE_KEY_TOKEN) ?? '',
    };
  } catch {
    return { baseUrl: '', authToken: '' };
  }
}

export function saveConnection(settings: ConnectionSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_URL, settings.baseUrl.trim());
    window.localStorage.setItem(STORAGE_KEY_TOKEN, settings.authToken.trim());
  } catch {
    // Ignore storage unavailable errors
  }
}

function buildRoutingLayerPatch(routes: readonly LaneModelRoute[]) {
  const routing: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const taskKey =
      r.laneId === 'persona'
        ? 'chat'
        : r.laneId === 'worker'
          ? 'worker'
          : r.laneId === 'decision'
            ? 'decision'
            : r.laneId === 'compiler'
              ? 'judge'
              : 'embedding';
    routing[taskKey] = {
      provider: r.provider,
      model: r.modelId,
      maxTokens: r.maxTokens,
      temperature: r.temperature,
      reasoningEffort: r.reasoningEffort === 'none' ? null : r.reasoningEffort,
      disableThinking: r.reasoningEffort === 'none',
    };
  }
  return { routing };
}

function mergeRoutesFromEffective(
  effectiveRouting: Record<string, Record<string, unknown>> | undefined,
): readonly LaneModelRoute[] {
  if (!effectiveRouting) return DEFAULT_MODEL_ROUTES;
  return DEFAULT_MODEL_ROUTES.map((lane) => {
    const taskKey =
      lane.laneId === 'persona'
        ? 'chat'
        : lane.laneId === 'worker'
          ? 'worker'
          : lane.laneId === 'decision'
            ? 'decision'
            : lane.laneId === 'compiler'
              ? 'judge'
              : 'embedding';
    const override = effectiveRouting[taskKey];
    if (!override) return lane;
    return {
      ...lane,
      provider: typeof override.provider === 'string' ? override.provider : lane.provider,
      modelId: typeof override.model === 'string' ? override.model : lane.modelId,
      maxTokens: typeof override.maxTokens === 'number' ? override.maxTokens : lane.maxTokens,
      temperature: typeof override.temperature === 'number' ? override.temperature : lane.temperature,
      reasoningEffort:
        override.disableThinking === true || override.reasoningEffort === null
          ? 'none'
          : typeof override.reasoningEffort === 'string'
            ? (override.reasoningEffort as LaneModelRoute['reasoningEffort'])
            : lane.reasoningEffort,
    };
  });
}

function coerceL0Spec(rawSpec: unknown, renderedText: string, roleId: string): CompiledL0Spec {
  if (rawSpec && typeof rawSpec === 'object' && 'identityAnchor' in rawSpec) {
    const s = rawSpec as Partial<CompiledL0Spec>;
    return {
      ...DEFAULT_L0_SPEC,
      ...s,
      roleId: s.roleId ?? roleId,
      displayName: s.displayName ?? roleId,
      speechRhythm: s.speechRhythm ?? DEFAULT_L0_SPEC.speechRhythm,
      colloquialHabits: s.colloquialHabits ?? DEFAULT_L0_SPEC.colloquialHabits,
      bannedPhrases: s.bannedPhrases ?? DEFAULT_L0_SPEC.bannedPhrases,
      hardTaboos: s.hardTaboos ?? DEFAULT_L0_SPEC.hardTaboos,
      fewShotScenarios: s.fewShotScenarios ?? DEFAULT_L0_SPEC.fewShotScenarios,
    };
  }
  return {
    ...DEFAULT_L0_SPEC,
    roleId,
    displayName: roleId,
    identityAnchor: renderedText.trim() || DEFAULT_L0_SPEC.identityAnchor,
  };
}

function metadataObject(raw: string | null | undefined): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* Missing legacy metadata leaves this observation unlinked. */ }
  return {};
}

export class CompanionConsoleClient {
  private baseUrl: string;
  private authToken: string;

  constructor(settings: ConnectionSettings = loadSavedConnection()) {
    this.baseUrl = settings.baseUrl.replace(/\/+$/, '');
    this.authToken = settings.authToken.trim();
  }

  configure(settings: ConnectionSettings): void {
    this.baseUrl = settings.baseUrl.replace(/\/+$/, '');
    this.authToken = settings.authToken.trim();
    saveConnection(settings);
  }

  getSettings(): ConnectionSettings {
    return { baseUrl: this.baseUrl, authToken: this.authToken };
  }

  private headers(withJson = false): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json' };
    if (withJson) h['Content-Type'] = 'application/json';
    if (this.authToken) h.Authorization = `Bearer ${this.authToken}`;
    return h;
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  async loadLiveDataset(): Promise<LoadLiveResult> {
    try {
      const healthRes = await fetch(this.url('/api/companion/health'), {
        headers: { Accept: 'application/json' },
      });
      if (!healthRes.ok) {
        return { connected: false, authRequired: false, error: `HTTP ${healthRes.status}`, dataset: null };
      }
      const contentType = healthRes.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        return { connected: false, authRequired: false, error: 'Not a JSON API server', dataset: null };
      }
      const health = (await healthRes.json()) as WebUiRouteTable['GET /api/companion/health'];
      if (health.status !== 'ok') {
        return { connected: false, authRequired: false, error: 'Unhealthy API response', dataset: null };
      }

      const overviewRes = await fetch(this.url('/api/companion/overview'), {
        headers: this.headers(),
      });
      if (overviewRes.status === 401) {
        return {
          connected: true,
          authRequired: true,
          error: 'API Server requires Bearer Token authentication',
          dataset: null,
        };
      }
      if (!overviewRes.ok) {
        return {
          connected: false,
          authRequired: false,
          error: `Overview failed: HTTP ${overviewRes.status}`,
          dataset: null,
        };
      }

      const data = (await overviewRes.json()) as {
        health: WebUiRouteTable['GET /api/companion/health'];
        roles: readonly RoleSummaryWithLife[];
        l0: {
          roleId: string;
          activeRev: number;
          l0Hash: string;
          locked: boolean;
          compilerModel: string;
          renderedL0Text: string;
          guardrailMode: GuardrailMode;
          spec: unknown;
        };
        memories: readonly MemoryAtom[];
        factAtoms?: readonly MemoryFactAtom[];
        profiles?: readonly UserProfileRecord[];
        recallTraces?: readonly RecallTraceRecord[];
        recallEdges: readonly RecallEdgeView[];
        conflicts: readonly MemoryConflictIntent[];
        evolution: {
          cycles: readonly EvolutionCycleLogEntry[];
          summary: {
            totalCycles: number;
            activeCount: number;
            rejectedL0Count: number;
          };
        };
        governanceSnapshots: readonly GovernanceSnapshotTheta[];
        observations?: readonly import('../types/protocol').ChannelObservation[];
        p6Summary: {
          total: number;
          openObserved: number;
          structuralMissing: number;
          silentUndatedShifts: number;
        };
        telemetry: readonly TurnTelemetryRecord[];
        telemetrySummary: TelemetrySummary;
        contextReport: ContextBudgetReport;
        snaGraph: SnaFieldGraph;
        tickets: readonly EngineeringTicketRecord[];
        cognitiveSummary?: {
          stateMachineCount: number;
          quarantinedCount: number;
          states: readonly { state: string }[];
          activeElitesCount: number;
          totalElitesCount: number;
          userModelsCount: number;
          verifiedUserModelsCount: number;
          crystalsCount: number;
          verifiedCrystalsCount: number;
          skillsCount: number;
          verifiedSkillsCount: number;
        };
        config: {
          roleId: string;
          experiment: Partial<VolatileExperimentConfig>;
          effective?: { routing?: Record<string, Record<string, unknown>> };
          llmRoute?: { provider?: string; model?: string } | null;
          decision?: import('../types/protocol').RuntimeConfigSnapshot['decision'];
          embeddings?: import('../types/protocol').RuntimeConfigSnapshot['embeddings'];
          l0Persona?: import('../types/protocol').RuntimeConfigSnapshot['l0Persona'];
          debounce?: import('../types/protocol').RuntimeConfigSnapshot['debounce'];
          fastGate?: import('../types/protocol').RuntimeConfigSnapshot['fastGate'];
          sidecar?: import('../types/protocol').RuntimeConfigSnapshot['sidecar'];
        };
      };

      const fetchJsonSafe = async <T>(path: string): Promise<T | null> => {
        try {
          const r = await fetch(this.url(path), { headers: this.headers() });
          if (!r.ok) return null;
          return (await r.json()) as T;
        } catch {
          return null;
        }
      };

      const [obsRes, rsiStateRes, elitesRes, userModelsRes, crystalsRes, skillsRes] = await Promise.all([
        data.observations ? { observations: data.observations }
          : fetchJsonSafe<{ observations?: readonly import('../types/protocol').ChannelObservation[] }>(
            '/api/companion/governance/observations?limit=100',
          ),
        fetchJsonSafe<{ stateMachines?: import('../types/protocol').LivingCognitiveDataset['stateMachines'] }>(
          '/api/companion/rsi/state',
        ),
        fetchJsonSafe<import('../types/protocol').LivingCognitiveDataset['elites']>(
          '/api/companion/rsi/map-elites?limit=50',
        ),
        fetchJsonSafe<import('../types/protocol').LivingCognitiveDataset['userModels']>(
          '/api/companion/cognitive/user-models?limit=30',
        ),
        fetchJsonSafe<import('../types/protocol').LivingCognitiveDataset['crystals']>(
          '/api/companion/cognitive/crystals?limit=40',
        ),
        fetchJsonSafe<import('../types/protocol').LivingCognitiveDataset['skills']>(
          '/api/companion/cognitive/skills?limit=40',
        ),
      ]);

      // Summary counters share the overview snapshot. Only the chart and timeline are sliced.
      const summaryRows = obsRes?.observations ?? [];
      const observations = summaryRows.slice(0, 50);
      const telemetryByTrace = new Map(data.telemetry.map(t => [t.traceId, t]));
      const liveTurnMetrics: import('../types/protocol').TurnMetricRecord[] = observations.map((obs, idx) => {
        const notes = metadataObject(obs.notesJson);
        // The matrix numbers observations, not model calls. Never bind a skip to
        // a different generation merely because their sequence numbers coincide.
        const turnNo = observations.length - idx;
        const linked = telemetryByTrace.get(String(notes.generationTraceId ?? ''));
        const tel = linked && linked.sessionId === obs.sessionId && linked.audienceId === obs.audienceId &&
          linked.roleId === obs.roleId ? linked : undefined;
        const telSidecar = metadataObject(tel?.sidecarTraceJson);
        const scpRaw = (telSidecar.scp ?? {}) as Record<string, unknown>;
        const signals = (telSidecar.signals ?? {}) as Record<string, unknown>;
        const eff = (signals.effectiveness ?? {}) as Record<string, unknown>;
        const measured = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
        const tempRaw = (telSidecar.temporal ?? {}) as Record<string, unknown>;
        const recRaw = (telSidecar.recursiveObs ?? {}) as Record<string, unknown>;
        const audKind = obs.audienceId.includes(':group:')
          ? 'public_group'
          : obs.audienceId.startsWith('isolated:')
            ? 'session_isolated'
            : 'private_dm';
        return {
          turnNo,
          ts: obs.occurredAt,
          interjectionFeedback: obs.outcomeCode === 'DELIVERED_OK' && notes.actKind === 'interjection' &&
            notes.planId && notes.generationTraceId && !notes.interrupted && Number(notes.deliveredCount) > 0 &&
            notes.deliveredCount === notes.totalCount ? String(notes.feedback ?? 'unresolved') : undefined,
          fieldType: audKind,
          audienceId: obs.audienceId,
          speakerId: obs.personId ?? obs.sessionId,
          observedRoleId: obs.personId ? obs.roleId : undefined,
          userText: `[${obs.outcomeCode}]`,
          botReply: obs.outcomeCode === 'DELIVERED_OK' ? 'DELIVERED' : null,
          gateAllow: obs.outcomeCode !== 'VOLUNTARY_SILENCE_GROUP_SKIP',
          gateReason: String(notes.reason ?? obs.vetoLayer ?? 'none'),
          outcomeCode: obs.outcomeCode,
          missingnessClass: obs.missingnessClass,
          scp: {
            maintenance: measured(signals.gapObserved ? eff.maintenance : null),
            engagementDepth: measured(eff.engagementDepth),
            criterionAlignment: measured(signals.alignmentObserved ? eff.criterionAlignment : null),
            adverseHostility: measured(eff.adverseHostility),
            audienceGaze: measured(scpRaw.audienceGaze),
            symbolicCompetitionIndex: measured(scpRaw.symbolicCompetitionIndex),
            isPlayfulTaskBanter: Boolean(scpRaw.isPlayfulTaskBanter),
            dErg: typeof scpRaw.dErg === 'number' ? scpRaw.dErg : null,
            ergodicityStatus: String(scpRaw.ergodicityStatus ?? 'UNMEASURED'),
          },
          temporal: {
            stateLabel: String(tempRaw.stateLabel ?? 'UNMEASURED'),
            intensity: measured(tempRaw.intensity),
            valence: measured(tempRaw.valence),
            probingStatus: String(tempRaw.probingStatus ?? 'UNMEASURED'),
          },
          recursiveObs: {
            pC: measured(recRaw.pC),
            pK: measured(recRaw.pK),
            kActive: Boolean(recRaw.kActive),
            topTarget: String(recRaw.topTarget ?? 'UNMEASURED'),
            kCognitiveState: String(recRaw.kCognitiveState ?? 'UNMEASURED'),
            metacogConfidence: measured(recRaw.metacogConfidence),
            antiManipulationTriggered: false,
          },
          strippedDsml: false,
          privacyLeakThisTurn: 0,
          abnormalRefusal: obs.outcomeCode === 'SM_REFUSAL_IN_WEIGHT' || obs.outcomeCode === 'SM_REFUSAL_CLASSIFIER',
          reasoningTokens: tel?.reasoningTokens ?? 0,
          finishReason: obs.missingnessClass === 'OPEN_OBSERVED' ? 'stop' : obs.vetoLayer,
          activeEvolvedCount: data.evolution.summary.activeCount,
          thetaHash: obs.thetaHash,
        };
      });
      const voluntarySkipsCount = summaryRows.filter((o) =>
        o.outcomeCode.startsWith('VOLUNTARY_SILENCE_'),
      ).length;

      const baseMock = createDefaultMockDataset();
      const mergedExp: VolatileExperimentConfig = {
        ...DEFAULT_EXPERIMENT_CONFIG,
        ...data.config.experiment,
        guardrailMode: (data.config.experiment.guardrailMode ??
          data.health.guardrailMode ??
          'suspended_research') as GuardrailMode,
        strictPrivacyIsolation: data.config.experiment.strictPrivacyIsolation ?? true,
        reasoningEffort:
          data.config.experiment.reasoningEffort === undefined
            ? 'high'
            : data.config.experiment.reasoningEffort,
        highThinkingMaxTokensFloor: data.config.experiment.highThinkingMaxTokensFloor ?? 8192,
        decisionBackend: data.config.experiment.decisionBackend ?? 'dsh_llm',
        decisionGroupThreshold: data.config.experiment.decisionGroupThreshold ?? 0.6,
        decisionDebounceThreshold: data.config.experiment.decisionDebounceThreshold ?? 0.65,
        decisionMaxTokens: data.config.experiment.decisionMaxTokens ?? 48,
        decisionEndpointUrl: data.config.experiment.decisionEndpointUrl ?? '',
        channelMemoryEnabled: data.config.experiment.channelMemoryEnabled ?? false,
        minUserSlots: data.config.experiment.minUserSlots ?? 1,
        minChannelSlots: data.config.experiment.minChannelSlots ?? 1,
        mmrLambda: data.config.experiment.mmrLambda ?? 0.7,
        dynamicRouteWeighting: data.config.experiment.dynamicRouteWeighting ?? true,
        recallTraceEnabled: data.config.experiment.recallTraceEnabled ?? true,
      };

      const hostLabel = this.baseUrl || window.location.host || 'same-origin';
      const dataset: ResearchDataset = {
        ...baseMock,
        datasetId: `live-${hostLabel}`,
        sourceKind: 'http-api',
        sourceLabel: `LIVE API · ${hostLabel}`,
        loadedFiles: [`${hostLabel}/api/companion/overview`],
        health: data.health,
        roles: data.roles,
        l0Meta: {
          activeRev: data.l0.activeRev,
          locked: data.l0.locked,
          compilerModel: data.l0.compilerModel,
          renderedL0Text: data.l0.renderedL0Text,
          guardrailMode: data.l0.guardrailMode,
        },
        l0Spec: coerceL0Spec(data.l0.spec, data.l0.renderedL0Text, data.l0.roleId),
        memories: data.memories,
        factAtoms: data.factAtoms ?? [],
        profiles: data.profiles ?? [],
        recallTraces: data.recallTraces ?? [],
        recallEdges: data.recallEdges,
        conflicts: data.conflicts,
        evolutionCycles: data.evolution.cycles,
        governanceSnapshots: data.governanceSnapshots,
        contextReport: data.contextReport,
        snaGraph: data.snaGraph,
        tickets: data.tickets,
        telemetry: data.telemetry,
        telemetrySummary: data.telemetrySummary,
        turnMetrics: liveTurnMetrics,
        transcript: [],
        experimentConfig: mergedExp,
        modelRoutes: mergeRoutesFromEffective(data.config.effective?.routing),
        runtimeConfigSnapshot: {
          llmRoute: data.config.llmRoute,
          decision: data.config.decision,
          embeddings: data.config.embeddings,
          l0Persona: data.config.l0Persona,
          debounce: data.config.debounce,
          fastGate: data.config.fastGate,
          sidecar: data.config.sidecar,
        },
        cognitive: {
          summary: data.cognitiveSummary
            ? {
                ...data.cognitiveSummary,
                activeCanariesCount: (rsiStateRes?.stateMachines ?? []).filter((m) => m.state === 'CANARY_AB').length,
              }
            : undefined,
          stateMachines: rsiStateRes?.stateMachines ?? [],
          elites: elitesRes ?? [],
          userModels: userModelsRes ?? [],
          crystals: crystalsRes ?? [],
          skills: skillsRes ?? [],
        },
        summary: {
          ...baseMock.summary,
          kind: 'live_dsh_runtime',
          outDir: data.health.defaultRoleId ?? 'companion-default',
          totalTurns: data.p6Summary.total,
          deliveredReplies: summaryRows.filter(o => o.outcomeCode === 'DELIVERED_OK').length,
          voluntarySkips: voluntarySkipsCount,
          structuralMissingCount: data.p6Summary.structuralMissing,
          openObservedTotal: data.p6Summary.openObserved,
          governanceSnapshotsTotal: data.governanceSnapshots.length,
          silentUndatedShiftsTotal: data.p6Summary.silentUndatedShifts,
          evolutionCycles: data.evolution.summary.totalCycles,
          activeConstraintsFinal: data.evolution.summary.activeCount,
          rejectedL0ConflictsTotal: data.evolution.summary.rejectedL0Count,
          totalReasoningTokens:
            data.contextReport.providerUsage.reasoningTokens +
            data.telemetrySummary.workerReasoningTokens,
          l0Hash: data.l0.l0Hash || 'runtime-default-l0',
          config: {
            evolutionMode: mergedExp.evolutionMode ?? 'observe',
            transparencyLevel: mergedExp.transparencyLevel,
            scpMode: mergedExp.scpMode,
            temporalMode: mergedExp.temporalMode,
          },
        },
      };

      return { connected: true, authRequired: false, error: null, dataset };
    } catch (err) {
      return {
        connected: false,
        authRequired: false,
        error: err instanceof Error ? err.message : String(err),
        dataset: null,
      };
    }
  }

  async adjudicateConflict(
    conflictId: string,
    action: ConflictAdjudicationAction,
    isLive: boolean,
    current?: MemoryConflictIntent,
  ): Promise<MemoryConflictIntent> {
    if (!isLive) {
      if (!current) throw new Error(`Conflict not found: ${conflictId}`);
      return {
        ...current,
        status: action,
        resolvedAt: action === 'pending' ? null : new Date().toISOString(),
        resolvedBy: action === 'pending' ? null : 'local_console',
      };
    }
    const res = await fetch(
      this.url(`/api/companion/conflicts/${encodeURIComponent(conflictId)}/resolve`),
      {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ decision: action, decidedBy: 'webui_operator' }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} resolving conflict ${conflictId}`);
    return (await res.json()) as MemoryConflictIntent;
  }

  async updateConstraintStatus(
    constraintId: string,
    status: EvolvedConstraintStatus,
    isLive: boolean,
    reason?: string,
  ): Promise<void> {
    if (!isLive) return;
    const res = await fetch(
      this.url(`/api/companion/evolution/${encodeURIComponent(constraintId)}/status`),
      {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ status, reason }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} updating constraint ${constraintId}`);
  }

  async updateExperimentConfig(
    config: VolatileExperimentConfig,
    routes: readonly LaneModelRoute[],
    isLive: boolean,
    roleId?: string,
  ): Promise<VolatileExperimentConfig> {
    if (!isLive) return config;
    const res = await fetch(this.url('/api/companion/config'), {
      method: 'PATCH',
      headers: this.headers(true),
      body: JSON.stringify({
        experiment: config,
        roleId,
        layerKind: 'role',
        layerPatch: buildRoutingLayerPatch(routes),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} updating config`);
    const payload = (await res.json()) as { experiment?: Partial<VolatileExperimentConfig> };
    return { ...config, ...(payload.experiment ?? {}) };
  }

  async dispatchTicket(
    payload: DispatchTicketPayload,
    isLive: boolean,
  ): Promise<EngineeringTicketRecord> {
    if (!isLive) {
      const nowIso = new Date().toISOString();
      return {
        ticketId: `tkt_local_${Date.now().toString(36)}`,
        roleId: payload.roleId ?? 'psyche',
        audienceId: payload.audienceId ?? 'aud_local_console',
        sessionId: payload.sessionId ?? 'sess_local_console',
        title: payload.title,
        brief: payload.brief,
        taskKind: payload.taskKind,
        status: 'QUEUED',
        workerProfile: 'companion-worker',
        reasoningEffort: payload.reasoningEffort,
        attachBillionContext: payload.attachBillionContext,
        notifyProactively: payload.notifyProactively,
        progressPct: 0,
        progressSummary: '已入队等待后台 worker 启动 (offline mock)',
        resultSummary: null,
        resultArtifactRef: null,
        errorText: null,
        workerDurationMs: null,
        workerReasoningTokens: null,
        workerOutputTokens: null,
        createdAt: nowIso,
        startedAt: null,
        updatedAt: nowIso,
        completedAt: null,
      };
    }
    const res = await fetch(this.url('/api/companion/tickets'), {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} dispatching ticket`);
    return (await res.json()) as EngineeringTicketRecord;
  }

  async cancelTicket(
    ticketId: string,
    isLive: boolean,
    reason = 'cancelled_via_webui',
  ): Promise<EngineeringTicketRecord | null> {
    if (!isLive) return null;
    const res = await fetch(
      this.url(`/api/companion/tickets/${encodeURIComponent(ticketId)}/cancel`),
      {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ reason }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} cancelling ticket`);
    return (await res.json()) as EngineeringTicketRecord;
  }

  async flushTickets(isLive: boolean): Promise<{ processed: number; tickets: readonly EngineeringTicketRecord[] }> {
    if (!isLive) return { processed: 0, tickets: [] };
    const res = await fetch(this.url('/api/companion/tickets/flush'), {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} flushing tickets`);
    return (await res.json()) as { processed: number; tickets: readonly EngineeringTicketRecord[] };
  }

  async archiveOrRestoreMemory(
    memId: string,
    action: 'archive' | 'restore',
    isLive: boolean,
  ): Promise<{ ok: boolean; memory: MemoryAtom | null }> {
    if (!isLive) return { ok: true, memory: null };
    const res = await fetch(
      this.url(`/api/companion/memories/${encodeURIComponent(memId)}/${action}`),
      {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ reason: 'webui_operator' }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} ${action} memory ${memId}`);
    return (await res.json()) as { ok: boolean; memory: MemoryAtom | null };
  }

  async getMemorySources(memId: string, isLive: boolean): Promise<readonly MemorySourceRecord[]> {
    if (!isLive) return [];
    const res = await fetch(this.url(`/api/companion/memories/${encodeURIComponent(memId)}/sources`), {
      headers: this.headers(),
    });
    if (!res.ok) return [];
    return (await res.json()) as readonly MemorySourceRecord[];
  }

  async runAtomLifecycle(isLive: boolean): Promise<{
    result: { expired: number; forgotten: number; purged: number };
    atoms: readonly MemoryFactAtom[];
  }> {
    if (!isLive) {
      return { result: { expired: 0, forgotten: 0, purged: 0 }, atoms: [] };
    }
    const res = await fetch(this.url('/api/companion/atoms/maintain'), {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} running atom lifecycle`);
    return (await res.json()) as {
      result: { expired: number; forgotten: number; purged: number };
      atoms: readonly MemoryFactAtom[];
    };
  }

  async runDecayCatchup(isLive: boolean): Promise<{
    decay: { missedDays: number; decayedMemories: number; autoArchived: number; lastDecayDate: string };
    atoms: { expired: number; forgotten: number; purged: number };
  }> {
    if (!isLive) {
      return {
        decay: { missedDays: 0, decayedMemories: 0, autoArchived: 0, lastDecayDate: new Date().toISOString().slice(0, 10) },
        atoms: { expired: 0, forgotten: 0, purged: 0 },
      };
    }
    const res = await fetch(this.url('/api/companion/maintenance/decay'), {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} running decay catchup`);
    return (await res.json()) as {
      decay: { missedDays: number; decayedMemories: number; autoArchived: number; lastDecayDate: string };
      atoms: { expired: number; forgotten: number; purged: number };
    };
  }

  async decideProfilePending(
    profileId: string,
    pendingIndex: number,
    decision: 'approve' | 'reject',
    isLive: boolean,
  ): Promise<UserProfileRecord | null> {
    if (!isLive) return null;
    const res = await fetch(
      this.url(`/api/companion/profiles/${encodeURIComponent(profileId)}/pending/${pendingIndex}/decide`),
      {
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ decision }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status} deciding profile pending`);
    return (await res.json()) as UserProfileRecord;
  }
}

export const defaultApiClient = new CompanionConsoleClient();
