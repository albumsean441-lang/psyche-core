/**
 * Multi-Role Sparse Configuration Inheritance & Per-Task LLM Routing.
 *
 * Improves on 3-layer companion inheritance with a clean 5-level sparse chain:
 *   Default -> Installation -> Role -> Field (private_dm / public_group / session_isolated)
 *           -> Audience (specific DM user or group) -> Session (ephemeral window override)
 *
 * Combines Super-Agent optimistic block revisions + `changedPaths` diffing +
 * coalescing `settings:*` notices + per-role daily background token budget tracking.
 */

                                                                                                               
                                                                                    
                                                                                
import { createDshLlmBridge, resolveReasoningTokenBudget } from './dsh-llm-bridge.js';

                               
          
                
               
           
            
               
              
             

                                       
                             
                          
                              
                                
                                                    
                                     
 

                                      
                         
                                           
                                     
                                                        
                                  
                                           
    
                   
                               
                                  
                                        
                                               
                                       
                                    
                                       
                                      
                                    
                                       
    
                        
                                               
                                       
                                    
                                           
                                          
                                    
    
                    
                                      
                                                   
                                              
                                            
    
                         
                                   
                                         
    
                       
                               
                                           
                                          
                                                
                                
                                
                                  
                                
                                    
    
                                                                              
                     
                                            
                                           
    
 

                                             
                        
                                          
                                    
                                                       
                                 
                                          
    
                  
                              
                                 
                                       
                                              
                                      
                                    
                                      
                                     
                                   
                                      
    
                       
                                              
                                      
                                   
                                          
                                         
                                   
    
                   
                                     
                                                  
                                             
                                           
    
                        
                                  
                                        
    
                      
                              
                                          
                                         
                                               
                               
                               
                                  
                                
                                    
    
                                                                             
                    
                                           
                                          
    
 

                                                           

                                       
                                                
                                                                  
                                                                
 

export const DEFAULT_EFFECTIVE_SETTINGS                             = {
  replyStyle: {
    segmentationEnabled: true,
    maxBubbleChars: 72,
    typingPacingMode: 'log',
    baseDelayMs: 1800,
    realityPromiseGuard: true,
  },
  life: {
    enabled: true,
    baselineJoy: 6,
    affectHalfLifeMin: 180,
    affectMaxEscalationDelta: 2,
    restGateEnabled: true,
    enforceDelay: false,
    busyGateEnabled: true,
    quietHoursStart: 23,
    quietHoursEnd: 7,
    wakeGraceMinutes: 25,
  },
  proactive: {
    mode: 'observe',
    maxDailyContacts: 4,
    minGapMinutes: 120,
    postReplyCooldownSec: 60,
    followupWindowHours: 48,
    judgeMinScore: 68,
  },
  group: {
    allowModelSkip: true,
    crossWindowContinuityMinutes: 30,
    harassmentGuardEnabled: true,
    habitLearningEnabled: true,
  },
  expression: {
    rulesPerTurn: 2,
    rotationDecayHours: 336,
  },
  decision: {
    enabled: true,
    backend: 'dsh_llm',
    groupReplyThreshold: 0.6,
    debounceCompleteThreshold: 0.65,
    maxTokens: 48,
    timeoutMs: 1200,
  },
  routing: {},
  budget: {
    dailyBackgroundTokens: 120_000,
    dailyProactiveTokens: 40_000,
  },
};

export function changedDotPaths(before         , after         , prefix = '')           {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') {
    return prefix ? [prefix] : [];
  }
  const bObj = before                           ;
  const aObj = after                           ;
  const keys = [...new Set([...Object.keys(bObj), ...Object.keys(aObj)])];
  const out           = [];
  for (const key of keys) {
    const nextPath = prefix ? `${prefix}.${key}` : key;
    out.push(...changedDotPaths(bObj[key], aObj[key], nextPath));
    if (out.length >= 24) break;
  }
  return out.slice(0, 24);
}

function deepMergeWithProvenance(
  target                         ,
  patch                         ,
  source                  ,
  provenance                                  ,
  prefix = '',
)       {
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const existing = target[key];
      const child                          =
        existing && typeof existing === 'object' && !Array.isArray(existing)
          ? { ...(existing                           ) }
          : {};
      deepMergeWithProvenance(child, val                           , source, provenance, path);
      target[key] = child;
    } else {
      target[key] = val;
      provenance[path] = source;
    }
  }
}

function seedDefaultProvenance(
  obj                         ,
  provenance                                  ,
  prefix = '',
)       {
  for (const [key, val] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      seedDefaultProvenance(val                           , provenance, path);
    } else {
      provenance[path] = 'default';
    }
  }
}

export class MultiRoleConfigManager {
                   storage                  ;
                   reserved = new Map                ();

  constructor(storage                  ) {
    this.storage = storage;
  }

