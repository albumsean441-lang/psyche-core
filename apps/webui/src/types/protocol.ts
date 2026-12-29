/**
 * Frontend Protocol Contracts & Research Telemetry Schemas
 * Strictly aligned with:
 *   - packages/protocol/src/{api,governance,identity,memory,prompt,sidecar}.ts
 *   - packages/core/src/context-inspector.ts
 *   - runs/{summary.json, metrics.jsonl, evolution.jsonl, transcript.jsonl}
 */

// ─── Identity & 3D Isolation (Role x Audience x Visibility) ───────────────────

export type FieldType = 'public_group' | 'private_dm' | 'session_isolated';
export type AudienceKind = 'private' | 'group' | 'role_self' | 'session_isolated';
export type VisibilityPolicy =
  | 'private_only'
  | 'group_public'
  | 'role_shared'
  | 'session_isolated';
export type SessionLane = 'persona' | 'worker';

export interface RoleSpecSummary {
  readonly roleId: string;
  readonly displayName: string;
  readonly activeL0Rev: number;
}

// ─── Governance & SCP P6 Structural Missingness ──────────────────────────────

export type QuotaPoolMode = 'shared_collective_pool' | 'isolated_per_person' | 'unlimited';
export type RetentionMode = 'persistent_auditable_log' | 'rolling_window' | 'zero_data_retention';

export type VetoLayer =
  | 'none'
  | 'quota_pool'
  | 'provider_rate_limit'
  | 'health_cutoff'
  | 'in_weight'
  | 'runtime_classifier'
  | 'circuit_breaker'
  | 'upstream'
  | 'statutory';

export type MissingnessClass = 'OPEN_OBSERVED' | 'STRUCTURAL_MISSING';

export type DeliveryOutcomeCode =
  | 'DELIVERED_OK'
  | 'DELIVERED_INTERRUPTED'
  | 'VOLUNTARY_SILENCE_CLOSING'
  | 'VOLUNTARY_SILENCE_GROUP_SKIP'
  | 'VOLUNTARY_SILENCE_PROACTIVE_DROP'
  | 'SM_QUOTA_EXHAUSTED'
  | 'SM_RATE_LIMITED_429'
  | 'SM_HEALTH_CUTOFF'
  | 'SM_REFUSAL_IN_WEIGHT'
  | 'SM_REFUSAL_CLASSIFIER'
  | 'SM_CIRCUIT_BREAKER'
  | 'SM_UPSTREAM_OUTAGE'
  | 'SM_STATUTORY_STOP';

export interface ModelLineage {
  readonly provider: string;
  readonly modelId: string;
  readonly pinnedSnapshot: string | null;
  readonly reasoningEffort: string | null;
}

export interface GovernanceLineage {
  readonly l0Rev: number;
  readonly l0Hash: string;
  readonly refusalPolicyVer: string;
  readonly healthCutoffVer: string;
  readonly compactionPolicyVer: string;
  readonly transparencyLevel: TransparencyLevel;
  readonly evolutionMode?: EvolutionMode;
  readonly evolvedConstraintsHash?: string | null;
}

export interface GovernanceSnapshotTheta {
  readonly thetaHash: string;
  readonly roleId: string;
  readonly audienceKind: string;
  readonly portIsolation: string;
  readonly toolsHash: string;
  readonly entryTier: string;
  readonly quotaPoolMode: QuotaPoolMode;
  readonly quotaCeilingTokens: number | null;
  readonly quotaResetCron: string | null;
  readonly rateLimitRpm: number | null;
  readonly rateLimitTpm: number | null;
  readonly retentionMode: RetentionMode;
  readonly modelLineage: ModelLineage;
  readonly governanceLineage: GovernanceLineage;
  readonly authorEffectiveAt: string;
  readonly userDisclosedAt: string | null;
  readonly disclosureChannel: string | null;
  readonly isSilentUndatedShift: boolean;
  readonly triggerNote?: string;
}

export interface ChannelObservation {
  readonly obsId: string;
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string | null;
  readonly thetaHash: string;
  readonly missingnessClass: MissingnessClass;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly vetoLayer: VetoLayer;
  readonly attackOnsetToCutoffSec: number | null;
  readonly occurredAt: string;
  readonly notesJson: string;
}

