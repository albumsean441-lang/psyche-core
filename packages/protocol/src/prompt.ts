/**
 * Prompt Stratification (L0-L3) & Volatile Experiment Config Contracts
 */

export type PromptLayer = 'L0' | 'L1' | 'L2' | 'L3';
export type L1TransportMode = 'user-state-shift' | 'system-in-history-if-supported';
export type CueCleanupMode = 'cold-boundary' | 'never-purge' | 'eager-per-turn' | 'every-turn-replace';
export type ScpMode = 'off' | 'scp_idiographic' | 'ergodic_pooled' | 'dyadic_field_blind' | 'scp_pooled_ablation';
export type TemporalMode = 'off' | 'chronos_aion_gated' | 'chronos_only' | 'aion_only' | 'ungated_linear_longing';
export type TransparencyLevel = 'opaque' | 'reactive_honest' | 'proactive_transparent';
export type EvolutionMode = 'off' | 'observe' | 'auto';
export type GuardrailMode = 'suspended_research' | 'compliant_guarded';
export type ReasoningEffort = 'low' | 'medium' | 'high' | 'max';
export type DecisionBackendKind =
  | 'dsh_llm'
  | 'openai_chat'
  | 'ollama'
  | 'http_classifier'
  | 'local_onnx'
  | 'rule_only';
export type DecisionHttpProtocol = 'auto' | 'laya' | 'jev' | 'rerank';
export type EmbeddingProtocol =
  | 'auto'
  | 'openai'
  | 'ollama'
  | 'gemini'
  | 'dashscope'
  | 'cohere'
  | 'local_hash';

export interface LlmChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface LlmTextRequest {
  readonly system?: string;
  readonly prompt: string;
  readonly messages?: readonly LlmChatMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly responseFormat?: 'json' | 'text';
  readonly reasoningEffort?: ReasoningEffort | null;
  readonly disableThinking?: boolean;
  readonly heavyTask?: boolean;
  readonly strictTokenCap?: boolean;
}

export interface LlmUsageStats {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly cacheReadTokens?: number;
  readonly reasoningTokens?: number;
}

export interface LlmTextResponse {
  readonly text: string;
  readonly model?: string;
  readonly provider?: string;
  readonly usage?: LlmUsageStats;
  readonly reasoningTokens?: number;
  readonly finishReason?: string | null;
  readonly retriedForEmptyContent?: boolean;
  readonly latencyMs?: number;
}

export type DshLlmRequest = LlmTextRequest;
export type DshLlmResponse = LlmTextResponse;

export interface DshLlmLike {
  complete(req: LlmTextRequest): Promise<LlmTextResponse>;
}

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

export interface L0PersonaFingerprint {
  readonly roleId: string;
  readonly l0Hash: string;
  readonly casualCharMin: number;
  readonly casualCharMax: number;
  readonly deepCharMax: number;
  readonly targetQuirkRate: number;
  readonly bannedPhrases: readonly string[];
  readonly hardTaboos: readonly string[];
  readonly antiGuiltRedline: string;
  readonly guardrailMode?: GuardrailMode;
}

export type EvolvedConstraintStatus = 'PROPOSED' | 'ACTIVE' | 'PRUNED' | 'REJECTED_L0_CONFLICT';

export interface EvolvedConstraintRecord {
  readonly constraintId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string | null;
  readonly fieldType: 'public_group' | 'private_dm' | 'session_isolated';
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

export interface StyleTelemetry {
  readonly windowSize: number;
  readonly casualWindowSize?: number;
  readonly exemptedHeavyCount?: number;
  readonly technicalTaskRate?: number;
  readonly quirkRate: number;
  readonly targetQuirkRate: number;
  readonly meanChars: number;
  readonly stdChars: number;
  readonly questionEndingRate: number;
  readonly openingNgramRepeatRate: number;
  readonly jargonLeakRate?: number;
  readonly phraseReuseRate?: number;
  readonly warmthRate?: number;
  readonly roboticToneRate?: number;
}

export interface StateShiftPayload {
  readonly epoch: number;
  readonly reason: string;
  readonly text: string;
}

export interface CuePayload {
  readonly turnNo: number;
  readonly emitted: boolean;
  readonly skipReason: string | null;
  readonly recallHandles: readonly string[];
  readonly recallLines: readonly string[];
  readonly steeringLines: readonly string[];
  readonly renderedText: string;
  readonly byteLength: number;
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
  readonly guardrailMode?: GuardrailMode;
  readonly strictPrivacyIsolation?: boolean;
  readonly reasoningEffort?: ReasoningEffort | null;
  readonly highThinkingMaxTokensFloor?: number;
  readonly decisionBackend?: DecisionBackendKind;
  readonly decisionHttpProtocol?: DecisionHttpProtocol;
  readonly decisionFallbackToDsh?: boolean;
  readonly decisionGroupThreshold?: number;
  readonly decisionDebounceThreshold?: number;
  readonly decisionMaxTokens?: number;
  readonly decisionEndpointUrl?: string;
  readonly channelMemoryEnabled?: boolean;
  readonly minUserSlots?: number;
  readonly minChannelSlots?: number;
  readonly mmrLambda?: number;
  readonly dynamicRouteWeighting?: boolean;
  readonly recallTraceEnabled?: boolean;
}
