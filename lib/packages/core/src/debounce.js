/**
 * Adaptive Input Debouncer: merges rapid burst messages before opening one LLM turn.
 * Supports injectable clock/scheduler so unit tests and virtual sandboxes run at 0ms wall time.
 */

                                                             
import {
  PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS,
  PUBLIC_GROUP_DEBOUNCE_PRIORS,
} from '../../protocol/src/empirical-priors.js';

                                 
                            
                         
                         
                                  
                                  
 

/** Structural uncalibrated default (retained strictly for `private_dm` & `session_isolated`). */
export const PRIVATE_DM_DEBOUNCE_POLICY                 = {
  enabled: true,
  minMs: PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS.minMs,
  maxMs: PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS.maxMs,
  totalCeilingMs: PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS.totalCeilingMs,
  maxMergedChars: 8000,
};

/** Empirically calibrated `public_group` debounce window (`2500 / 6000 / 11000 ms`). */
export const PUBLIC_GROUP_DEBOUNCE_POLICY                 = {
  enabled: true,
  minMs: PUBLIC_GROUP_DEBOUNCE_PRIORS.minMs,
  maxMs: PUBLIC_GROUP_DEBOUNCE_PRIORS.maxMs,
  totalCeilingMs: PUBLIC_GROUP_DEBOUNCE_PRIORS.totalCeilingMs,
  maxMergedChars: 8000,
};

export const DEFAULT_DEBOUNCE_POLICY                 = PRIVATE_DM_DEBOUNCE_POLICY;

export function resolveDebouncePolicyForField(
  fieldType           ,
  override                          ,
)                 {
  const base = fieldType === 'public_group' ? PUBLIC_GROUP_DEBOUNCE_POLICY : PRIVATE_DM_DEBOUNCE_POLICY;
  return { ...base, ...(override ?? {}) };
}

                                    
                       
                             
                        
                                 
                            
                            
 

                                 
                       
                             
                              
                                    
                             
                              
                          
                                                                                                                 
 

                                 
                                                     
                                    
 

const DEFAULT_SCHEDULER                 = {
  setTimer(cb, delayMs) {
    return setTimeout(cb, delayMs);
  },
  clearTimer(handle) {
    clearTimeout(handle                                 );
  },
};

function visibleChars(text        )         {
  return Math.max(1, text.replace(/\s+/g, '').length);
}

                                             
                               
                         
                                          
                           
 

export function computeQuietWindowMs(text        , policy                )         {
  if (!policy.enabled) return 0;
  const minMs = Math.max(10, policy.minMs);
  const maxMs = Math.max(minMs, policy.maxMs);
  const span = maxMs - minMs;
  const ratio = Math.min(1.0, visibleChars(text) / 60.0);
  let quiet = maxMs - span * ratio;

  const trimmed = text.trimEnd();
  if (/[。！？!?]$/.test(trimmed)) {
    quiet -= 200;
  } else if (/[，,、；;：:…]$/.test(trimmed) || trimmed.endsWith('...')) {
    quiet += 300;
  } else {
    quiet += 200;
  }
  return Math.round(Math.min(maxMs, Math.max(minMs, quiet)));
}

/**
 * Combine heuristic quiet-window timing with a semantic completeness score from DecisionGate.
 * Complete sentences seal faster (approaching `minMs`); incomplete fragments wait longer up to `maxMs`.
 */
export function computeSemanticQuietWindowMs(
  text        ,
  policy                ,
  semantic                                   ,
)         {
  const base = computeQuietWindowMs(text, policy);
  if (!policy.enabled || !semantic) return base;
  if (semantic.isComplete) {
    return Math.round(Math.max(policy.minMs, Math.min(base, policy.minMs + 350)));
  }
  return Math.round(Math.min(policy.maxMs, Math.max(base, semantic.recommendedExtraWaitMs)));
}

                         
                       
                    
                  
                    
                     
                        
                                                         
 

export class InputDebouncer {
          policy                ;
          hasExplicitWindowOverride         ;
                   nowMs              ;
                   scheduler                ;
                   buckets = new Map                       ();

  constructor(
    policy                          = {},
    opts                                                                         = {},
  ) {
    this.policy = { ...DEFAULT_DEBOUNCE_POLICY, ...policy };
    this.hasExplicitWindowOverride =
      policy.minMs !== undefined || policy.maxMs !== undefined || policy.totalCeilingMs !== undefined;
    this.nowMs = opts.nowMs ?? (() => Date.now());
    this.scheduler = opts.scheduler ?? DEFAULT_SCHEDULER;
  }

  updatePolicy(policy                          = {})       {
    this.policy = { ...DEFAULT_DEBOUNCE_POLICY, ...policy };
    this.hasExplicitWindowOverride =
      policy.minMs !== undefined || policy.maxMs !== undefined || policy.totalCeilingMs !== undefined;
  }

          effectivePolicyFor(fieldType            )                 {
    if (fieldType === 'public_group' && !this.hasExplicitWindowOverride) {
      return {
        ...PUBLIC_GROUP_DEBOUNCE_POLICY,
        enabled: this.policy.enabled,
        maxMergedChars: this.policy.maxMergedChars,
      };
    }
    return this.policy;
  }

