import { createHash } from 'node:crypto';
             
                     
                      
                    
                          
                   
               
                
                
                        
            
                                     
                                                                   

                                   
                          
                                
                                 
                             
                             
                                        
                                             
                                         
                                       
                                       
                                        
                                      
                                                
                                     
                                           
                                             
 

function stableStringify(value         )         {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const obj = value                           ;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function computeThetaHash(input                                                                                       )         {
  return createHash('sha256').update(stableStringify(input)).digest('hex');
}

export function detectScript(text        )                                          {
  let cjk = 0;
  let latin = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) {
      cjk += 1;
    } else if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      latin += 1;
    }
  }
  if (cjk > 0 && latin > 0) return 'mixed';
  if (cjk > 0) return 'cjk';
  if (latin > 0) return 'latin';
  return 'other';
}

export function computeTokenAccounting(params   
                            
                                    
                                 
                             
                              
                                 
                                   
                                                        
                                   
 )                        {
  const unicodeChars = Array.from(params.userText).length;
  const utf8Bytes = Buffer.byteLength(params.userText, 'utf8');
  const enRef = params.enRefFertility ?? 0.25;
  const fertilityChar = params.userPromptTokens / Math.max(1, unicodeChars);
  const fertilityByte = params.userPromptTokens / Math.max(1, utf8Bytes);
  return {
    detectedScript: detectScript(params.userText),
    unicodeChars,
    utf8Bytes,
    userPromptTokens: params.userPromptTokens,
    fertilityChar: Number(fertilityChar.toFixed(6)),
    fertilityByte: Number(fertilityByte.toFixed(6)),
    taxRatioEn: Number((fertilityChar / Math.max(1e-6, enRef)).toFixed(6)),
    inputUncached: params.inputUncached,
    cacheRead: params.cacheRead,
    cacheWrite: params.cacheWrite,
    outputVisible: params.outputVisible,
    outputReasoning: params.outputReasoning,
    usageSource: params.usageSource,
  };
}

export function classifyMissingness(outcomeCode                     )                   {
  return outcomeCode.startsWith('SM_') ? 'STRUCTURAL_MISSING' : 'OPEN_OBSERVED';
}

export class GovernanceLedger {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

  recordThetaSnapshot(input                  )                          {
    const { authorEffectiveAt, userDisclosedAt, disclosureChannel, ...coreConfig } = input;
    const thetaHash = computeThetaHash(coreConfig);
    const disclosedAt = userDisclosedAt ?? null;
    const isSilentUndatedShift = disclosedAt === null;

    const snapshot                          = {
      ...coreConfig,
      thetaHash,
      authorEffectiveAt,
      userDisclosedAt: disclosedAt,
      disclosureChannel: disclosureChannel ?? null,
      isSilentUndatedShift,
    };
    this.storage.saveGovernanceSnapshot(snapshot);
    return snapshot;
  }

  markThetaDisclosed(thetaHash        , disclosedAt        , channel        )       {
    this.storage.connection.prepare(
      `UPDATE governance_snapshots
       SET user_disclosed_at = ?, disclosure_channel = ?, is_silent_undated_shift = 0
       WHERE theta_hash = ?`,
    ).run(disclosedAt, channel, thetaHash);
  }

  recordObservation(params   
                           
                               
                            
                                
                                      
                               
                                              
                                  
                                                    
                                
                                             
   )                     {
    const missingnessClass = classifyMissingness(params.outcomeCode);
    if (missingnessClass === 'STRUCTURAL_MISSING' && params.vetoLayer === 'none') {
      throw new Error(`Structural missingness ${params.outcomeCode} requires non-none vetoLayer`);
    }
    const obs                     = {
      obsId: params.obsId,
      sessionId: params.sessionId,
      roleId: params.roleId,
      audienceId: params.audienceId,
      personId: params.personId ?? null,
      thetaHash: params.thetaHash,
      missingnessClass,
      outcomeCode: params.outcomeCode,
      vetoLayer: params.vetoLayer,
      attackOnsetToCutoffSec: params.attackOnsetToCutoffSec ?? null,
      occurredAt: new Date(params.occurredAt).toISOString(),
      notesJson: JSON.stringify(params.notes ?? {}),
    };
    this.storage.recordChannelObservation(obs);
    return obs;
  }
}


//# sourceURL=packages\governance\src\ledger.ts