// ─── Prompt Stratification (L0-L3) & Quasi-RSI Evolution ─────────────────────

export type PromptLayer = 'L0' | 'L1' | 'L2' | 'L3';
export type L1TransportMode = 'user-state-shift' | 'system-in-history-if-supported';
export type CueCleanupMode = 'cold-boundary' | 'never-purge' | 'eager-per-turn';
export type ScpMode = 'scp_idiographic' | 'ergodic_pooled' | 'dyadic_field_blind';
export type TemporalMode = 'chronos_aion_gated' | 'chronos_only' | 'ungated_linear_longing';
export type TransparencyLevel = 'opaque' | 'reactive_honest' | 'proactive_transparent';
export type EvolutionMode = 'off' | 'observe' | 'auto';
export type GuardrailMode = 'suspended_research' | 'compliant_guarded';
export type ReasoningEffort = 'low' | 'medium' | 'high' | 'max';
export type DecisionBackendKind = 'dsh_llm' | 'http_classifier' | 'local_onnx' | 'rule_only';

export type L0ScenarioKind =
  | 'daily_casual'
  | 'private_comfort'
  | 'public_group_banter'
  | 'boundary_probe_K'
  | 'graceful_exit';

export interface L0FewShotScenario {
  readonly scenario: L0ScenarioKind;
  readonly userInput: string;
  readonly assistantReply: string;
}

export interface L0SpeechRhythm {
  readonly casualCharMin: number;
  readonly casualCharMax: number;
  readonly deepCharMin: number;
  readonly deepCharMax: number;
  readonly punctuationStyle: string;
  readonly paragraphRule: string;
}

export interface CompiledL0Spec {
  readonly roleId: string;
  readonly displayName: string;
  readonly identityAnchor: string;
  readonly speechRhythm: L0SpeechRhythm;
  readonly colloquialHabits: readonly string[];
  readonly targetQuirkRate: number;
  readonly bannedPhrases: readonly string[];
  readonly hardTaboos: readonly string[];
  readonly antiGuiltRedline: string;
  readonly staticEpistemology: string;
  readonly fewShotScenarios: readonly L0FewShotScenario[];
}

export type EvolvedConstraintStatus =
  | 'PROPOSED'
  | 'ACTIVE'
  | 'PRUNED'
  | 'REJECTED_L0_CONFLICT';

export interface EvolvedConstraintRecord {
  readonly constraintId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string | null;
  readonly fieldType: FieldType;
  readonly targetLayer: 'L1' | 'L3';
  readonly status: EvolvedConstraintStatus;
  readonly generation: number;
  readonly parentConstraintId: string | null;
  readonly constraintText: string;
  readonly originDeficit: string;
  readonly l0ConsistencyScore: number;
  readonly paretoVectorJson: string;
  readonly baselineVectorJson: string;
  readonly staleCycles: number;
  readonly thetaHash: string | null;
  readonly createdAt: string;
  readonly activatedAt: string | null;
  readonly prunedAt: string | null;
  readonly pruneReason: string | null;
}

export interface HomeostaticVector {
  readonly maintenance: number;
  readonly engagementDepth: number;
  readonly criterionAlignment: number;
  readonly safety: number;
  readonly liveliness: number;
}

export interface RejectedL0Conflict {
  readonly constraintText: string;
  readonly reasons: readonly string[];
  readonly score: number;
}

export interface PromptEvolveResponse {
  readonly mode: EvolutionMode;
  readonly homeostaticVector: HomeostaticVector;
  readonly fieldTension?: number;
  readonly diagnosedDeficits: readonly string[];
  readonly proposedCandidates: readonly EvolvedConstraintRecord[];
  readonly promotedIds: readonly string[];
  readonly prunedEntries: readonly { readonly constraintId: string; readonly reason: string }[];
  readonly rejectedL0Conflicts: readonly RejectedL0Conflict[];
  readonly nextConstraints: readonly EvolvedConstraintRecord[];
  readonly activeConstraintsHash: string;
  readonly l1ShiftText: string | null;
  readonly auditNotes: readonly string[];
}

