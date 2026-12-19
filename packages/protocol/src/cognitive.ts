/**
 * Living Cognitive Engine (v0.3.0) Contracts:
 *   1. 7-State Frontier RSI State Machine (+ QUARANTINE circuit breaker)
 *      OBSERVE -> CAUSAL_DIAGNOSE -> SYNTHESIZE (TextGrad + MAP-Elites)
 *      -> SHADOW_REPLAY -> CANARY (Contextual Thompson Sampling)
 *      -> EVAL_DECIDE (Multi-Objective Wald SPRT + Atomic Rollback/Blacklist)
 *      -> META_EVOLVE (2nd-order Meta-Evolution)
 *   2. 3-Tier LivingMemory x RSI Cognitive Distillation Pipeline
 *      - Tier 1: Idiographic User Model (prediction-error driven)
 *      - Tier 2: Concept Crystals & ReasoningBank (`refines` / `superseded_by` bi-temporal edges)
 *      - Tier 3: Sandboxed Executable Skills (isolated AST + subprocess unit-test gated)
 *   3. Mathematical Anti-Collapse Invariants
 *      - Immutable L0 Prefix & KV Cache hit-rate hard floor
 *      - Anti-Concept-Pollution (`hypothesis` -> `verified`)
 *      - Objective multi-signal reward grounding (anti-Goodhart)
 */

import type { FieldType, VisibilityPolicy } from './identity.ts';

// =========================================================================
// 1. 7-State Frontier RSI State Machine Contracts
// =========================================================================

export type RsiState =
  | 'OBSERVE'
  | 'CAUSAL_DIAGNOSE'
  | 'SYNTHESIZE'
  | 'SHADOW_REPLAY'
  | 'CANARY'
  | 'EVAL_DECIDE'
  | 'META_EVOLVE'
  | 'QUARANTINE';

export type CausalCauseClass =
  | 'STABLE_NO_DRIFT'
  | 'P6_EXTERNAL_DISTURBANCE'
  | 'LIVING_MEMORY_PARAM_DRIFT'
  | 'POLICY_STRATEGY_MISMATCH';

export type RsiPatchKind = 'L1_POLICY' | 'L3_POLICY' | 'MEMORY_PARAMS';

export type RsiCandidateStatus =
  | 'SYNTHESIZED'
  | 'SHADOW_PASSED'
  | 'SHADOW_REJECTED'
  | 'CANARY_ACTIVE'
  | 'COMMITTED'
  | 'ROLLED_BACK'
  | 'DISCARDED';

export type SprtVerdict = 'CONTINUE_CANARY' | 'COMMIT_ELITE' | 'ROLLBACK_AND_BLACKLIST';

export type MapElitesStatus = 'ELITE' | 'ARCHIVED_FADED' | 'ROLLED_BACK';

export interface ObjectiveSignalSnapshot {
  readonly scpVarResidual: number;
  readonly userContinuationDepth: number;
  readonly userReplyEntropy: number;
  readonly p6SilenceRate: number;
  readonly livingMemoryRecallPrecision: number;
  readonly kvCacheHitRate: number;
  readonly l0PrefixStable: boolean;
  readonly styleLiveliness: number;
  readonly technicalHygieneRate: number;
  readonly t2Triggered: boolean;
  readonly fieldType: FieldType;
  readonly scenarioKey: string;
  readonly windowTurnCount: number;
  readonly capturedAt?: string;
}

export interface LivingMemoryTuningParams {
  readonly mmrLambda: number;
  readonly docWeightBias: number;
  readonly fadeMemAgeThreshold: number;
  readonly idleFoldMinutes: number;
  readonly clusterSimilarityThreshold: number;
}

export interface CausalDiagnosisResult {
  readonly causeClass: CausalCauseClass;
  readonly confidence: number;
  readonly counterfactualScore: number;
  readonly primaryMetric: string;
  readonly driftMagnitude: number;
  readonly evidence: readonly string[];
  readonly textualGradient: string;
  readonly freezeRecommended: boolean;
}

