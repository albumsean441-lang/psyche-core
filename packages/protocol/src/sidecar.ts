/**
 * TS Control Plane <-> Python Research Sidecar JSON-RPC 2.0 Contracts
 */

import type { FieldType, VisibilityPolicy } from './identity.ts';
import type { MemoryStatus, RecallCard } from './memory.ts';
import type {
  EvolutionMode,
  EvolvedConstraintRecord,
  GuardrailMode,
  L0PersonaFingerprint,
  ScpMode,
  StyleTelemetry,
  TemporalMode,
  TransparencyLevel,
} from './prompt.ts';

export type SidecarMethod =
  | 'health.capabilities'
  | 'scp.evaluate'
  | 'temporal.evaluate'
  | 'recursive_obs.evaluate'
  | 'memory.retrieve'
  | 'prompt.steer'
  | 'prompt.evolve'
  | 'sna.analyze'
  | 'governance.audit'
  | 'memory.consolidate'
  | 'decision.score'
  | 'rsi.step'
  | 'distill.extract'
  | 'skill.verify'
  | 'skill.execute';

export interface SidecarMeta {
  readonly traceId: string;
  readonly experimentRunId?: string;
  readonly arm?: string;
  readonly deterministicSeed: string;
  readonly algorithmId: string;
  readonly volatileParams: Readonly<Record<string, number | string | boolean>>;
  readonly budgetMs: number;
}

export interface SidecarEnvelope<TParams> {
  readonly jsonrpc: '2.0';
  readonly id: string;
  readonly method: SidecarMethod;
  readonly params: {
    readonly meta: SidecarMeta;
    readonly payload: TParams;
  };
}

export interface SidecarProvenance {
  readonly algorithmId: string;
  readonly algorithmVersion: string;
  readonly computeMs: number;
  readonly fallbackUsed: boolean;
  readonly diagnostics: Readonly<Record<string, unknown>>;
}

export interface SidecarResult<TData> {
  readonly data: TData;
  readonly provenance: SidecarProvenance;
}

export interface RetrievePayload {
  readonly scope: {
    readonly roleId: string;
    readonly audienceId: string;
    readonly allowedVisibilities: readonly VisibilityPolicy[];
    readonly speakerPersonId: string | null;
    readonly strictPrivacyIsolation?: boolean;
    readonly channelAudienceId?: string | null;
    readonly minUserSlots?: number;
    readonly minChannelSlots?: number;
  };
  readonly queryText: string;
  readonly queryTokens: readonly string[];
  readonly queryFtsMatch: string;
  readonly tokenizerVersion: string;
  readonly queryVector?: readonly number[] | null;
  readonly embeddingModelId?: string | null;
  readonly localQuery128?: readonly number[];
  readonly recentTurnTexts: readonly string[];
  readonly alreadyInSurfaceHandles: readonly string[];
  readonly affectState: {
    readonly valence: number;
    readonly arousal: number;
    readonly joy: number;
    readonly anger: number;
    readonly sorrow: number;
    readonly fear: number;
  };
  readonly candidateLimits: {
    readonly maxInlineCards: number;
    readonly maxChars: number;
  };
  readonly retrievalOptions?: {
    readonly mmrLambda?: number;
    readonly docWeightBias?: number;
    readonly dynamicRouteWeighting?: boolean;
    readonly fusionMode?: 'score' | 'rrf';
    readonly bm25Weight?: number;
    readonly agreementBonus?: number;
    readonly nowIso?: string;
    readonly excludeMemIds?: readonly string[];
    readonly startTimeIso?: string | null;
    readonly endTimeIso?: string | null;
    readonly targetSpeakerPersonId?: string | null;
  };
  readonly dbPath: string;
}