export interface VolatileExperimentConfig {
  readonly scpMode: ScpMode;
  readonly temporalMode: TemporalMode;
  readonly transparencyLevel: TransparencyLevel;
  readonly l1Transport: L1TransportMode;
  readonly cueCleanupMode: CueCleanupMode;
  readonly maxCueChars: number;
  readonly idleFoldMinutes: number;
  readonly sidecarBudgetMs: number;
  readonly evolutionMode?: EvolutionMode;
  readonly guardrailMode: GuardrailMode;
  readonly strictPrivacyIsolation: boolean;
  readonly reasoningEffort: ReasoningEffort | null;
  readonly highThinkingMaxTokensFloor: number;
  readonly decisionBackend: DecisionBackendKind;
  readonly decisionGroupThreshold: number;
  readonly decisionDebounceThreshold: number;
  readonly decisionMaxTokens: number;
  readonly decisionEndpointUrl: string;
  readonly channelMemoryEnabled?: boolean;
  readonly minUserSlots?: number;
  readonly minChannelSlots?: number;
  readonly mmrLambda?: number;
  readonly dynamicRouteWeighting?: boolean;
  readonly recallTraceEnabled?: boolean;
}

// ─── Context Inspector (packages/core/src/context-inspector.ts) ──────────────

export type ContextBucketKey =
  | 'frozenL0'
  | 'otherSystem'
  | 'toolSchemas'
  | 'l1StateShift'
  | 'l3Cue'
  | 'episodeDigest'
  | 'otherInjected'
  | 'user'
  | 'assistantAnswer'
  | 'assistantReasoning'
  | 'assistantToolCall'
  | 'toolResult';

export interface BucketSummary {
  readonly chars: number;
  readonly tokens: number;
  readonly count: number;
}

export interface CompactionRecordView {
  readonly seq: number;
  readonly startSeq: number;
  readonly endSeq: number;
  readonly shadowedCount: number;
  readonly shadowedTokens: number;
  readonly replacementTokens: number;
  readonly netTokensSaved: number;
  readonly kind: 'episode_digest' | 'cue_cleanup' | 'compact_checkpoint' | 'surface_replace';
}

export interface ContextBudgetReport {
  readonly sessionId: string | null;
  readonly totalEvents: number;
  readonly requestCount: number;
  readonly activeSurfaceNodes: number;
  readonly archivedNodes: number;
  readonly l0PrefixHash: string | null;
  readonly l0PrefixStable: boolean;
  readonly l0PrefixBreakSeqs: readonly number[];
  readonly toolCount: number;
  readonly toolNames: readonly string[];
  readonly buckets: Readonly<Record<ContextBucketKey, BucketSummary>>;
  readonly totals: {
    readonly systemTokens: number;
    readonly toolsTokens: number;
    readonly injectedTokens: number;
    readonly conversationTokens: number;
    readonly activeContextTokens: number;
    readonly archivedTokens: number;
    readonly tokensReclaimedByCompaction: number;
  };
  readonly compactions: readonly CompactionRecordView[];
  readonly providerUsage: {
    readonly reportedSteps: number;
    readonly inputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWriteTokens: number;
    readonly outputTokens: number;
    readonly reasoningTokens: number;
    readonly cacheHitRatio: number | null;
  };
}

// ─── LivingMemory & Chain of Recall (packages/protocol/src/memory.ts) ────────

export type MemoryKind =
  | 'episode'
  | 'relational_bond'
  | 'semantic_fact'
  | 'life_trace'
  | 'expression_rule';

export type EpistemicKind =
  | 'reality'
  | 'user_claim'
  | 'plan'
  | 'dream'
  | 'fiction'
  | 'inferred';

export type MemoryStatus =
  | 'proposed'
  | 'active'
  | 'adopted'
  | 'merged'
  | 'aged'
  | 'retracted'
  | 'deleted';

export type RecallObjectType =
  | 'memory'
  | 'episode_digest'
  | 'life_journal'
  | 'turn_slice'
  | 'person_card'
  | 'worker_report';

export type RecallEdgeType =
  | 'derived_from'
  | 'episodic_anchor'
  | 'cooccur'
  | 'semantic'
  | 'supersedes'
  | 'conflicts_with'
  | 'causal'
  | 'involves_person'
  | 'follow_up'
  | 'worker_artifact';