  suggestDelay(
    field           ,
    parts                   ,
    elapsed        ,
    semantic                            ,
    hints                                                                          = {},
  ) {
    const policy = this.effectivePolicyFor(field);
    const text = parts.join('\n');
    if (!policy.enabled || text.length >= policy.maxMergedChars) return 0;
    const remaining = policy.totalCeilingMs - elapsed;
    const configured = computeSemanticQuietWindowMs(text, policy, semantic);
    // Hosts materialize the legacy DM defaults even when the user has not tuned
    // the window. Keep custom timings and non-IM debouncers on their own policy.
    if (field !== 'public_group' || (this.hasExplicitWindowOverride && (
      policy.minMs !== DEFAULT_DEBOUNCE_POLICY.minMs ||
      policy.maxMs !== DEFAULT_DEBOUNCE_POLICY.maxMs ||
      policy.totalCeilingMs !== DEFAULT_DEBOUNCE_POLICY.totalCeilingMs
    ))) return Math.max(0, Math.min(remaining, configured));

    // A standalone image is often followed by a caption. Once that text
    // arrives, use its completeness instead of restarting the image window.
    const target = !text.trim() && hints.lastHasImage ? 1850
      : semantic.isComplete ? (hints.directMentioned ? 350 : 650)
      : semantic.reason === 'dangling_fragment_wait' ? 2500
      : hints.directMentioned && text.trim() ? 650 : 1300;
    return Math.max(0, Math.min(remaining, configured, target, 3000 - elapsed));
  }

  push(input                   )                                 {
    const now = this.nowMs();
    const effPolicy = this.effectivePolicyFor(input.fieldType);
    if (!effPolicy.enabled || input.bypass || input.urgent) {
      const existing = this.buckets.get(input.key);
      if (existing && existing.speakerId === input.speakerId) {
        existing.parts.push(input.text);
        return Promise.resolve(
          this.sealBucket(
            input.key,
            input.urgent || input.bypass ? 'bypass_urgent' : 'disabled',
          ),
        );
      }
      if (existing) {
        this.sealBucket(input.key, 'manual_flush');
      }
      return Promise.resolve({
        key: input.key,
        speakerId: input.speakerId,
        mergedText: input.text,
        parts: [input.text],
        firstAtMs: now,
        sealedAtMs: now,
        waitMs: 0,
        reason: !effPolicy.enabled ? 'disabled' : 'bypass_urgent',
      });
    }

    let bucket = this.buckets.get(input.key);
    if (bucket && bucket.speakerId !== input.speakerId) {
      // Different speaker closes previous burst immediately
      this.sealBucket(input.key, 'manual_flush');
      bucket = undefined;
    }

    if (!bucket) {
      bucket = {
        key: input.key,
        speakerId: input.speakerId,
        parts: [],
        firstAtMs: now,
        lastWaitMs: 0,
        timer: null,
        waiters: [],
      };
      this.buckets.set(input.key, bucket);
    } else if (bucket.timer !== null) {
      this.scheduler.clearTimer(bucket.timer);
      bucket.timer = null;
    }

    bucket.parts.push(input.text);
    const mergedLen = bucket.parts.join('\n').length;
    if (mergedLen >= effPolicy.maxMergedChars) {
      return Promise.resolve(this.sealBucket(input.key, 'char_cap'));
    }

    const elapsed = Math.max(0, now - bucket.firstAtMs);
    const remainingCeiling = Math.max(0, effPolicy.totalCeilingMs - elapsed);
    if (remainingCeiling === 0) {
      return Promise.resolve(this.sealBucket(input.key, 'total_ceiling'));
    }

    const quiet = computeQuietWindowMs(input.text, effPolicy);
    const delayMs = Math.min(quiet, remainingCeiling);
    const sealReason                           =
      delayMs === remainingCeiling && quiet > remainingCeiling ? 'total_ceiling' : 'quiet_window';
    bucket.lastWaitMs = delayMs;

    return new Promise                       ((resolve) => {
      bucket .waiters.push(resolve);
      bucket .timer = this.scheduler.setTimer(() => {
        this.sealBucket(input.key, sealReason);
      }, delayMs);
    });
  }

  flush(key        )                        {
    return this.sealBucket(key, 'manual_flush');
  }

  hasPending(key        )          {
    return this.buckets.has(key);
  }

          sealBucket(key        , reason                          )                        {
    const bucket = this.buckets.get(key);
    if (!bucket) return null;
    if (bucket.timer !== null) {
      this.scheduler.clearTimer(bucket.timer);
    }
    this.buckets.delete(key);

    const batch                 = {
      key: bucket.key,
      speakerId: bucket.speakerId,
      mergedText: bucket.parts.join('\n'),
      parts: [...bucket.parts],
      firstAtMs: bucket.firstAtMs,
      sealedAtMs: this.nowMs(),
      waitMs: bucket.lastWaitMs,
      reason,
    };

    const waiters = bucket.waiters;
    if (waiters.length > 0) {
      for (let i = 0; i < waiters.length - 1; i += 1) {
        waiters[i](null);
      }
      waiters[waiters.length - 1](batch);
    }
    return batch;
  }
}


//# sourceURL=packages\core\src\debounce.ts