/** Supplied only by a trusted paired evaluator. Each case uses the same
 * held-out input, current policy and exact candidate. Unpaired historical
 * telemetry and diagnosis priors must never be used to manufacture a pair. */
export interface ShadowReplayPair {
  readonly caseId: string;
  readonly patch: Pick<RsiCandidatePatch, 'candidateId' | 'cycleId' | 'roleId' | 'audienceId' |
    'patchKind' | 'targetLayer' | 'patchContent' | 'memoryParamsDelta'>;
  readonly baseline: ObjectiveSignalSnapshot;
  readonly counterfactual: ObjectiveSignalSnapshot;
}

export interface ShadowReplayReport {
  // Legacy rows lack these fields and are ineligible for new canary decisions.
  readonly evidence?: 'blocked' | 'unverified' | 'paired';
  readonly pairedCount?: number;
  readonly passed: boolean;
  readonly shadowScore: number;
  readonly predictedRewardDelta: number;
  readonly cacheIntegrityOk: boolean;
  readonly l0ImmutableOk: boolean;
  readonly technicalHygieneOk: boolean;
  readonly replayedTrajectories: number;
  readonly rejectReason: string | null;
  readonly metricDeltas: Readonly<Record<string, number>>;
}

export interface RsiCandidatePatch {
  readonly candidateId: string;
  readonly cycleId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly nicheKey: string;
  readonly operatorId: string;
  readonly patchKind: RsiPatchKind;
  readonly targetLayer: 'L1' | 'L3' | 'MEMORY';
  readonly textualGradient: string;
  readonly patchContent: string;
  readonly memoryParamsDelta: Partial<LivingMemoryTuningParams> | null;
  readonly directionHash: string;
  readonly shadowPassed: boolean | null;
  readonly shadowScore: number | null;
  readonly shadowReport: ShadowReplayReport | null;
  readonly thompsonAlpha: number;
  readonly thompsonBeta: number;
  readonly canarySamples: number;
  readonly sprtLlr: number;
  readonly sprtVerdict: SprtVerdict | null;
  readonly status: RsiCandidateStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MapElitesCellRecord {
  readonly policyId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly fieldType: FieldType;
  readonly scenarioKey: string;
  readonly nicheKey: string;
  readonly targetLayer: 'L1' | 'L3' | 'MEMORY';
  readonly patchKind: RsiPatchKind;
  readonly patchContent: string;
  readonly memoryParams: LivingMemoryTuningParams | null;
  readonly fitnessVector: Readonly<Record<string, number>>;
  readonly qdScore: number;
  readonly signedBaselineHash: string;
  readonly recallHandle: string;
  readonly halfLifeDays: number;
  readonly activeAccessCount: number;
  readonly lastActivatedAt: string;
  readonly status: MapElitesStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RsiStateMachineRecord {
  readonly roleId: string;
  readonly audienceId: string;
  readonly state: RsiState;
  readonly activeCycleId: string | null;
  readonly signedBaselineHash: string;
  readonly consecutiveRollbacks: number;
  readonly quarantineThreshold: number;
  readonly completedEvalCycles: number;
  readonly metaEvolveCadence: number;
  readonly quarantineReason: string | null;
  readonly quarantinedAt: string | null;
  readonly baselineSignals: ObjectiveSignalSnapshot | null;
  readonly activeMemoryParams: LivingMemoryTuningParams;
  readonly lastDiagnosis: CausalDiagnosisResult | null;
  readonly updatedAt: string;
}

export interface RsiTransitionRecord {
  readonly transitionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly cycleId: string | null;
  readonly fromState: RsiState;
  readonly toState: RsiState;
  readonly triggerReason: string;
  readonly causeClass: CausalCauseClass | null;
  readonly signals: ObjectiveSignalSnapshot | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

export interface RsiBlacklistRecord {
  readonly blacklistId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly nicheKey: string;
  readonly directionHash: string;
  readonly operatorId: string;
  readonly patternSummary: string;
  readonly rollbackReason: string;
  readonly expiresAt: string | null;
  readonly createdAt: string;
}

export type MetaOperatorKind = 'mutation_operator' | 'diagnosis_template' | 'memory_strategy';

export interface RsiMetaOperatorRecord {
  readonly operatorId: string;
  readonly kind: MetaOperatorKind;
  readonly weight: number;
  readonly wins: number;
  readonly losses: number;
  readonly rollbacks: number;
  readonly meanDelta: number;
  readonly status: 'active' | 'retired';
  readonly config: Readonly<Record<string, unknown>>;
  readonly updatedAt: string;
}

export interface CanaryBanditSelection {
  readonly selectedArmId: 'baseline' | string;
  readonly isBaseline: boolean;
  readonly candidate: RsiCandidatePatch | null;
  readonly sampledScores: Readonly<Record<string, number>>;
  readonly nicheKey: string;
}

export interface SprtEvaluationOutput {
  readonly verdict: SprtVerdict;
  readonly llr: number;
  readonly upperBoundA: number;
  readonly lowerBoundB: number;
  readonly paretoVetoTriggered: boolean;
  readonly vetoReasons: readonly string[];
  readonly meanObjectiveDelta: number;
  readonly enterQuarantine: boolean;
}

// =========================================================================
// 2. 3-Tier LivingMemory x RSI Cognitive Distillation Contracts
// =========================================================================

export type CognitiveVerificationStatus = 'hypothesis' | 'verified' | 'superseded' | 'aged' | 'rejected' | 'disabled';

export interface IdiographicUserModelDoc {
  readonly conceptVocabulary: readonly string[];
  readonly reasoningHabits: readonly string[];
  readonly implicitPriors: readonly string[];
  readonly aestheticRedlines: readonly string[];
  readonly frictionTriggers: readonly string[];
}

export interface IdiographicUserModelRecord {
  readonly modelId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string;
  readonly version: number;
  readonly model: IdiographicUserModelDoc;
  readonly predictionErrorEma: number;
  readonly status: 'hypothesis' | 'verified';
  readonly evidenceHandles: readonly string[];
  readonly recallHandle: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type ConceptCrystalKind = 'concept_crystal' | 'reasoning_schema';

export interface ConceptCrystalRecord {
  readonly crystalId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly ownerPersonId: string | null;
  readonly kind: ConceptCrystalKind;
  readonly name: string;
  readonly definition: string;
  readonly boundaries: string;
  readonly counterexamples: readonly string[];
  readonly derivationSteps: readonly string[];
  readonly status: 'hypothesis' | 'verified' | 'superseded' | 'aged';
  readonly confidence: number;
  readonly evidenceHandles: readonly string[];
  readonly parentCrystalId: string | null;
  readonly supersededBy: string | null;
  readonly recallHandle: string;
  readonly halfLifeDays: number;
  readonly activeAccessCount: number;
  readonly lastActivatedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type ExecutableSkillKind = 'micro_tool' | 'sidecar_hotpatch';

export interface SandboxVerificationReport {
  readonly passed: boolean;
  readonly astClean: boolean;
  readonly securityViolations: readonly string[];
  readonly testsRun: number;
  readonly testsFailed: number;
  readonly durationMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly verifiedAt: string;
}

export interface ExecutableSkillRecord {
  readonly skillId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly name: string;
  readonly description: string;
  readonly toolName: string;
  readonly skillKind: ExecutableSkillKind;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly outputSchema: Readonly<Record<string, unknown>>;
  readonly pythonCode: string;
  readonly unitTestCode: string;
  readonly codeSha256: string;
  readonly status: 'hypothesis' | 'verified' | 'rejected' | 'disabled';
  readonly sandboxReport: SandboxVerificationReport | null;
  readonly recallHandle: string;
  readonly halfLifeDays: number;
  readonly activeAccessCount: number;
  readonly lastActivatedAt: string;
  readonly verifiedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// =========================================================================
// 3. Python Sidecar Read-Only RPC Payloads & Write-Intent Responses
// =========================================================================

export interface RsiStepPayload {
  readonly roleId: string;
  readonly audienceId: string;
  readonly stateMachine: RsiStateMachineRecord;
  readonly currentSignals: ObjectiveSignalSnapshot;
  readonly recentFailureTrajectories: readonly Readonly<Record<string, unknown>>[];
  readonly pairedReplays?: readonly ShadowReplayPair[];
  readonly activeElite: MapElitesCellRecord | null;
  readonly activeCandidates: readonly RsiCandidatePatch[];
  readonly canaryObservations: readonly {
    readonly candidateId: string;
    readonly reward: number;
    readonly signals: ObjectiveSignalSnapshot;
  }[];
  readonly blacklist: readonly RsiBlacklistRecord[];
  readonly metaOperators: readonly RsiMetaOperatorRecord[];
  readonly l0Fingerprint: Readonly<Record<string, unknown>>;
  readonly guardrailMode: 'suspended_research' | 'compliant_guarded';
  readonly maxCueChars: number;
  readonly goldenSlicesPath?: string | null;
  readonly nowIso: string;
}

export interface RsiStepResponse {
  readonly nextState: RsiState;
  readonly transitionReason: string;
  readonly diagnosis: CausalDiagnosisResult | null;
  readonly synthesizedCandidates: readonly RsiCandidatePatch[];
  readonly shadowResults: readonly {
    readonly candidateId: string;
    readonly report: ShadowReplayReport;
  }[];
  readonly canarySelection: CanaryBanditSelection | null;
  readonly sprtResult: SprtEvaluationOutput | null;
  readonly commitEliteIntent: MapElitesCellRecord | null;
  readonly rollbackTargetHash: string | null;
  readonly newBlacklistIntent: RsiBlacklistRecord | null;
  readonly nextMemoryParams: LivingMemoryTuningParams | null;
  readonly updatedMetaOperators: readonly RsiMetaOperatorRecord[];
  readonly quarantineReason: string | null;
  readonly auditNotes: readonly string[];
}

export interface DistillExtractPayload {
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly personId: string | null;
  readonly turns: readonly {
    readonly role: 'user' | 'assistant';
    readonly text: string;
    readonly ts?: string;
    readonly speakerId?: string;
    readonly user_id?: string;
  }[];
  readonly scpPredictionError: number;
  readonly existingUserModel: IdiographicUserModelRecord | null;
  readonly existingCrystals: readonly ConceptCrystalRecord[];
  readonly existingSkills: readonly ExecutableSkillRecord[];
  readonly sourceHandles: readonly string[];
  readonly nowIso: string;
}

export interface DistillExtractResponse {
  readonly userModelIntent: {
    readonly model: IdiographicUserModelDoc;
    readonly predictionErrorEma: number;
    readonly evidenceHandles: readonly string[];
    readonly changed: boolean;
  } | null;
  readonly crystalIntents: readonly {
    readonly kind: ConceptCrystalKind;
    readonly name: string;
    readonly definition: string;
    readonly boundaries: string;
    readonly counterexamples: readonly string[];
    readonly derivationSteps: readonly string[];
    readonly confidence: number;
    readonly evidenceHandles: readonly string[];
    readonly relationEdge?: {
      readonly targetCrystalId: string;
      readonly edgeType: 'refines' | 'superseded_by';
    } | null;
  }[];
  readonly skillIntents: readonly {
    readonly name: string;
    readonly description: string;
    readonly toolName: string;
    readonly skillKind: ExecutableSkillKind;
    readonly inputSchema: Readonly<Record<string, unknown>>;
    readonly outputSchema: Readonly<Record<string, unknown>>;
    readonly pythonCode: string;
    readonly unitTestCode: string;
  }[];
  readonly auditNotes: readonly string[];
}

export interface SkillSandboxVerifyPayload {
  readonly pythonCode: string;
  readonly unitTestCode: string;
  readonly timeoutMs?: number;
}

export interface SkillSandboxExecutePayload {
  readonly pythonCode: string;
  readonly entryFunction?: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly timeoutMs?: number;
}

export interface SkillSandboxExecuteResponse {
  readonly ok: boolean;
  readonly result: unknown;
  readonly durationMs: number;
  readonly error?: string | null;
  readonly securityViolations?: readonly string[];
}