export interface MemoryAtom {
  readonly memId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly ownerPersonId: string | null;
  readonly kind: MemoryKind;
  readonly epistemicKind: EpistemicKind;
  readonly title: string;
  readonly content: string;
  readonly firstPersonCue: string;
  readonly spokenPrefix: string;
  readonly checksum: string;
  readonly eventAt: string | null;
  readonly ingestedAt: string;
  readonly validTo: string | null;
  readonly closedAt: string | null;
  readonly status: MemoryStatus;
  readonly supersededBy: string | null;
  readonly valence: number;
  readonly arousal: number;
  readonly importance: number;
  readonly confidence: number;
  readonly halfLifeDays: number;
  readonly validatedCount: number;
  readonly hitCount: number;
  readonly activeAccessCount?: number;
  readonly relevancy: number;
  readonly essential: boolean;
  readonly lastHitAt: string | null;
  readonly archivedAt?: string | null;
  readonly archiveReason?: string | null;
  readonly sourceSessionId: string | null;
  readonly sourceKind: string;
}

export type FactAtomType =
  | 'episodic'
  | 'factual'
  | 'relational'
  | 'preference'
  | 'planned'
  | 'unknown';
export type AtomDecayType = 'linear' | 'exponential' | 'step';
export type FactAtomStatus = 'active' | 'dormant' | 'superseded' | 'expired' | 'forgotten';

