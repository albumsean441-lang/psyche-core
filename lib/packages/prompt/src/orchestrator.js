/**
 * Anthropomorphic Output Orchestrator:
 *   1. Protected Smart Segmentation (`segmentReply`): preserves URLs, fenced/inline code,
 *      decimals, abbreviations, and paired quotes/brackets; never splits on opening punctuation;
 *      coalesces adjacent punctuation runs.
 *   2. State-Coupled Typing Rhythm (`planDeliveryPacing`): SHA-256 deterministic logarithmic
 *      inter-bubble delay modulated by live `RoleLifeState` (`energy` / `sleepState`).
 *   3. Interruption-Safe Delivery Ledger (`truncateUnconfirmedSegments`): trims session history
 *      strictly to confirmed delivered bubbles when the user interrupts mid-delivery.
 *   4. Tool-Round Intermediate Prose Suppression (`suppressToolRoundProse`).
 */

import { createHash } from 'node:crypto';

                                
                         
                       
 

                                      
                             
                                   
                               
 

                                
                         
                        
                           
 

                               
                                             
                                
                                
 

                                   
                                  
                                
                                 
                                
                                                                 
 

const OPENING_PUNCTUATION = new Set(['“', '‘', '「', '『', '（', '(', '[', '{', '《', '〈', '【']);
const SENTENCE_TERMINATORS = new Set(['。', '！', '？', '!', '?', '…', '\n']);

