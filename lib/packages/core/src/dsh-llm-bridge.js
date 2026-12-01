/**
 * Bridge adapting real DeepSeek Harness `ctx.llm.stream()` to `DshLlmLike`.
 *
 * Ensures ALL internal Companion Lab LLM operations (L0 compilation, memory
 * extraction, episode summarization, constraint mutation rewrites, decision
 * gate micro-calls, and background companion-worker jobs) flow exclusively
 * through DSH's routed `ctx.llm` service with:
 *   - Generous `max_tokens` headroom when `reasoningEffort` / high-thinking is enabled
 *   - Strict tight token caps (`32..64`) + forced no-thinking when `strictTokenCap` is set
 *   - Automatic escalated `max-tokens` retry protection when reasoning exhausts budget
 */

import { randomUUID } from 'node:crypto';
             
             
                
                 
                  
                                     

                                     
                        
                         
                    
                                  
                                   
                                      
                                      
    
                                               
 

                                          
                   
                              
                           
                             
                                 
                          
                                          
                                                                                    
                      
                                   
                                                                                        
        
                                  
                                
                                                      
                                                                  
                                      
                                  
                                        
 

                              
                            
                         
 

                                      
                                                  
                                                           
                                            
                                               
                                
 

                                      
                                    
                                  
                                                   
                                    
 

/**
 * Compute reasoning-aware token headroom:
 *   - `strictTokenCap: true` (e.g. DecisionGate): clamps strictly within [16, 128] & forces no thinking.
 *   - `reasoningEffort` enabled (`low` | `medium` | `high` | `max`) or `heavyTask: true`:
 *     reserves generous headroom (2048..12288 initial, up to 24576 retry) so chain-of-thought
 *     never starves the final answer or causes false-positive empty-content failures.
 */
export function resolveReasoningTokenBudget(
  req               ,
  defaults   
                                                             
                                              
                                                 
    = {},
)                      {
  if (req.strictTokenCap) {
    const capped = Math.max(16, Math.min(128, Math.round(req.maxTokens ?? 48)));
    return {
      initialMaxTokens: capped,
      retryMaxTokens: capped,
      reasoningEffort: null,
      disableThinking: true,
    };
  }

  const disableThinking = req.disableThinking ?? defaults.defaultDisableThinking ?? false;
  const reasoningEffort                         = disableThinking
    ? null
    : req.reasoningEffort !== undefined
      ? req.reasoningEffort
      : (defaults.defaultReasoningEffort ?? (req.heavyTask ? 'high' : null));

  const highFloor = Math.max(4096, defaults.highThinkingMaxTokensFloor ?? 8192);
  let effortFloor = 0;
  if (!disableThinking) {
    if (reasoningEffort === 'max') effortFloor = Math.max(12288, Math.round(highFloor * 1.5));
    else if (reasoningEffort === 'high' || req.heavyTask) effortFloor = highFloor;
    else if (reasoningEffort === 'medium') effortFloor = Math.max(4096, Math.round(highFloor * 0.5));
    else if (reasoningEffort === 'low') effortFloor = 2048;
  }

  const requested = req.maxTokens;
  const fallbackBase = req.responseFormat === 'json' ? 2048 : 1024;
  const initialMaxTokens =
    effortFloor > 0
      ? Math.max(requested ?? effortFloor, effortFloor)
      : Math.max(256, requested ?? fallbackBase);

  const ceiling =
    reasoningEffort === 'max'
      ? 24576
      : reasoningEffort === 'high' || req.heavyTask
        ? 16384
        : 8192;
  const retryMaxTokens = Math.min(
    ceiling,
    Math.max(initialMaxTokens * 2, effortFloor > 0 ? Math.round(effortFloor * 1.75) : 2048),
  );

  return {
    initialMaxTokens,
    retryMaxTokens,
    reasoningEffort,
    disableThinking,
  };
}