  /**
   * Save a sparse override at any layer with optimistic concurrency and emit a coalesced
   * `settings:<layer>` cross-window notice inside the same atomic transaction.
   */
  setLayerOverride(params   
                                        
                              
                                        
                                
                                       
                                      
                             
   )                                                                          {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const blockName = params.blockName ?? 'default';

    return this.storage.atomic(() => {
      const prevRow = this.storage.domain.getConfigLayer(params.layerKind, params.scopeKey, blockName);
      const prevObj = prevRow ? (JSON.parse(prevRow.configJson)                           ) : {};
      const nextObj = { ...prevObj, ...(params.patch                           ) };
      const saved = this.storage.domain.upsertConfigLayer({
        layerKind: params.layerKind,
        scopeKey: params.scopeKey,
        blockName,
        config: nextObj,
        expectedRevision: params.expectedRevision,
        nowIso,
      });

      const changed = changedDotPaths(prevObj, nextObj);
      if (changed.length > 0 && params.roleIdForNotice) {
        this.storage.domain.postCrossWindowNotice({
          roleId: params.roleIdForNotice,
          targetAudienceId: params.layerKind === 'audience' ? params.scopeKey : null,
          targetSessionId: params.layerKind === 'session' ? params.scopeKey : null,
          coalesceKey: `settings:${params.layerKind}:${params.scopeKey}:${blockName}`,
          kind: 'settings_saved',
          summary: `Settings updated (${params.layerKind}:${params.scopeKey}): ${changed.slice(0, 4).join(', ')}`,
          payload: {
            layerKind: params.layerKind,
            scopeKey: params.scopeKey,
            blockName,
            revision: saved.revision,
            changed,
          },
          nowIso,
        });
      }
      return { revision: saved.revision, changedPaths: changed };
    });
  }

  resolve(scope   
                            
                                  
                                 
                                
                                
   )                       {
    const blockName = scope.blockName ?? 'default';
    const merged = structuredClone(DEFAULT_EFFECTIVE_SETTINGS)                                      ;
    const provenance                                   = {};
    seedDefaultProvenance(merged, provenance);

    const revisions                                  = {
      installation: 0,
      role: 0,
      field: 0,
      audience: 0,
      session: 0,
    };

    const chain                                                                              = [
      { kind: 'installation', key: 'global' },
      { kind: 'role', key: scope.roleId },
      { kind: 'field', key: `${scope.roleId}:${scope.fieldType}` },
      { kind: 'audience', key: scope.audienceId },
      { kind: 'session', key: scope.sessionId },
    ];

    for (const step of chain) {
      if (!step.key) continue;
      const row = this.storage.domain.getConfigLayer(step.kind, step.key, blockName);
      if (!row) continue;
      revisions[step.kind] = row.revision;
      try {
        const parsed = JSON.parse(row.configJson)                           ;
        deepMergeWithProvenance(merged, parsed, step.kind, provenance);
      } catch {
        // Ignore malformed layer json
      }
    }

    return {
      settings: merged                                         ,
      provenance,
      revisions,
    };
  }

  resolveTaskRoute(params   
                            
                                  
                                 
                                
                                     
                                                
   )                                                                                                     {
    const resolved = this.resolve(params);
    const taskCfg = resolved.settings.routing[params.task];
    const chatCfg = resolved.settings.routing.chat;
    const provider = taskCfg?.provider ?? chatCfg?.provider ?? params.fallbackRoute?.provider;
    const model = taskCfg?.model ?? chatCfg?.model ?? params.fallbackRoute?.model;
    return {
      route: provider && model ? { provider, model } : null,
      maxTokens: taskCfg?.maxTokens,
      temperature: taskCfg?.temperature,
    };
  }

  /**
   * Build a task-specific `DshLlmLike` backed by DSH native `ctx.llm.stream()` that
   * dynamically selects the routed provider/model for the given role/scope/task.
   */
  createTaskLlm(params   
                                                            
                            
                                  
                                 
                                
                                     
                                                     
   )                         {
    if (!params.baseLlm) return undefined;
    if ('complete' in params.baseLlm && typeof params.baseLlm.complete === 'function') {
      return params.baseLlm;
    }
    return createDshLlmBridge(params.baseLlm, {
      resolveRoute: () =>
        this.resolveTaskRoute({
          roleId: params.roleId,
          fieldType: params.fieldType,
          audienceId: params.audienceId,
          sessionId: params.sessionId,
          task: params.task,
          fallbackRoute: params.fallbackRoute(),
        }).route,
      defaultDisableThinking: params.task === 'decision' ? true : undefined,
      defaultReasoningEffort: params.task === 'worker' ? 'high' : undefined,
      highThinkingMaxTokensFloor: params.task === 'worker' ? 8192 : undefined,
    });
  }

  // ---- Daily Background & Proactive Token Budget Ledger ----