function collectProtectedSpans(text        )                  {
  const spans                  = [];
  const addRegex = (re        ) => {
    re.lastIndex = 0;
    let m                        ;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0].length });
    }
  };

  // 1. Fenced code blocks & inline code
  addRegex(/```[\s\S]*?```/g);
  addRegex(/`[^`\n]+`/g);
  // 2. URLs
  addRegex(/https?:\/\/[^\s<>()]+/gi);
  // 3. Decimals & version numbers & common abbreviations
  addRegex(/\b\d+\.\d+(?:\.\d+)*\b/g);
  addRegex(/\b(?:e\.g\.|i\.e\.|Mr\.|Mrs\.|Dr\.|vs\.|etc\.)/gi);
  // 4. Paired quotes & brackets (short/medium quotes kept intact; <= 90 chars)
  addRegex(/“[^”\n]{1,90}”|「[^」\n]{1,90}」|『[^』\n]{1,90}』|"[^"\n]{1,90}"|（[^）\n]{1,60}）|\([^)\n]{1,60}\)/g);

  spans.sort((a, b) => a.start - b.start);
  const merged                  = [];
  for (const sp of spans) {
    const prev = merged[merged.length - 1];
    if (prev && sp.start <= prev.end) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, sp.end) };
    } else {
      merged.push(sp);
    }
  }
  return merged;
}

function isInsideProtected(pos        , spans                          )          {
  for (const sp of spans) {
    if (pos >= sp.start && pos < sp.end) return true;
    if (sp.start > pos) break;
  }
  return false;
}

function fitBubbleBudget(parts          , limit        )           {
  if (parts.length <= limit) return parts;
  return [...parts.slice(0, limit - 1), parts.slice(limit - 1).join('\n\n')];
}

export function segmentReply(rawText        , opts                      = {})           {
  const clean = rawText.trim();
  if (!clean) return [];
  if (opts.enabled === false) return [clean];

  const maxBubbleChars = Math.max(24, opts.maxBubbleChars ?? 72);
  const maxBubbles = Math.max(1, Math.min(6, Math.floor(opts.maxBubbles ?? 4)));
  const protectedSpans = collectProtectedSpans(clean);

  // If the entire reply is a fenced code block or already short, keep as one bubble
  if (clean.length <= maxBubbleChars && !clean.includes('{{split}}') && !/\r?\n\r?\n/.test(clean)) {
    return [clean];
  }

  // First honor explicit `{{split}}` markers outside protected spans
  if (clean.includes('{{split}}')) {
    const explicitParts           = [];
    let cursor = 0;
    let idx = clean.indexOf('{{split}}', cursor);
    while (idx >= 0) {
      if (!isInsideProtected(idx, protectedSpans)) {
        const piece = clean.slice(cursor, idx).trim();
        if (piece) explicitParts.push(piece);
        cursor = idx + '{{split}}'.length;
      }
      idx = clean.indexOf('{{split}}', Math.max(cursor, idx + 9));
    }
    const tail = clean.slice(cursor).trim();
    if (tail) explicitParts.push(tail);
    if (explicitParts.length > 0) return fitBubbleBudget(explicitParts, maxBubbles);
  }

  // Honor explicit blank-line paragraph breaks (`\n\n`) outside protected spans as natural chat bubbles
  if (clean.includes('\n')) {
    const paragraphs           = [];
    const paragraphBreak = /(?:\r?\n){2,}/g;
    let cursor = 0;
    let m                        ;
    while ((m = paragraphBreak.exec(clean)) !== null) {
      if (!isInsideProtected(m.index, protectedSpans)) {
        const piece = clean.slice(cursor, m.index).trim();
        if (piece) paragraphs.push(piece);
        cursor = m.index + m[0].length;
      }
    }
    const tail = clean.slice(cursor).trim();
    if (tail) paragraphs.push(tail);
    if (paragraphs.length > 1) return fitBubbleBudget(paragraphs, maxBubbles);
  }

  // Find safe split boundaries outside protected spans
  const rawUnits           = [];
  let segStart = 0;
  for (let i = 0; i < clean.length; i += 1) {
    if (isInsideProtected(i, protectedSpans)) continue;
    const ch = clean[i];
    if (OPENING_PUNCTUATION.has(ch)) continue;

    if (SENTENCE_TERMINATORS.has(ch)) {
      // Coalesce adjacent terminators / closing quotes (e.g. `...？`, `？！`, `。”`)
      let end = i + 1;
      while (
        end < clean.length &&
        (SENTENCE_TERMINATORS.has(clean[end]) || clean[end] === '”' || clean[end] === '」' || clean[end] === '』')
      ) {
        if (clean[end] === '\n') break;
        end += 1;
      }
      const piece = clean.slice(segStart, end).trim();
      if (piece) rawUnits.push(piece);
      segStart = end;
      i = end - 1;
    }
  }
  const rest = clean.slice(segStart).trim();
  if (rest) rawUnits.push(rest);

  if (rawUnits.length <= 1) return [clean];

  // Merge small adjacent units so bubbles feel balanced & natural (bounded by maxBubbleChars and maxBubbles)
  const TERMINAL_END_RE = /[。！？!?…，,；;：:）)》」』”"']$/;
  const bubbles           = [];
  for (const unit of rawUnits) {
    const last = bubbles[bubbles.length - 1];
    if (!last) {
      bubbles.push(unit);
      continue;
    }
    if (bubbles.length >= maxBubbles || last.length + unit.length + 1 <= Math.floor(maxBubbleChars * 0.72)) {
      if (!TERMINAL_END_RE.test(last) && /[\u4e00-\u9fff]$/.test(last) && /^[\u4e00-\u9fff]/.test(unit)) {
        bubbles[bubbles.length - 1] = `${last}\n${unit}`;
      } else {
        bubbles[bubbles.length - 1] = `${last} ${unit}`.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2');
      }
    } else {
      bubbles.push(unit);
    }
  }

  return bubbles;
}

export function planDeliveryPacing(
  segments                   ,
  opts   
                                            
                                  
                             
                                                               
                           
    = {},
)               {
  const mode = opts.mode ?? 'log';
  const energy = opts.energy ?? 75;
  const sleepState = opts.sleepState ?? 'awake';

  const pacingFactor =
    sleepState !== 'awake' || energy <= 25
      ? 1.35
      : energy <= 45
        ? 1.15
        : energy >= 85
          ? 0.92
          : 1.0;

  const bubbles                  = [];
  let totalDelayMs = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (i === 0 || mode === 'off') {
      bubbles.push({ index: i, text: seg, delayMs: 0 });
      continue;
    }

    let delayMs        ;
    if (mode === 'fixed') {
      delayMs = Math.round((opts.baseDelayMs ?? 1800) * pacingFactor);
    } else {
      // Logarithmic typing rhythm clamped to [1500ms, 3500ms] with small deterministic jitter
      const visibleChars = seg.replace(/\s+/g, '').length;
      const logBase = Math.log(visibleChars + 1) / Math.log(2.1);
      const rawMs = 1200 + logBase * 420;
      const jitterByte = createHash('sha256')
        .update(`${opts.seed ?? 'pace'}:${i}:${seg.slice(0, 24)}`)
        .digest()[0] ?? 128;
      const jitterFactor = 0.92 + (jitterByte / 255) * 0.16;
      const clamped = Math.max(1500, Math.min(3500, rawMs * jitterFactor));
      delayMs = Math.round(clamped * pacingFactor);
    }
    totalDelayMs += delayMs;
    bubbles.push({ index: i, text: seg, delayMs });
  }

  return { bubbles, totalDelayMs, pacingFactor };
}

/**
 * Interruption-safe delivery ledger: when the user sends a new message mid-delivery,
 * only confirmed sent bubbles are preserved in session history.
 */
export function truncateUnconfirmedSegments(
  plan              ,
  confirmedDeliveredCount        ,
)                   {
  const total = plan.bubbles.length;
  const delivered = Math.max(0, Math.min(total, Math.floor(confirmedDeliveredCount)));
  const dropped = Math.max(0, total - delivered);
  const confirmedText = plan.bubbles
    .slice(0, delivered)
    .map((b) => b.text)
    .join('\n');
  const interrupted = dropped > 0;
  return {
    deliveredCount: delivered,
    droppedCount: dropped,
    confirmedText,
    interrupted,
    outcomeCode: interrupted ? 'DELIVERED_INTERRUPTED' : 'DELIVERED_OK',
  };
}

/**
 * Tool-round intermediate prose suppression helper:
 * When an assistant message contains pending `tool-call` blocks, suppresses intermediate
 * conversational filler ("好的，我先帮你查一下...") so only the final grounded reply is emitted.
 */
export function suppressToolRoundProse(
  contentBlocks                                    ,
)                                                                                                     {
  let hasToolCalls = false;
  const texts           = [];
  for (const block of contentBlocks) {
    if (block.type === 'tool-call') hasToolCalls = true;
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      texts.push(block.text.trim());
    }
  }
  const joined = texts.join('\n');
  if (hasToolCalls) {
    return { hasToolCalls: true, suppressedProse: joined, visibleText: '' };
  }
  return { hasToolCalls: false, suppressedProse: '', visibleText: joined };
}


//# sourceURL=packages\prompt\src\orchestrator.ts