// Shared by the DSH settings client and the host. Omission means automatic.
export const conversations = ['group', 'private', 'owner']         ;
                                                        
                           
               
                      
                         
                      
 
                                                                                            
                                 
                                 
                 
                     
                      
 
                              
                                       
                              
                                                                                        
 

export function readToolRules(value         )             {
  if (!Array.isArray(value)) return [];
  const rules             = [];
  for (const item of value) {
    if (!item || typeof item.name !== 'string' || !item.name || !conversations.includes(item.scope)) continue;
    rules.push({
      name: item.name, scope: item.scope, mode: item.mode === 'allow' ? 'allow' : 'deny',
      fingerprint: typeof item.fingerprint === 'string' ? item.fingerprint : '',
    });
  }
  return rules;
}

export function toolDecision(assessment                , rules                     ) {
  if (!rules.length) return assessment.automatic ? 'auto-allow' : 'auto-deny';
  if (rules.some(r => r.mode !== 'allow')) return 'deny';
  if (!assessment.fingerprint || rules.some(r => r.fingerprint !== assessment.fingerprint)) return 'stale';
  return 'allow';
}


//# sourceURL=packages\protocol\src\tool-access.ts