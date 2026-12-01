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
  ProfileManager,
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
                       
                          
                           
                         
                               
                           
                                    
                          
                           
                    
                      
                                  
                                
                           
                             
} from './packages/core/src/index.js';

/** Standard Cordis 4 plugin entry point (`apply(ctx, config) -> void`). */
export function apply(
  ctx                ,
  rawConfig                                               = {},
)       {
  mountCompanionLab(ctx, rawConfig);
}


//# sourceURL=index.ts