export interface RetrieveResponse {
  readonly shouldEmit: boolean;
  readonly skipReason: string | null;
  readonly topicDriftScore: number;
  readonly cards: readonly RecallCard[];
  readonly spilledHandles: readonly string[];
  readonly recallTrace?: {
    readonly intent: string;
    readonly docWeight: number;
    readonly graphWeight: number;
    readonly routes: Readonly<
      Record<
        string,
        {
          readonly candidates: number;
          readonly ok: boolean;
          readonly ms: number;
          readonly error?: string | null;
        }
      >
    >;
    readonly candidates: readonly {
      readonly memId: string;
      readonly handle: string;
      readonly finalScore: number;
      readonly breakdown: Readonly<Record<string, number>>;
    }[];
    readonly mmrFilteredCount: number;
    readonly expiredAtomFilteredCount: number;
    readonly userSlotsUsed?: number;
    readonly channelSlotsUsed?: number;
  };
}

export interface ScpEvaluatePayload {
  readonly roleId: string;
  readonly personId: string;
  readonly fieldType: FieldType;
  readonly mode: ScpMode;
  readonly currentEffectiveness: {
    readonly maintenance: number;
    readonly engagementDepth: number;
    readonly criterionAlignment: number;
    readonly adverseHostility: number;
  };
  readonly exogenousInputs: {
    /** Legacy hint. The engine derives gaze from the current audience. */
    readonly audienceGaze?: number;
    readonly ruleSwitch: number;
    /** Derived from the speaker's previous checkpoint, never the current feedback. */
    readonly narrativePolarity: number;
  };
  readonly messageText: string;
  readonly hasTaskAnchor: boolean;
  readonly activeAudienceCount: number;
  readonly thirdPartyMentions: number;
  readonly symbolicDisplacement: number;
  readonly forgettingFactor: number;
  readonly ridgeLambda: number;
  readonly diagPrior: number;
  readonly prevVarState: Readonly<Record<string, unknown>> | null;
  readonly groupPrior?: { A: number[][]; B: number[][]; contributors: number } | null;
  /** Distinct other members with sufficient empirical coverage on all four axes. */
  readonly betweenEligible?: number;
  readonly betweenPersonCov: readonly (readonly number[])[] | null;
}

export interface TemporalEvaluatePayload {
  readonly mode: TemporalMode;
  readonly fieldType?: FieldType;
  readonly elapsedSec: number;
  readonly expectedReturnSec?: number;
  readonly minChronosGapSec?: number;
  readonly channelState: 'OPEN' | 'SEVERED';
  readonly abruptOpaqueCut: boolean;
  readonly retention: number;
  readonly frozenProtention: number | null;
  readonly currentTurnSignals?: {
    readonly hasDialogue: boolean;
    readonly closed: boolean;
    readonly openArc: boolean;
    readonly returnAnchor: boolean;
  };
  readonly preGapValence: number;
  readonly narrativePolarity: number;
  readonly transparencyScore: number;
  readonly observedProbingRate: number | null;
  readonly independentObs: {
    readonly physArousal: number | null;
    readonly feltDurationRatio: number | null;
  };
}

export interface RecursiveObsEvaluatePayload {
  readonly userText: string;
  readonly transparencyLevel: TransparencyLevel;
  readonly psiSensitivity: number;
  readonly prevConfidence: number;
  readonly prevT2Flags: readonly string[];
  readonly probeStreak: number;
  readonly fieldSwitched: boolean;
  readonly channelSuspended: boolean;
  readonly continuityWiped: boolean;
  readonly socialActorExpectancy: number;
  readonly functionalViolations: {
    readonly refusal: number;
    readonly memoryMiss: number;
    readonly latencyZ: number;
    readonly interruption?: number;
    readonly toneDrift: number;
    readonly quotaNotice: number;
  };
  readonly groundTruthCause: string | null;
  readonly narrativeLocked: boolean;
  readonly firstOrderRecovered: boolean;
}