  recordTokenSpend(roleId        , bucket                            , tokens        , dayKey        ,
    task                    = 'background', provider = 'unknown', estimated = false)         {
    const n = Number.isFinite(tokens) ? Math.max(0, Math.floor(tokens)) : 0;
    this.storage.connection.prepare('INSERT INTO task_spend VALUES(?,?,?,?,?,?,?) ' +
      'ON CONFLICT(role_id,day,bucket,task,provider) DO UPDATE SET reported=reported+excluded.reported,estimated=estimated+excluded.estimated')
      .run(roleId,dayKey,bucket,task,provider,estimated ? 0 : n,estimated ? n : 0);
    return this.spent(roleId,dayKey,bucket);
  }

          spent(role        , day        , bucket        ) {
    return Number(this.storage.connection.prepare('SELECT sum(reported+estimated) AS n FROM task_spend ' +
      'WHERE role_id=? AND day=? AND bucket=?').get(role,day,bucket)?.n ?? 0);
  }

  guardedTask(params                                                        ,
    breaker                                                                          ,
    now              )                         {
    const llm = this.createTaskLlm(params);
    if (!llm) return;
    const { task, roleId } = params;
    const bucket = task === 'proactive' || task === 'judge' ? 'proactive' : 'background';
    return {complete: async req => {
      const date = new Date(now());
      const dayKey = new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
      const route = this.resolveTaskRoute({...params,fallbackRoute:params.fallbackRoute()});
      const cfg = this.resolve(params).settings.routing[task];
      const provider = route.route?.provider ?? 'dsh';
      const maxTokens = route.maxTokens ?? req.maxTokens;
      const input = Math.max(1, Math.ceil(Buffer.byteLength((req.system ?? '')+req.prompt+JSON.stringify(req.messages ?? []))/3));
      const request = {...req,maxTokens,temperature:route.temperature ?? req.temperature,
        disableThinking:cfg?.disableThinking ?? req.disableThinking,reasoningEffort:cfg?.reasoningEffort ?? req.reasoningEffort};
      const native = params.baseLlm && !('complete' in params.baseLlm);
      const caps = resolveReasoningTokenBudget(request,{defaultDisableThinking:task==='decision',
        defaultReasoningEffort:task==='worker'?'high':undefined});
      const estimate = native ? input + caps.initialMaxTokens +
        (caps.retryMaxTokens>caps.initialMaxTokens ? input + caps.retryMaxTokens : 0) : input + (maxTokens ?? 1024);
      const k = roleId+'|'+bucket+'|'+dayKey;
      if (!this.hasBudget({...params,bucket,dayKey,estimatedTokens:estimate}).allowed) throw new Error('task_budget_exhausted');
      if (!breaker.canCall(provider,now())) throw new Error('provider_circuit_open');
      this.reserved.set(k,(this.reserved.get(k) ?? 0)+estimate);
      try {
        const result = await llm.complete(request);
        breaker.recordSuccess(provider);
        const usage = result.usage;
        const valid = (n        ) => Number.isSafeInteger(n) && n >=0 ? n : undefined;
        const prompt = valid(usage?.promptTokens);
        const output = valid(usage?.completionTokens);
        const reported = (prompt ?? 0) + Math.max(output ?? 0, valid(usage?.reasoningTokens) ?? 0)
          + (valid(usage?.cacheReadTokens) ?? 0);
        const missing = (prompt == null ? input : 0) + (output == null ? Math.ceil(Buffer.byteLength(result.text)/3) : 0);
        this.recordTokenSpend(roleId,bucket,reported,dayKey,task,provider);
        if (missing) this.recordTokenSpend(roleId,bucket,missing,dayKey,task,provider,true);
        return result;
      } catch (err) {
        if (/\b(429|50[0-4])\b|timeout|timed out|rate.?limit|quota|econn|overload|unavailable/i.test(String(err)))
          breaker.recordHardFailure(provider,now());
        else breaker.cancelProbe(provider);
        throw err;
      } finally {
        const remaining = (this.reserved.get(k) ?? 0)-estimate;
        if (remaining > 0) this.reserved.set(k,remaining); else this.reserved.delete(k);
      }
    }};
  }

  hasBudget(params   
                            
                                  
                                 
                                                
                            
                                      
   )                                                                               {
    const resolved = this.resolve(params);
    const limit =
      params.bucket === 'proactive'
        ? resolved.settings.budget.dailyProactiveTokens
        : resolved.settings.budget.dailyBackgroundTokens;
    const key = `${params.roleId}|${params.bucket}|${params.dayKey}`;
    const used = this.spent(params.roleId,params.dayKey,params.bucket)+(this.reserved.get(key) ?? 0);
    const est = Math.max(0, params.estimatedTokens ?? 0);
    return {
      allowed: used + est <= limit,
      used,
      limit,
    };
  }
}


//# sourceURL=packages\core\src\multi-role-config.ts