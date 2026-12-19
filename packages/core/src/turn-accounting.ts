import { cacheUsage } from './rsi-observer.ts';

const token = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;

// DSH reports completed steps on assistant/message. Some older providers put
// usage only on the last attempt. Match by step so retries cannot double count.
export function completedUsage(events: readonly unknown[], turn: number) {
  type Counts = { outputTokens?: number; reasoningTokens?: number; promptTokens?: number; cacheReadTokens?: number };
  const reported = new Map<number, Counts>();
  const attempts = new Map<number, Counts>();
  const completed = new Set<number>();
  for (const evt of events) {
    const { type, data: d } = (evt ?? {}) as any;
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
  const sum = (k: keyof Counts) => counts.length && counts.every(c => c[k] != null)
    ? counts.reduce((a,b) => a + b[k]!, 0) : undefined;
  const outputTokens = sum('outputTokens');
  // A known subtotal is a lower bound, never a hit-rate numerator.
  const measured = counts.filter(c => c.cacheReadTokens != null);
  const cacheCoverage = measured.length > 0 && measured.length < counts.length
    ? { steps: counts.length, measured: measured.length,
        knownReadTokens: measured.reduce((n,c)=>n+c.cacheReadTokens!,0) }
    : undefined;
  return { promptTokens:sum('promptTokens'), cacheReadTokens:sum('cacheReadTokens'),
    ...(cacheCoverage ? { cacheCoverage } : {}),
    outputTokens, reasoningTokens:sum('reasoningTokens'),
    usageSource: outputTokens != null ? 'provider_report' as const : 'estimated' as const };
}

// DSH may store turn boundaries separately from a user event. Never let an
// older turn take away the current speaker's attribution.
export function turnUserEvents(events: readonly unknown[], turn: number) {
  const users: unknown[] = [];
  if (turn < 0) return users;
  const start = events.findLastIndex(e => {
    const ev = e as { type?:string; data?:{turn?:number} } | null;
    return ev?.type === 'turn/start' && Number(ev.data?.turn) === turn;
  });
  for (let i = start + 1; i < events.length; ++i) {
    const ev = events[i] as { type?: string; data?: Record<string,unknown> } | null;
    const data = ev?.data;
    if (start >= 0 && (ev?.type === 'turn/start' || ev?.type === 'turn/end')) break;
    if (ev?.type !== 'user/message' || !data) continue;
    if (data.turn == null ? start < 0 : Number(data.turn) !== turn) continue;
    const msg = data.message && typeof data.message === 'object' ? data.message : data;
    users.push({...msg, role:'user'});
  }
  return users;
}

export function followsTopic(text: string, topic: string) {
  const clean = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const key = clean(topic);
  const input = clean(text);
  if (key.length < 2 || input.length < 2) return false;
  if (input.includes(key)) return true;
  const words = new Set(Array.from({length: key.length-1}, (_,i) => key.slice(i,i+2)));
  const common = [...words].filter(w => input.includes(w)).length;
  return common >= 2 && common / words.size >= 0.45;
}

export function utcTime(iso: string) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
}
