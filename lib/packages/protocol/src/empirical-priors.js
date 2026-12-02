/**
 * Empirical Field-Scoped Calibration Priors (v0.2.0-empirical-priors-v1).
 *
 * Scientific & privacy invariants:
 *   1. Contains ONLY aggregate numerical priors calibrated on `public_group` (`train_60` / `val_replay_20`);
 *      ZERO raw or cleaned conversation text, ZERO PII, and `test_heldout_20` remains sealed/unread.
 *   2. STRICT FIELD ISOLATION: `private_dm` sample count in the offline archive is 0.
 *      `private_dm` and `session_isolated` MUST retain their uncalibrated structural defaults
 *      and NEVER inherit `public_group` empirical priors by extrapolation!
 */

                                               
                                                                           

                                
                                    
                               
                             
                                        
 

                                       
                           
                                     
                                    
                        
                          
                           
                                   
 

                                          
                                       
                                       
                                  
                                              
                                   
                                                                    
                                     
                                                                                             
    
 

                                      
                         
                         
                                  
 

                                        
                                       
                                             
                                               
                                               
                                                 
                                                
                                          
 

export const EMPIRICAL_PRIORS_SCHEMA_VERSION = '0.2.0-empirical-priors-v1';

// -------------------------------------------------------------------------
// 1. SCP VAR(1)
// -------------------------------------------------------------------------

export const PUBLIC_GROUP_SCP_VAR1_PRIORS                = {
  forgettingFactor: 0.99,
  ridgeLambda: 1.0,
  diagPrior: 0.15,
  minEffectiveNForDErg: 25.0,
};

export const STRUCTURAL_DEFAULT_SCP_VAR1_PRIORS                = {
  forgettingFactor: 0.98,
  ridgeLambda: 2.0,
  diagPrior: 0.25,
  minEffectiveNForDErg: 25.0,
};

export function resolveScpVar1PriorsForField(fieldType           )                {
  return fieldType === 'public_group' ? PUBLIC_GROUP_SCP_VAR1_PRIORS : STRUCTURAL_DEFAULT_SCP_VAR1_PRIORS;
}

// -------------------------------------------------------------------------
// 2. Chronos / Aion Temporal Affect
// -------------------------------------------------------------------------

export const PUBLIC_GROUP_TEMPORAL_AFFECT_PRIORS                       = {
  tauRSec: 14400.0,
  expectedReturnSec: 2268.0,
  minChronosGapSec: 180.0,
  etaR: 0.35,
  thetaR: 0.15,
  thetaPi: 0.2,
  idleFoldMinutes: 15,
};

export const STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS                       = {
  tauRSec: 43200.0,
  expectedReturnSec: 3600.0,
  minChronosGapSec: 120.0,
  etaR: 0.35,
  thetaR: 0.15,
  thetaPi: 0.2,
  idleFoldMinutes: 15,
};

export function resolveTemporalAffectPriorsForField(fieldType           )                       {
  return fieldType === 'public_group'
    ? PUBLIC_GROUP_TEMPORAL_AFFECT_PRIORS
    : STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS;
}

// -------------------------------------------------------------------------
// 3. LivingMemory FadeMem & Atom TTL
// -------------------------------------------------------------------------

export const PUBLIC_GROUP_LIVING_MEMORY_PRIORS                          = {
  fadeMemAgeThreshold: 0.18,
  fadeMemCooldownDays: 7.0,
  dailyDecayRate: 0.005,
  protectImportanceThreshold: 0.85,
  autoArchiveDays: 90,
  baseHalfLifeByKind: {
    relational_bond: 90.0,
    semantic_fact: 45.0,
    expression_rule: 45.0,
    episode: 25.8,
    life_trace: 14.1,
  },
  atomTtlDefaults: {
    episodic: { baseTtlDays: 9.4, decayType: 'exponential' },
    planned: { baseTtlDays: 2, decayType: 'step' },
    factual: { baseTtlDays: 180, decayType: 'exponential' },
    relational: { baseTtlDays: 90, decayType: 'linear' },
    preference: { baseTtlDays: 60, decayType: 'exponential' },
    unknown: { baseTtlDays: 30, decayType: 'exponential' },
  },
};

export const STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS                          = {
  fadeMemAgeThreshold: 0.18,
  fadeMemCooldownDays: 14.0,
  dailyDecayRate: 0.005,
  protectImportanceThreshold: 0.85,
  autoArchiveDays: 120,
  baseHalfLifeByKind: {
    relational_bond: 90.0,
    semantic_fact: 45.0,
    expression_rule: 45.0,
    episode: 28.0,
    life_trace: 18.0,
  },
  atomTtlDefaults: {
    episodic: { baseTtlDays: 7, decayType: 'exponential' },
    planned: { baseTtlDays: 2, decayType: 'step' },
    factual: { baseTtlDays: 180, decayType: 'exponential' },
    relational: { baseTtlDays: 90, decayType: 'linear' },
    preference: { baseTtlDays: 60, decayType: 'exponential' },
    unknown: { baseTtlDays: 30, decayType: 'exponential' },
  },
};

export function resolveLivingMemoryPriorsForField(fieldType           )                          {
  return fieldType === 'public_group'
    ? PUBLIC_GROUP_LIVING_MEMORY_PRIORS
    : STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS;
}

// -------------------------------------------------------------------------
// 4. Debounce, DecisionGate & FastGate (Strictly Field-Partitioned)
// -------------------------------------------------------------------------

export const PUBLIC_GROUP_DEBOUNCE_PRIORS                      = {
  minMs: 2500,
  maxMs: 6000,
  totalCeilingMs: 11000,
};

export const PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS                      = {
  minMs: 1500,
  maxMs: 4000,
  totalCeilingMs: 8000,
};

export const PUBLIC_GROUP_GATE_PRIORS                        = {
  groupReplyThreshold: 0.6,
  debounceCompleteThreshold: 0.65,
  groupHighIntensityWindowSec: 120,
  groupHighIntensityThreshold: 8,
  groupHighIntensityCooldownSec: 180,
  groupInterjectMinIntervalSec: 30,
  groupInterjectMaxDaily: 28,
};

export const PRIVATE_DM_STRUCTURAL_CLOSING_WINDOW_SEC = 300;

export function resolveDebouncePriorsForField(fieldType           )                      {
  return fieldType === 'public_group'
    ? PUBLIC_GROUP_DEBOUNCE_PRIORS
    : PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS;
}


//# sourceURL=packages\protocol\src\empirical-priors.ts