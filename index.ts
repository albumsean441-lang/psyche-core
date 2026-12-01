/**
 * DeepSeek Harness Host Bundle Entry Point (`dsh-companion-lab`).
 *
 * Exposes standard Cordis 4 plugin surface (`name`, `inject`, `Config`, `apply`)
 * aligned with `bowenliang123/dsh-context` and `@deepseek-ai/dsh-base`.
 */

import {
  mountCompanionLab,
  type CompanionLabConfig,
  type DshContextLike,
} from './packages/core/src/index.ts';

export {
  AgenticRecallBudget,
  ProfileManager,
  executeForgetLongTermMemory,
  executeMemorizeLongTermMemory,
  executeReadMemoryEvidence,
  executeRecallLongTermMemory,
  executeUpdateUserProfile,
} from './packages/memory/src/index.ts';

export {
  CompanionApiServer,
  resolveDefaultWebuiDistDir,
  type ApiServerAddressInfo,
  type CompanionApiServerOptions,
} from './packages/api-server/src/index.ts';

export {
  Config,
  CompanionLabRuntime,
  CrossWindowBridge,
  DEFAULT_DECISION_GATE_CONFIG,
  DecisionGate,
  DurableEffectRunner,
  EngineeringTicketManager,
  ExpressionAdoptionService,
  GroupSocialHabitService,
  HarassmentGuard,
  LaterError,
  MultiRoleConfigManager,
  ProactiveEngine,
  RelationshipGovernanceService,
  RoleLifeEngine,
  SuperAgentOutbox,
  buildCompanionConfigSchema,
  canTransitionTicket,
  computeSemanticQuietWindowMs,
  defaultCompanionLabConfig,
  evaluateGroupSkipRequest,
  formatContextBudgetReport,
  getCompanionRuntime,
  inject,
  inspectSessionEvents,
  inspectSessionJsonlFile,
  mountCompanionLab,
  name,
  resolveCompanionLabConfig,
  resolveReasoningTokenBudget,
  scoreDebounceCompletenessRuleOnly,
  scoreGroupWillingnessRuleOnly,
  volatileField,
  type ApiServerConfig,
  type CompanionLabConfig,
  type CompanionLayerPatch,
  type CompanionTaskKind,
  type CompanionWorkerExecutor,
  type ContextBudgetReport,
  type DebounceCompletenessDecision,
  type DecisionGateConfig,
  type DispatchTicketInput,
  type DshAgentLike,
  type DshContextLike,
  type EffectiveCompanionSettings,
  type GroupWillingnessDecision,
  type ResolvedTokenBudget,
  type WorkerExecutionResult,
} from './packages/core/src/index.ts';

/** Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`). */
export function apply(
  ctx: DshContextLike,
  rawConfig: CompanionLabConfig | Record<string, unknown> = {},
): void {
  mountCompanionLab(ctx, rawConfig);
}