async function consumeDshStream(
  llm                         ,
  route             ,
  req               ,
  budget                     ,
  maxTokens        ,
  signal              ,
)           
                        
                                 
                                     
                                           
   {
  const messages         
                        
                                        
                                                                                  
                    
                                 
                                                                                      
     = [];

  if (req.messages && req.messages.length > 0) {
    for (const m of req.messages) {
      if (m.role === 'system') continue;
      if (m.role === 'assistant') {
        messages.push({
          id: randomUUID(),
          role: 'assistant',
          content: [{ type: 'text', text: m.content }],
          source: { kind: 'model', provider: route.provider, model: route.model },
        });
      } else {
        messages.push({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: m.content }],
          source: { kind: 'user' },
        });
      }
    }
  } else {
    messages.push({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: req.prompt }],
      source: { kind: 'user' },
    });
  }

  let text = '';
  let reasoningText = '';
  let finishKind                = null;
  let usage                         ;

  const streamOpts                                                   = {
    provider: route.provider,
    model: route.model,
    system: req.system,
    messages,
    temperature: req.temperature,
    maxTokens,
    ...(budget.disableThinking
      ? { reasoningEffort: null, thinking: { type: 'disabled'          }, enableThinking: false }
      : budget.reasoningEffort
        ? { reasoningEffort: budget.reasoningEffort }
        : {}),
    signal,
  };

  const stream = llm.stream(streamOpts);

  for await (const chunk of stream) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      text += chunk.text;
    } else if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
      reasoningText += chunk.text;
    } else if (chunk.type === 'usage' && chunk.usage) {
      usage = {
        promptTokens: chunk.usage.inputTokens,
        completionTokens: chunk.usage.outputTokens,
        cacheReadTokens: chunk.usage.cacheReadTokens,
        reasoningTokens: chunk.usage.reasoningTokens,
      };
    } else if (chunk.type === 'finish' && chunk.reason?.kind) {
      finishKind = chunk.reason.kind;
    }
  }

  return { text, reasoningText, finishKind, usage };
}

export function createDshLlmBridge(
  llm                                      ,
  opts                     ,
)             {
  // Pass through if caller already passed a DshLlmLike mock/adapter
  if ('complete' in llm && typeof llm.complete === 'function') {
    return llm;
  }

  const nativeLlm = llm                           ;

  return {
    async complete(req               )                          {
      const route = opts.resolveRoute();
      if (!route) {
        throw new Error('dsh-llm-bridge: unable to resolve active DSH LLM provider/model route');
      }

      const started = Date.now();
      const budget = resolveReasoningTokenBudget(req, {
        defaultReasoningEffort: opts.defaultReasoningEffort,
        defaultDisableThinking: opts.defaultDisableThinking,
        highThinkingMaxTokensFloor: opts.highThinkingMaxTokensFloor,
      });

      let result = await consumeDshStream(
        nativeLlm,
        route,
        req,
        budget,
        budget.initialMaxTokens,
        opts.signal,
      );
      let retriedForEmptyContent = false;
      let totalReasoningTokens = Number(
        result.usage?.reasoningTokens ??
          (result.reasoningText.length > 0 ? Math.ceil(result.reasoningText.length / 2) : 0),
      );

      // Reasoning model guard: retry with raised maxTokens when reasoning consumed the budget
      if (
        !req.strictTokenCap &&
        result.text.trim().length === 0 &&
        (result.finishKind === 'max-tokens' || result.reasoningText.length > 0) &&
        budget.retryMaxTokens > budget.initialMaxTokens
      ) {
        retriedForEmptyContent = true;
        result = await consumeDshStream(
          nativeLlm,
          route,
          req,
          budget,
          budget.retryMaxTokens,
          opts.signal,
        );
        totalReasoningTokens += Number(
          result.usage?.reasoningTokens ??
            (result.reasoningText.length > 0 ? Math.ceil(result.reasoningText.length / 2) : 0),
        );
      }

      return {
        text: result.text,
        usage: result.usage,
        provider: route.provider,
        model: `${route.provider}/${route.model}`,
        reasoningTokens: totalReasoningTokens,
        finishReason: result.finishKind,
        retriedForEmptyContent,
        latencyMs: Date.now() - started,
      };
    },
  };
}


//# sourceURL=packages\core\src\dsh-llm-bridge.ts