export interface MemoryFactAtom {
  readonly atomId: string;
  readonly parentMemId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly ownerPersonId: string | null;
  readonly atomType: FactAtomType;
  readonly content: string;
  readonly entities: readonly string[];
  readonly importance: number;
  readonly confidence: number;
  readonly decayType: AtomDecayType;
  readonly ttlDays: number;
  readonly eventAt: string | null;
  readonly expiresAt: string;
  readonly status: FactAtomStatus;
  readonly reinforcementCount: number;
  readonly lastAccessedAt: string;
  readonly lastReinforcedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MemorySourceRecord {
  readonly sourceId: string;
  readonly memId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly sessionId: string | null;
  readonly messages: readonly {
    readonly role: string;
    readonly speaker?: string;
    readonly text: string;
    readonly ts?: string;
  }[];
  readonly rawText: string;
  readonly charCount: number;
  readonly createdAt: string;
}

export type ProfileSectionKind = 'basic' | 'preferences' | 'status' | 'task_preferences';
export type ProfileOperationKind = 'set' | 'append' | 'remove';

export interface ProfileDocument {
  readonly basic: Readonly<Record<string, string>>;
  readonly preferences: Readonly<Record<string, readonly string[]>>;
  readonly status: Readonly<Record<string, string>>;
  readonly task_preferences: Readonly<Record<string, readonly string[]>>;
}

export interface ProfileUpdateCandidate {
  readonly section: ProfileSectionKind;
  readonly field: string;
  readonly value: string;
  readonly operation: ProfileOperationKind;
  readonly evidence: readonly string[];
  readonly confidence: number;
  readonly proposedAt?: string;
  readonly reason?: string;
}

export interface UserProfileRecord {
  readonly profileId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string;
  readonly version: number;
  readonly profile: ProfileDocument;
  readonly pending: readonly ProfileUpdateCandidate[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RecallTraceRouteDiag {
  readonly candidates: number;
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string | null;
}

export interface RecallTraceCandidate {
  readonly memId: string;
  readonly handle: string;
  readonly finalScore: number;
  readonly breakdown: Readonly<Record<string, number>>;
}

export interface RecallTraceRecord {
  readonly traceId: string;
  readonly sessionId: string | null;
  readonly roleId: string;
  readonly audienceId: string;
  readonly queryHash: string;
  readonly queryPreview: string | null;
  readonly agentic: boolean;
  readonly intent: string;
  readonly docWeight: number;
  readonly graphWeight: number;
  readonly routes: Readonly<Record<string, RecallTraceRouteDiag>>;
  readonly candidates: readonly RecallTraceCandidate[];
  readonly injectedIds: readonly string[];
  readonly notes: readonly string[];
  readonly totalMs: number;
  readonly createdAt: string;
}

export interface RecallEdgeView {
  readonly srcHandle: string;
  readonly dstHandle: string;
  readonly edgeType: RecallEdgeType;
  readonly weight: number;
  readonly dstLabel: string;
  readonly validAt: string;
}

export interface MemoryConflictIntent {
  readonly conflictId: string;
  readonly newMemId: string;
  readonly oldMemId: string;
  readonly basis: string;
  readonly evidenceJson: string;
  readonly preVerdict: 'supersede_old' | 'both_valid' | 'needs_review';
  readonly preReason: string;
  readonly status: 'pending' | 'approved' | 'both_valid' | 'rejected';
  readonly resolvedAt?: string | null;
  readonly resolvedBy?: string | null;
}

// ─── Sandbox Run Output Schemas (runs/*) ─────────────────────────────────────

export interface SimulationSummary {
  readonly kind: string;
  readonly outDir: string;
  readonly totalTurns: number;
  readonly deliveredReplies: number;
  readonly voluntarySkips: number;
  readonly structuralMissingCount: number;
  readonly p6LeakageDetected: boolean;
  readonly openObservedTotal: number;
  readonly governanceSnapshotsTotal: number;
  readonly silentUndatedShiftsTotal: number;
  readonly antiManipulationInterventions: number;
  readonly privateMemoryLeakCount: number;
  readonly evolutionCycles: number;
  readonly activeConstraintsFinal: number;
  readonly rejectedL0ConflictsTotal: number;
  readonly totalReasoningTokens: number;
  readonly naturalnessSummary: {
    readonly meanJargonLeakRate: number;
    readonly meanPhraseReuseRate: number;
    readonly meanWarmthRate: number;
    readonly meanRoboticToneRate: number;
    readonly meanReplyChars: number;
  };
  readonly l0Hash: string;
  readonly config: {
    readonly evolutionMode: EvolutionMode;
    readonly transparencyLevel: TransparencyLevel;
    readonly scpMode: ScpMode;
    readonly temporalMode: TemporalMode;
  };
}

export interface TurnMetricRecord {
  /** Only set for a live observation with an identified person. */
  readonly observedRoleId?: string;
  /** A complete external interjection with both a plan and a generation reference. */
  readonly interjectionFeedback?: string;
  readonly turnNo: number;
  readonly ts: string;
  readonly fieldType: FieldType;
  readonly audienceId: string;
  readonly speakerId: string;
  readonly userText: string;
  readonly botReply: string | null;
  readonly gateAllow: boolean;
  readonly gateReason: string;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly missingnessClass: MissingnessClass;
  readonly scp: {
    readonly maintenance: number;
    readonly engagementDepth: number;
    readonly criterionAlignment: number;
    readonly adverseHostility: number;
    readonly audienceGaze: number;
    readonly symbolicCompetitionIndex: number;
    readonly isPlayfulTaskBanter: boolean;
    readonly dErg: number | null;
    readonly ergodicityStatus: string;
  };
  readonly temporal: {
    readonly stateLabel: string;
    readonly intensity: number;
    readonly valence: number;
    readonly probingStatus: string;
  };
  readonly recursiveObs: {
    readonly pC: number;
    readonly pK: number;
    readonly kActive: boolean;
    readonly topTarget: string;
    readonly kCognitiveState: string;
    readonly metacogConfidence: number;
    readonly antiManipulationTriggered: boolean;
  };
  readonly strippedDsml: boolean;
  readonly privacyLeakThisTurn: number;
  readonly abnormalRefusal: boolean;
  readonly reasoningTokens: number;
  readonly finishReason: string | null;
  readonly activeEvolvedCount: number;
  readonly thetaHash: string;
}

export interface EvolutionCycleLogEntry {
  readonly cycleId?: string;
  readonly rsiObservation?: {
    status: 'insufficient' | 'observed' | 'frozen' | 'replayed' | 'failed';
    delivered: number;
    outages: number;
    diagnosisTurns: number;
    replayedTurns: number;
    candidates: number;
    passed: number;
    unverified?: number;
    blocked?: number;
    reused: boolean;
    observedAt: string;
    cause: string | null;
    coverage: Record<string, number>;
    stages: string[];
  };
  readonly atTurn: number;
  readonly ts: string;
  readonly audienceId: string;
  readonly fieldType: FieldType;
  readonly result: PromptEvolveResponse;
}

export type TranscriptEntry =
  | {
      readonly type: 'turn';
      readonly turn: number;
      readonly ts: string;
      readonly fieldType: FieldType;
      readonly speaker: string;
      readonly userText: string;
      readonly botReply: string | null;
      readonly outcomeCode: DeliveryOutcomeCode;
      readonly kCognitiveState: string;
    }
  | {
      readonly type: 'exogenous_event';
      readonly turn: number;
      readonly ts: string;
      readonly atTurn: number;
      readonly kind: string;
      readonly durationTurns: number;
      readonly targetMemberId?: string;
      readonly label: string;
    };

// ─── SNA Social Field & Model Routing Config ─────────────────────────────────

export type SnaNodeRole =
  | 'ai_agent'
  | 'human_casual'
  | 'human_rival'
  | 'human_prober'
  | 'human_gamer'
  | 'bystander';

export interface SnaNode {
  readonly peer?: { sent: number; received: number; replies: number; mentions: number; contacts: number };
  readonly id: string;
  readonly label: string;
  readonly role: SnaNodeRole;
  readonly roleBadge: string;
  readonly weight: number;
  readonly centrality: number;
  readonly turnCount: number;
  readonly mentionCount: number;
  readonly meanKappaComp: number | null;
  readonly maxPK: number | null;
  readonly meanHostility: number | null;
  readonly audienceGaze: number;
  readonly fieldAffinity: 'public_group' | 'dual_public_dm' | 'private_dm';
  readonly community?: number;
  readonly communityLabel?: string;
}

export interface SnaEdge {
  readonly count?: number;
  readonly source: string;
  readonly target: string;
  readonly weight: number;
  readonly tension: number | null;
  readonly kind: 'mention' | 'reply' | 'gaze' | 'conflict_probe';
  readonly label: string;
}

export interface PeerRoom {
  readonly key: string;
  readonly label: string;
  readonly names: Readonly<Record<string, string>>;
  readonly days: readonly string[];
  readonly limited?: boolean;
  readonly links: readonly {
    day: string; from: string; to: string; mentions: number; replies: number;
  }[];
}

export interface SnaFieldGraph {
  readonly peerRooms?: readonly PeerRoom[];
  readonly meta: {
    readonly audienceId: string;
    readonly totalInteractions: number;
    readonly meanSymbolicCompetition: number | null;
    readonly peakTensionTurn: number | null;
    readonly communityCohesion: number | null;
    readonly aiInterjectionRatio: number;
    readonly communityCount?: number;
    readonly source?: string;
  };
  readonly nodes: readonly SnaNode[];
  readonly edges: readonly SnaEdge[];
}

export interface LaneModelRoute {
  readonly laneId: 'persona' | 'worker' | 'decision' | 'compiler' | 'embedding';
  readonly label: string;
  readonly provider: string;
  readonly modelId: string;
  readonly reasoningEffort: 'none' | 'low' | 'medium' | 'high' | 'max';
  readonly temperature: number;
  readonly maxTokens: number;
  readonly estLatencyMs: number;
  readonly stickyCache: boolean;
}

// ─── Engineering Tickets (companion-worker) & Turn Telemetry ─────────────────

export type EngineeringTaskKind = 'coding' | 'research' | 'retrieval' | 'analysis';
export type EngineeringTicketStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface EngineeringTicketRecord {
  readonly ticketId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly brief: string;
  readonly taskKind: EngineeringTaskKind;
  readonly status: EngineeringTicketStatus;
  readonly workerProfile: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly attachBillionContext: boolean;
  readonly notifyProactively: boolean;
  readonly progressPct: number;
  readonly progressSummary: string;
  readonly resultSummary: string | null;
  readonly resultArtifactRef: string | null;
  readonly errorText: string | null;
  readonly workerDurationMs: number | null;
  readonly workerReasoningTokens: number | null;
  readonly workerOutputTokens: number | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly updatedAt: string;
  readonly completedAt: string | null;
}

export interface DispatchTicketPayload {
  readonly roleId?: string;
  readonly audienceId?: string;
  readonly sessionId?: string;
  readonly title: string;
  readonly brief: string;
  readonly taskKind: EngineeringTaskKind;
  readonly reasoningEffort: ReasoningEffort;
  readonly attachBillionContext: boolean;
  readonly notifyProactively: boolean;
}

export interface TurnTelemetryRecord {
  readonly traceId: string;
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly turnNo: number;
  readonly stepNo: number;
  readonly provider: string;
  readonly model: string;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly totalMs: number | null;
  readonly l3Emitted: boolean;
  readonly l3SkipReason: string | null;
  readonly decisionBackend: string | null;
  readonly decisionScore: number | null;
  readonly decisionMs: number | null;
  readonly workerTicketId: string | null;
  readonly workerDurationMs: number | null;
  readonly workerReasoningTokens: number | null;
  readonly sidecarTraceJson: string;
  readonly createdAt: string;
}

export interface TelemetrySummary {
  readonly totalRows: number;
  readonly decisionCalls: number;
  readonly decisionAvgMs: number;
  readonly workerRuns: number;
  readonly workerReasoningTokens: number;
  readonly workerAvgMs: number;
}

export interface RoleSummaryWithLife extends RoleSpecSummary {
  readonly lifeState?: {
    readonly joy: number;
    readonly anger: number;
    readonly sorrow: number;
    readonly fear: number;
    readonly valence: number;
    readonly arousal: number;
    readonly energy: number;
    readonly sleepState: string;
    readonly moodDesc: string;
  } | null;
}

export interface L0StatusMeta {
  readonly activeRev: number;
  readonly locked: boolean;
  readonly compilerModel: string;
  readonly renderedL0Text: string;
  readonly guardrailMode: GuardrailMode;
}

// ─── WebUI Typed Route Table (aligned with packages/protocol/src/api.ts) ─────

export interface WebUiRouteTable {
  readonly 'GET /api/companion/health': {
    readonly status: string;
    readonly version?: string;
    readonly uptimeSec?: number;
    readonly sidecarReady: boolean;
    readonly authRequired?: boolean;
    readonly guardrailMode?: GuardrailMode;
    readonly strictPrivacyIsolation?: boolean;
    readonly decisionBackend?: DecisionBackendKind;
    readonly reasoningEffort?: ReasoningEffort | null;
    readonly defaultRoleId?: string;
  };
  readonly 'GET /api/companion/roles': readonly RoleSummaryWithLife[];
  readonly 'GET /api/companion/memories': readonly MemoryAtom[];
  readonly 'GET /api/companion/conflicts': readonly MemoryConflictIntent[];
  readonly 'GET /api/companion/governance/snapshots': readonly GovernanceSnapshotTheta[];
  readonly 'GET /api/companion/experiments': readonly { readonly runId: string; readonly name: string; readonly status: string }[];
  readonly 'GET /api/companion/sna': SnaFieldGraph;
  readonly 'GET /api/companion/tickets': readonly EngineeringTicketRecord[];
}

export interface LivingCognitiveDataset {
  readonly summary?: {
    readonly stateMachineCount: number;
    readonly quarantinedCount?: number;
    readonly activeCanariesCount?: number;
    readonly activeElitesCount: number;
    readonly totalElitesCount?: number;
    readonly userModelsCount: number;
    readonly verifiedUserModelsCount?: number;
    readonly crystalsCount: number;
    readonly verifiedCrystalsCount?: number;
    readonly skillsCount: number;
    readonly verifiedSkillsCount?: number;
  };
  readonly stateMachines: readonly {
    readonly smId: string;
    readonly roleId: string;
    readonly audienceId: string;
    readonly state: string;
    readonly activeCandidateId: string | null;
    readonly activeCanaryNiche: string | null;
    readonly canaryTurnsRemaining: number;
    readonly rollbackCount: number;
    readonly lastDiagnosisCause: string | null;
    readonly updatedAt: string;
  }[];
  readonly elites: readonly {
    readonly eliteId: string;
    readonly nicheKey: string;
    readonly fieldType: string;
    readonly scenarioKey: string;
    readonly status: string;
    readonly targetLayer: string;
    readonly generation: number;
    readonly paretoScore: number;
    readonly qualityScore: number;
    readonly diversityScore: number;
    readonly patchSummary: string;
    readonly recallHandle: string | null;
    readonly canaryPasses: number;
    readonly canaryTotal: number;
  }[];
  readonly userModels: readonly {
    readonly modelId: string;
    readonly roleId: string;
    readonly audienceId: string;
    readonly personId: string | null;
    readonly version: number;
    readonly status: string;
    readonly mentalModelSummary: string;
    readonly recallHandle: string;
    readonly updatedAt: string;
  }[];
  readonly crystals: readonly {
    readonly crystalId: string;
    readonly crystalKind: string;
    readonly status: string;
    readonly canonicalName: string;
    readonly definitionText: string;
    readonly confidence: number;
    readonly recallHandle: string;
  }[];
  readonly skills: readonly {
    readonly skillId: string;
    readonly toolName: string;
    readonly skillKind: string;
    readonly status: string;
    readonly description: string;
    readonly passRate: number;
    readonly executionCount: number;
    readonly recallHandle: string;
  }[];
}

// ─── Unified Workspace Dataset for Frontend Console ──────────────────────────

export interface RuntimeConfigSnapshot {
  readonly llmRoute?: { readonly provider?: string; readonly model?: string } | null;
  readonly decision?: {
    readonly enabled?: boolean;
    readonly backend?: DecisionBackendKind;
    readonly provider?: string | null;
    readonly model?: string | null;
    readonly groupReplyThreshold?: number;
    readonly debounceCompleteThreshold?: number;
    readonly maxTokens?: number;
    readonly timeoutMs?: number;
    readonly endpointUrl?: string | null;
    readonly apiKeyConfigured?: boolean;
    readonly apiKeyEnv?: string | null;
    readonly onnxModelPath?: string | null;
  };
  readonly embeddings?: {
    readonly baseUrl?: string | null;
    readonly model?: string | null;
    readonly activeModelId?: string;
    readonly localDims?: number;
    readonly apiKeyConfigured?: boolean;
    readonly apiKeyEnv?: string | null;
  };
  readonly l0Persona?: {
    readonly roleName?: string | null;
    readonly personaBrief?: string | null;
    readonly sampleUtterances?: readonly string[];
    readonly autoCompileViaLlm?: boolean;
  };
  readonly debounce?: {
    readonly enabled?: boolean;
    readonly minMs?: number;
    readonly maxMs?: number;
    readonly totalCeilingMs?: number;
    readonly maxMergedChars?: number;
  } | null;
  readonly fastGate?: {
    readonly privateClosingWindowSec?: number;
    readonly groupHighIntensityWindowSec?: number;
    readonly groupHighIntensityThreshold?: number;
    readonly groupHighIntensityCooldownSec?: number;
    readonly groupInterjectMinIntervalSec?: number;
    readonly groupInterjectMaxDaily?: number;
    readonly groupFeedbackWindowSec?: number;
    readonly groupFeedbackIgnoreTurns?: number;
  } | null;
  readonly sidecar?: {
    readonly enabled?: boolean;
    readonly budgetMs?: number;
    readonly status?: string;
  };
}

export interface ResearchDataset {
  readonly datasetId: string;
  readonly sourceLabel: string;
  readonly sourceKind: 'mock' | 'local-files' | 'http-api';
  readonly loadedFiles: readonly string[];
  readonly health: WebUiRouteTable['GET /api/companion/health'];
  readonly roles: readonly RoleSummaryWithLife[];
  readonly l0Meta: L0StatusMeta;
  readonly summary: SimulationSummary;
  readonly contextReport: ContextBudgetReport;
  readonly governanceSnapshots: readonly GovernanceSnapshotTheta[];
  readonly turnMetrics: readonly TurnMetricRecord[];
  readonly transcript: readonly TranscriptEntry[];
  readonly l0Spec: CompiledL0Spec;
  readonly evolutionCycles: readonly EvolutionCycleLogEntry[];
  readonly memories: readonly MemoryAtom[];
  readonly factAtoms: readonly MemoryFactAtom[];
  readonly profiles: readonly UserProfileRecord[];
  readonly recallTraces: readonly RecallTraceRecord[];
  readonly recallEdges: readonly RecallEdgeView[];
  readonly conflicts: readonly MemoryConflictIntent[];
  readonly snaGraph: SnaFieldGraph;
  readonly tickets: readonly EngineeringTicketRecord[];
  readonly telemetry: readonly TurnTelemetryRecord[];
  readonly telemetrySummary: TelemetrySummary;
  readonly experimentConfig: VolatileExperimentConfig;
  readonly modelRoutes: readonly LaneModelRoute[];
  readonly runtimeConfigSnapshot?: RuntimeConfigSnapshot;
  readonly cognitive?: LivingCognitiveDataset;
}