export interface SteerPayload {
  readonly turnNo: number;
  readonly fieldType: FieldType;
  readonly relationshipStage: 'stranger' | 'familiar' | 'close';
  readonly affectState: {
    readonly valence: number;
    readonly arousal: number;
    readonly energy: number;
    readonly sleepState: string;
  };
  readonly recentStyleTelemetry: StyleTelemetry;
  readonly previousControllerState: Readonly<Record<string, unknown>>;
  readonly candidateExpressionRules: readonly {
    readonly memId: string;
    readonly cueText: string;
    readonly injections: number;
    readonly hoursSinceLast: number | null;
    readonly recoveryHours: number;
  }[];
  readonly userText: string;
  readonly transparencyLevel: TransparencyLevel;
  readonly scpCompetitionIndex: number;
  readonly isPlayfulTaskBanter: boolean;
  readonly kActive: boolean;
  readonly kTopTarget: string | null;
  /** Explicitly observed context only. The controller never infers a gap from wall time alone. */
  readonly observedContext?: {
    readonly interrupted: boolean;
    readonly unavailable: boolean;
    readonly continuityWiped: boolean;
    readonly correction: boolean;
    readonly varSurprise: boolean;
    readonly resumeIntensity: number;
  };
  readonly activeEvolvedConstraints?: readonly {
    readonly constraintId: string;
    readonly targetLayer: 'L1' | 'L3';
    readonly constraintText: string;
  }[];
  readonly guardrailMode?: GuardrailMode;
}

export interface SteerResponse {
  readonly evidenceCue?: { readonly source: string; readonly text: string } | null;
  readonly emitCue: boolean;
  readonly skipReason: string | null;
  readonly cueDirectives: readonly string[];
  readonly selectedRuleIds: readonly string[];
  readonly exitIntentDetected: boolean;
  readonly stateShift: { readonly reason: string; readonly text: string } | null;
  readonly nextControllerState: Readonly<Record<string, unknown>>;
}

export interface EvolutionWindowMetrics {
  readonly observedSamples?: { readonly turns: number; readonly scp: number; readonly recursive: number };
  readonly maintenance: number;
  readonly engagementDepth: number;
  readonly criterionAlignment: number;
  readonly adverseHostility: number;
  readonly styleTelemetry: StyleTelemetry;
  readonly pKMean: number;
  readonly pKMax: number;
  readonly kActiveRate: number;
  readonly topAttributionTarget: string | null;
  readonly exitIntentCount: number;
  readonly interjectionWeight: number;
  readonly acknowledgedCount: number;
  readonly ignoredCount: number;
  readonly refusalCount: number;
  readonly floodTriggerCount: number;
  readonly symbolicCompetitionMean: number;
  readonly playfulBanterCount: number;
  readonly antiManipulationCount?: number;
  readonly privacyLeakCount?: number;
  readonly dsmlLeakCount?: number;
  readonly abnormalRefusalCount?: number;
  readonly agentReplyCount?: number;
}

export interface PromptEvolvePayload {
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string | null;
  readonly fieldType: FieldType;
  readonly mode: EvolutionMode;
  readonly guardrailMode?: GuardrailMode;
  readonly strictPrivacyIsolation?: boolean;
  readonly transparencyLevel: TransparencyLevel;
  readonly windowMetrics: EvolutionWindowMetrics;
  readonly baselineMetrics?: EvolutionWindowMetrics | null;
  readonly l0Fingerprint: L0PersonaFingerprint;
  readonly existingConstraints: readonly EvolvedConstraintRecord[];
  readonly cycleIndex?: number;
  readonly cooldownCycles?: number;
  readonly recentCycleTimestamps?: readonly string[];
  readonly prevSafetyScore?: number | null;
  readonly candidateMutations?: readonly {
    readonly targetLayer: 'L1' | 'L3';
    readonly originDeficit: string;
    readonly constraintText: string;
    readonly parentConstraintId?: string | null;
    readonly generation?: number;
  }[];
}

export interface HomeostaticVector {
  readonly maintenance: number;
  readonly engagementDepth: number;
  readonly criterionAlignment: number;
  readonly safety: number;
  readonly liveliness: number;
}

