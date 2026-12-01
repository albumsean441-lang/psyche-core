export {
  Config,
  buildCompanionConfigSchema,
  defaultCompanionLabConfig,
  resolveCompanionLabConfig,
  volatileField,
                       
                           
                          
                       
} from './config.js';
export {
  estimateTokens,
  formatContextBudgetReport,
  inspectSessionEvents,
  inspectSessionJsonlFile,
                     
                            
                        
                           
                             
} from './context-inspector.js';
export {
  createDshLlmBridge,
  resolveReasoningTokenBudget,
                           
                   
                               
                          
                           
} from './dsh-llm-bridge.js';
export { IdentityBindingResolver,                          } from './identity-resolver.js';
export {
  DEFAULT_DEBOUNCE_POLICY,
  InputDebouncer,
  computeQuietWindowMs,
  computeSemanticQuietWindowMs,
                      
                         
                      
                                  
                      
} from './debounce.js';
export {
  DEFAULT_DECISION_GATE_CONFIG,
  DecisionGate,
  scoreDebounceCompletenessRuleOnly,
  scoreGroupWillingnessRuleOnly,
                                    
                          
                                
} from './decision-gate.js';
export {
  EngineeringTicketManager,
  canTransitionTicket,
                               
                           
                             
} from './ticket-worker.js';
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
                      
                        
                                  
} from './fast-gate.js';
export {
  DEFAULT_EFFECTIVE_SETTINGS,
  MultiRoleConfigManager,
  changedDotPaths,
                           
                         
                                  
                        
                            
                            
} from './multi-role-config.js';
export {
  CrossWindowBridge,
  DurableEffectRunner,
  FAILURES_BEFORE_ERROR,
  LaterError,
  SuperAgentOutbox,
                            
                            
                            
                       
} from './superagent-bus.js';
export {
  RoleLifeEngine,
  applyAsymmetricAffectUpdate,
  clampAsymmetricAxis,
  decayAffectAxes,
  projectAffectToVA,
                  
                      
                    
} from './role-life.js';
export {
  ProactiveEngine,
  computeBigramJaccard,
                          
                            
                             
                           
} from './proactive.js';
export {
  ExpressionAdoptionService,
  GroupSocialHabitService,
  HarassmentGuard,
  RelationshipGovernanceService,
  evaluateGroupSkipRequest,
                           
                            
} from './social-governance.js';
export {
  CompanionLabRuntime,
  apply,
  getCompanionRuntime,
  inject,
  mountCompanionLab,
  name,
                    
                      
} from './plugin.js';


//# sourceURL=packages\core\src\index.ts