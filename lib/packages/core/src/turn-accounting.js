import { cacheUsage } from './rsi-observer.js';

const token = (v         ) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;

// DSH reports completed steps on assistant/message. Some older providers put
// usage only on the last attempt. Match by step so retries cannot double count.
export function completedUsage(events                    , turn        ) {
                                                                                                                     
  const reported = new Map                ();
  const attempts = new Map                ();
  const completed = new Set        ();
  for (const evt of events) {
    const { type, data: d } = (evt ?? {})       ;
    if (!d || (turn >= 0 && Number(d.turn) !== turn) || d.interrupted) continue;
    if (type !== 'assistant/message' && type !== 'assistant/attempt') continue;
    const step = Number(d.step ?? 1);
    const message = type === 'assistant/message';
    if (message) completed.add(step);
    const u = d.usage ?? d.responseUsage;
    if (!u) continue;
    const cache = cacheUsage(u);
    const promptTokens = cache.promptTokens ?? token(u.prompt_tokens ?? u.promptTokens) ?? token(u.inputTokens);
    const outputTokens = token(u.output_tokens ?? u.completion_tokens ?? u.outputTokens ?? u.output);
    const reasoningTokens = token(u.reasoning_tokens ?? u.output_tokens_details?.reasoning_tokens ?? u.reasoningTokens ?? u.reasoning);
    if (outputTokens != null || promptTokens != null) {
      (message ? reported : attempts).set(step, { ...cache,promptTokens,outputTokens,reasoningTokens });
    }
  }
  const counts = [...completed].map(s => reported.get(s) ?? attempts.get(s) ?? {});
  const sum = (k              ) => counts.length && counts.every(c => c[k] != null)
    ? counts.reduce((a,b) => a + b[k] , 0) : undefined;
  const outputTokens = sum('outputTokens');
  // A known subtotal is a lower bound, never a hit-rate numerator.
  const measured = counts.filter(c => c.cacheReadTokens != null);
  const cacheCoverage = measured.length > 0 && measured.length < counts.length
    ? { steps: counts.length, measured: measured.length,
        knownReadTokens: measured.reduce((n,c)=>n+c.cacheReadTokens ,0) }
    : undefined;
  return { promptTokens:sum('promptTokens'), cacheReadTokens:sum('cacheReadTokens'),
    ...(cacheCoverage ? { cacheCoverage } : {}),
    outputTokens, reasoningTokens:sum('reasoningTokens'),
    usageSource: outputTokens != null ? 'provider_report'          : 'estimated'          };
}

// DSH may store turn boundaries separately from a user event. Never let an
// older turn take away the current speaker's attribution.
export function turnUserEvents(events                    , turn        ) {
  const users            = [];
  if (turn < 0) return users;
  const start = events.findLastIndex(e => {
    const ev = e                                                 ;
    return ev?.type === 'turn/start' && Number(ev.data?.turn) === turn;
  });
  for (let i = start + 1; i < events.length; ++i) {
    const ev = events[i]                                                           ;
    const data = ev?.data;
    if (start >= 0 && (ev?.type === 'turn/start' || ev?.type === 'turn/end')) break;
    if (ev?.type !== 'user/message' || !data) continue;
    if (data.turn == null ? start < 0 : Number(data.turn) !== turn) continue;
    const msg = data.message && typeof data.message === 'object' ? data.message : data;
    users.push({...msg, role:'user'});
  }
  return users;
}

export function followsTopic(text        , topic        ) {
  const clean = (s        ) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const key = clean(topic);
  const input = clean(text);
  if (key.length < 2 || input.length < 2) return false;
  if (input.includes(key)) return true;
  const words = new Set(Array.from({length: key.length-1}, (_,i) => key.slice(i,i+2)));
  const common = [...words].filter(w => input.includes(w)).length;
  return common >= 2 && common / words.size >= 0.45;
}

export function utcTime(iso        ) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
}


//# sourceURL=packages\core\src\turn-accounting.ts