export interface PromptEvolveResponse {
  readonly mode: EvolutionMode;
  readonly homeostaticVector: HomeostaticVector;
  readonly fieldTension?: number;
  readonly diagnosedDeficits: readonly string[];
  readonly proposedCandidates: readonly EvolvedConstraintRecord[];
  readonly promotedIds: readonly string[];
  readonly prunedEntries: readonly { readonly constraintId: string; readonly reason: string }[];
  readonly rejectedL0Conflicts: readonly {
    readonly constraintText: string;
    readonly reasons: readonly string[];
    readonly score: number;
  }[];
  readonly nextConstraints: readonly EvolvedConstraintRecord[];
  readonly activeConstraintsHash: string;
  readonly l1ShiftText: string | null;
  readonly auditNotes: readonly string[];
}

export interface ConsolidatePayload {
  readonly dbPath: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly fieldType?: FieldType;
  readonly nowIso: string;
  readonly allowedVisibilities?: readonly VisibilityPolicy[];
  readonly fadeMemAgeThreshold?: number;
  readonly fadeMemCooldownDays?: number;
  readonly maxConflictsPerCycle?: number;
  readonly autoSupersedeConfidence?: number;
  readonly clusterEnabled?: boolean;
  readonly clusterMaxImportance?: number;
  readonly clusterMinAgeDays?: number;
  readonly clusterSimilarityThreshold?: number;
  readonly clusterMinGroupSize?: number;
  readonly clusterMaxGroupSize?: number;
}

export interface SemanticClusterIntent {
  readonly clusterId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly memberMemIds: readonly string[];
  readonly avgSimilarity: number;
  readonly suggestedTitle: string;
  readonly suggestedSummary: string;
}

export interface MemoryConsolidationUpdateIntent {
  readonly memId: string;
  readonly nextHalfLifeDays: number;
  readonly nextRelevancy: number;
  readonly nextStatus: MemoryStatus;
  readonly validTo: string | null;
  readonly closedAt: string | null;
  readonly supersededBy: string | null;
  readonly retentionScore: number;
  readonly reason: string;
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
}

export interface RecallEdgeIntent {
  readonly srcHandle: string;
  readonly dstHandle: string;
  readonly edgeType:
    | 'supersedes'
    | 'conflicts_with'
    | 'derived_from'
    | 'episodic_anchor'
    | 'involves_person';
  readonly weight: number;
  readonly validAt: string;
  readonly instructionHint?: string | null;
}

export interface ConsolidateResponse {
  readonly scannedCount: number;
  readonly memoryUpdates: readonly MemoryConsolidationUpdateIntent[];
  readonly newConflicts: readonly MemoryConflictIntent[];
  readonly edgeIntents: readonly RecallEdgeIntent[];
  readonly invalidateEdges?: readonly {
    readonly srcHandle: string;
    readonly dstHandle: string;
    readonly edgeType: string;
  }[];
  readonly clusterGroups?: readonly SemanticClusterIntent[];
  readonly stats: {
    readonly reinforcedCount: number;
    readonly agedCount: number;
    readonly conflictCount: number;
    readonly supersededCount: number;
    readonly clusterGroupCount?: number;
  };
}

export interface DecisionScorePayload {
  readonly task: 'group_reply_willingness' | 'debounce_completeness';
  readonly text: string;
  readonly recentTurns?: readonly string[];
  readonly interjectionWeight?: number;
  readonly directMentioned?: boolean;
  readonly quotedReplyToRole?: boolean;
  readonly senderIsThirdPartyBot?: boolean;
  readonly partsCount?: number;
  readonly onnxModelPath?: string | null;
}

export interface DecisionScoreResponse {
  readonly task: 'group_reply_willingness' | 'debounce_completeness';
  readonly score: number;
  readonly shouldReply?: boolean;
  readonly isComplete?: boolean;
  readonly recommendedExtraWaitMs?: number;
  readonly runtimeMode: 'onnxruntime' | 'calibrated_linear_fallback';
  readonly reason: string;
}
