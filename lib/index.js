/**
 * DeepSeek Harness Host Bundle Entry Point (`dsh-companion-lab`).
 *
 * Exposes standard Cordis 4 plugin surface (`name`, `inject`, `Config`, `apply`)
 * aligned with `bowenliang123/dsh-context` and `@deepseek-ai/dsh-base`.
 */

import {
  mountCompanionLab,
                          
                      
} from './packages/core/src/index.js';

export {
  AgenticRecallBudget,
  DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
  ProfileManager,
  coalesceMultiBubbleTurns,
  coalesceSurfaceNodeBubbles,
  executeForgetLongTermMemory,
  executeMemorizeLongTermMemory,
  executeReadMemoryEvidence,
  executeRecallLongTermMemory,
  executeUpdateUserProfile,
} from './packages/memory/src/index.js';

export {
  CompanionApiServer,
  resolveDefaultWebuiDistDir,
                            
                                 
} from './packages/api-server/src/index.js';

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
  LivingCognitiveEngine,
  MultiRoleConfigManager,
  PRIVATE_DM_DEBOUNCE_POLICY,
  PUBLIC_GROUP_DEBOUNCE_POLICY,
  ProactiveEngine,
  RelationshipGovernanceService,
  RoleLifeEngine,
  SuperAgentOutbox,
  buildCompanionConfigSchema,
  canTransitionTicket,
  computeObjectiveScalarReward,
  computeObjectiveVector,
  computeReplyShannonEntropy,
  computeSemanticQuietWindowMs,
  defaultCompanionLabConfig,
  detectThirdPartyBotOrCardNoise,
  evaluateGroupSkipRequest,
  formatContextBudgetReport,
  getCompanionRuntime,
  getGlobalCompanionBridge,
  inject,
  inspectSessionEvents,
  inspectSessionJsonlFile,
  loadGoldenReplayTrajectories,
  mountCompanionLab,
  name,
  resolveCompanionLabConfig,
  resolveDebouncePolicyForField,
  resolveDefaultGoldenSlicesPath,
  resolveReasoningTokenBudget,
  scoreDebounceCompletenessRuleOnly,
  scoreGroupWillingnessRuleOnly,
  selectCanaryArmThompson,
  volatileField,
                       
                          
                           
                         
                               
                           
                                    
                          
                           
                    
                      
                                  
                                
                                 
                           
                              
                                      
                                    
                             
} from './packages/core/src/index.js';

/** Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`). */
export function apply(
  ctx                ,
  rawConfig                                               = {},
)       {
  mountCompanionLab(ctx, rawConfig);
}


//# sourceURL=index.ts