export {
  Config,
  buildCompanionConfigSchema,
  defaultCompanionLabConfig,
  resolveCompanionLabConfig,
  volatileField,
  type ApiServerConfig,
  type AutoBindScopeConfig,
  type CompanionLabConfig,
  type SchemasteryLike,
} from './config.ts';
export {
  estimateTokens,
  formatContextBudgetReport,
  inspectSessionEvents,
  inspectSessionJsonlFile,
  type BucketSummary,
  type CompactionRecordView,
  type ContextBucketKey,
  type ContextBudgetReport,
  type InspectContextOptions,
} from './context-inspector.ts';
export {
  createDshLlmBridge,
  resolveReasoningTokenBudget,
  type DshLlmBridgeOptions,
  type DshLlmRoute,
  type DshNativeLlmServiceLike,
  type DshStreamChunkLike,
  type ResolvedTokenBudget,
} from './dsh-llm-bridge.ts';
export { IdentityBindingResolver, type EnvelopeSpeakerHint } from './identity-resolver.ts';
export {
  DEFAULT_DEBOUNCE_POLICY,
  InputDebouncer,
  computeQuietWindowMs,
  computeSemanticQuietWindowMs,
  type DebouncePolicy,
  type DebouncePushInput,
  type DebouncedBatch,
  type SemanticCompletenessResult,
  type TimerScheduler,
} from './debounce.ts';
export {
  DEFAULT_DECISION_GATE_CONFIG,
  DecisionGate,
  scoreDebounceCompletenessRuleOnly,
  scoreGroupWillingnessRuleOnly,
  type DebounceCompletenessDecision,
  type DecisionGateConfig,
  type GroupWillingnessDecision,
} from './decision-gate.ts';
export {
  EngineeringTicketManager,
  canTransitionTicket,
  type CompanionWorkerExecutor,
  type DispatchTicketInput,
  type WorkerExecutionResult,
} from './ticket-worker.ts';
export {
  DEFAULT_FAST_GATE_CONFIG,
  INTERJECTION_ACK_STEP,
  INTERJECTION_IGNORE_STEP,
  INTERJECTION_REFUSAL_STEP,
  INTERJECTION_WEIGHT_MAX,
  INTERJECTION_WEIGHT_MIN,
  INTERJECTION_WEIGHT_START,
  MinimalFastGate,
  evaluateHighIntensityCloseout,
  isClosingText,
  type FastGateConfig,
  type FastGateDecision,
  type HighIntensityCloseoutState,
} from './fast-gate.ts';
export {
  DEFAULT_EFFECTIVE_SETTINGS,
  MultiRoleConfigManager,
  changedDotPaths,
  type CompanionLayerPatch,
  type CompanionTaskKind,
  type EffectiveCompanionSettings,
  type ProvenanceSource,
  type ResolvedConfigResult,
  type TaskModelRouteConfig,
} from './multi-role-config.ts';
export {
  CrossWindowBridge,
  DurableEffectRunner,
  FAILURES_BEFORE_ERROR,
  LaterError,
  SuperAgentOutbox,
  type ContinuityHintResult,
  type EffectHandlerOptions,
  type OutboxDeliveryResult,
  type OutboxTransport,
} from './superagent-bus.ts';
export {
  RoleLifeEngine,
  applyAsymmetricAffectUpdate,
  clampAsymmetricAxis,
  decayAffectAxes,
  projectAffectToVA,
  type AffectAxes,
  type AffectProposal,
  type GateDecision,
} from './role-life.ts';
export {
  ProactiveEngine,
  computeBigramJaccard,
  type ProactiveCandidate,
  type ProactiveJudgeResult,
  type ProactiveProducerKind,
  type ProactiveTickResult,
} from './proactive.ts';
export {
  ExpressionAdoptionService,
  GroupSocialHabitService,
  HarassmentGuard,
  RelationshipGovernanceService,
  evaluateGroupSkipRequest,
  type GroupSkipToolResult,
  type HarassmentEvalResult,
} from './social-governance.ts';
export {
  CompanionLabRuntime,
  apply,
  getCompanionRuntime,
  inject,
  mountCompanionLab,
  name,
  type DshAgentLike,
  type DshContextLike,
} from './plugin.ts';
