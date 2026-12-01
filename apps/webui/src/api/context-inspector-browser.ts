/**
 * Browser-native port of packages/core/src/context-inspector.ts
 * Performs deterministic single-pass fold over DSH `.jsonl` session events
 * directly in the browser without Node.js `crypto` or `fs` dependencies.
 */

import type {
  BucketSummary,
  CompactionRecordView,
  ContextBucketKey,
  ContextBudgetReport,
} from '../types/protocol';

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const nonCjkCount = text.length - cjkCount;
  return Math.ceil(cjkCount / 1.6 + nonCjkCount / 4.0);
}

// Pure synchronous SHA-256 implementation for browser prefix integrity hashing
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (n: number, x: number): number => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function splitSystemPromptL0(
  systemText: string,
  expectedL0Text?: string | null,
): { readonly l0Text: string; readonly otherText: string } {
  if (!systemText) return { l0Text: '', otherText: '' };

  if (expectedL0Text && expectedL0Text.trim().length > 0) {
    const idx = systemText.indexOf(expectedL0Text);
    if (idx >= 0) {
      return {
        l0Text: expectedL0Text,
        otherText: `${systemText.slice(0, idx)}\n${systemText.slice(idx + expectedL0Text.length)}`.trim(),
      };
    }
  }

  const markerStart = systemText.indexOf('# Companion Core Persona');
  const altStart = markerStart >= 0 ? markerStart : systemText.indexOf('[L0_FROZEN_CORE]');
  if (altStart >= 0) {
    const endMarker = systemText.indexOf('<!-- /companion-l0 -->', altStart);
    if (endMarker >= 0) {
      const endPos = endMarker + '<!-- /companion-l0 -->'.length;
      return {
        l0Text: systemText.slice(altStart, endPos),
        otherText: `${systemText.slice(0, altStart)}\n${systemText.slice(endPos)}`.trim(),
      };
    }
    const tail = systemText.slice(altStart);
    const nextSection = tail.search(/\n(?=# (?!Companion Core Persona)|<instructions>|<available_skills>)/);
    if (nextSection > 0) {
      return {
        l0Text: tail.slice(0, nextSection).trim(),
        otherText: `${systemText.slice(0, altStart)}\n${tail.slice(nextSection)}`.trim(),
      };
    }
    return {
      l0Text: tail.trim(),
      otherText: systemText.slice(0, altStart).trim(),
    };
  }

  return { l0Text: '', otherText: systemText };
}

function extractUserText(data: Record<string, unknown>): string {
  const content = data.content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string') return b.text;
      return JSON.stringify(b);
    })
    .join('\n');
}

function measureAssistantBlocks(data: Record<string, unknown>) {
  const msg = data.message && typeof data.message === 'object' ? (data.message as Record<string, unknown>) : data;
  const content = Array.isArray(msg.content) ? msg.content : [];
  let answerText = '';
  let reasoningText = '';
  let toolCallText = '';
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    if (b.type === 'text' && typeof b.text === 'string') answerText += b.text;
    else if (b.type === 'reasoning' && typeof b.text === 'string') reasoningText += b.text;
    else if (b.type === 'tool-call') toolCallText += `${String(b.name ?? '')}${JSON.stringify(b.arguments ?? {})}`;
  }
  return {
    answerChars: answerText.length,
    answerTokens: estimateTokens(answerText),
    reasoningChars: reasoningText.length,
    reasoningTokens: estimateTokens(reasoningText),
    toolCallChars: toolCallText.length,
    toolCallTokens: estimateTokens(toolCallText),
  };
}

function measureToolResultText(data: Record<string, unknown>): string {
  const msg = data.message && typeof data.message === 'object' ? (data.message as Record<string, unknown>) : data;
  const content = Array.isArray(msg.content) ? msg.content : [];
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const b = block as Record<string, unknown>;
      if (b.type === 'tool-result' && Array.isArray(b.content)) {
        return b.content
          .map((inner) =>
            inner && typeof inner === 'object' && typeof (inner as Record<string, unknown>).text === 'string'
              ? String((inner as Record<string, unknown>).text)
              : JSON.stringify(inner),
          )
          .join('\n');
      }
      if (b.type === 'text' && typeof b.text === 'string') return b.text;
      return JSON.stringify(b);
    })
    .join('\n');
}

function classifyUserMessageBucket(
  data: Record<string, unknown>,
  text: string,
): 'l1StateShift' | 'l3Cue' | 'episodeDigest' | 'otherInjected' | 'user' {
  const trimmed = text.trim();
  const source = data.source && typeof data.source === 'object' ? (data.source as Record<string, unknown>) : undefined;
  const sourceKind = typeof source?.kind === 'string' ? source.kind : 'user';
  if (trimmed.startsWith('<state-shift')) return 'l1StateShift';
  if (trimmed.startsWith('<cue')) return 'l3Cue';
  if (trimmed.startsWith('[Episode digest') || sourceKind === 'compact-checkpoint') return 'episodeDigest';
  if (sourceKind === 'plugin' || sourceKind === 'runtime-context' || trimmed === '[expired turn cue]') {
    return 'otherInjected';
  }
  return 'user';
}

interface NodeTokenMeasure {
  readonly seq: number;
  readonly totalTokens: number;
  readonly parts: ReadonlyArray<{ readonly bucket: ContextBucketKey; readonly chars: number; readonly tokens: number }>;
}

function measureSurfaceEvent(ev: Record<string, unknown>): NodeTokenMeasure {
  const seq = Number(ev.seq ?? 0);
  const type = String(ev.type ?? '');
  const data = ev.data && typeof ev.data === 'object' ? (ev.data as Record<string, unknown>) : {};

  if (type === 'user/message') {
    const text = extractUserText(data);
    const bucket = classifyUserMessageBucket(data, text);
    const tokens = estimateTokens(text);
    return { seq, totalTokens: tokens, parts: [{ bucket, chars: text.length, tokens }] };
  }

  if (type === 'assistant/message') {
    const m = measureAssistantBlocks(data);
    const parts: Array<{ readonly bucket: ContextBucketKey; readonly chars: number; readonly tokens: number }> = [];
    if (m.answerChars > 0) parts.push({ bucket: 'assistantAnswer', chars: m.answerChars, tokens: m.answerTokens });
    if (m.reasoningChars > 0) parts.push({ bucket: 'assistantReasoning', chars: m.reasoningChars, tokens: m.reasoningTokens });
    if (m.toolCallChars > 0) parts.push({ bucket: 'assistantToolCall', chars: m.toolCallChars, tokens: m.toolCallTokens });
    return { seq, totalTokens: m.answerTokens + m.reasoningTokens + m.toolCallTokens, parts };
  }

  if (type === 'tool/result') {
    const text = measureToolResultText(data);
    const tokens = estimateTokens(text);
    return { seq, totalTokens: tokens, parts: [{ bucket: 'toolResult', chars: text.length, tokens }] };
  }

  return { seq, totalTokens: 0, parts: [] };
}

function emptyBucket(): { chars: number; tokens: number; count: number } {
  return { chars: 0, tokens: 0, count: 0 };
}

export function inspectSessionEventsBrowser(
  events: readonly unknown[],
  opts: { readonly sessionId?: string | null; readonly expectedL0Text?: string | null } = {},
): ContextBudgetReport {
  const surfaceSeqs: number[] = [];
  const measuredBySeq = new Map<number, NodeTokenMeasure>();
  const archivedSeqs = new Set<number>();
  const compactions: CompactionRecordView[] = [];

  let requestCount = 0;
  let latestSystemText = '';
  let latestTools: Array<Record<string, unknown>> = [];
  let firstL0Hash: string | null = null;
  let latestL0Hash: string | null = null;
  const l0PrefixBreakSeqs: number[] = [];

  let reportedSteps = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;

  for (const raw of events) {
    if (!raw || typeof raw !== 'object') continue;
    const ev = raw as Record<string, unknown>;
    const type = String(ev.type ?? '');
    const seq = Number(ev.seq ?? 0);
    const data = ev.data && typeof ev.data === 'object' ? (ev.data as Record<string, unknown>) : {};

    if (type === 'request/header') {
      requestCount += 1;
      const header = data.header && typeof data.header === 'object' ? (data.header as Record<string, unknown>) : {};
      latestSystemText = typeof header.system === 'string' ? header.system : '';
      latestTools = Array.isArray(header.tools)
        ? header.tools.filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object')
        : [];
      const { l0Text } = splitSystemPromptL0(latestSystemText, opts.expectedL0Text);
      const l0Hash = l0Text ? sha256HexSync(l0Text) : null;
      if (firstL0Hash === null && l0Hash !== null) firstL0Hash = l0Hash;
      else if (firstL0Hash !== null && l0Hash !== firstL0Hash) l0PrefixBreakSeqs.push(seq);
      latestL0Hash = l0Hash;
      continue;
    }

    if (type === 'assistant/message') {
      const usage = data.usage && typeof data.usage === 'object' ? (data.usage as Record<string, unknown>) : null;
      if (usage) {
        reportedSteps += 1;
        inputTokens += Number(usage.inputTokens ?? usage.input ?? 0);
        cacheReadTokens += Number(usage.cacheReadTokens ?? usage.cacheRead ?? 0);
        cacheWriteTokens += Number(usage.cacheWriteTokens ?? usage.cacheWrite ?? 0);
        outputTokens += Number(usage.outputTokens ?? usage.output ?? 0);
        reasoningTokens += Number(usage.reasoningTokens ?? usage.reasoning ?? 0);
      }
    }

    if (type === 'user/message' || type === 'assistant/message' || type === 'tool/result') {
      const surfaceOp = ev.surfaceOp;
      const measured = measureSurfaceEvent(ev);
      measuredBySeq.set(seq, measured);

      if (surfaceOp === 'append' || surfaceOp === undefined) {
        surfaceSeqs.push(seq);
      } else if (
        typeof surfaceOp === 'object' &&
        surfaceOp !== null &&
        (surfaceOp as Record<string, unknown>).op === 'replace'
      ) {
        const opObj = surfaceOp as Record<string, unknown>;
        const start = Number(opObj.start ?? opObj.startSeq ?? -1);
        const end = Number(opObj.end ?? opObj.endSeq ?? -1);
        const startIdx = surfaceSeqs.indexOf(start);
        const endIdx = surfaceSeqs.indexOf(end);
        if (startIdx >= 0 && endIdx >= startIdx) {
          const shadowed = surfaceSeqs.splice(startIdx, endIdx - startIdx + 1, seq);
          let shadowedTokens = 0;
          for (const s of shadowed) {
            archivedSeqs.add(s);
            shadowedTokens += measuredBySeq.get(s)?.totalTokens ?? 0;
          }
          const userText = type === 'user/message' ? extractUserText(data).trim() : '';
          const kind: CompactionRecordView['kind'] = userText.startsWith('[Episode digest')
            ? 'episode_digest'
            : userText === '[expired turn cue]'
              ? 'cue_cleanup'
              : (data.source as Record<string, unknown> | undefined)?.kind === 'compact-checkpoint'
                ? 'compact_checkpoint'
                : 'surface_replace';
          compactions.push({
            seq,
            startSeq: start,
            endSeq: end,
            shadowedCount: shadowed.length,
            shadowedTokens,
            replacementTokens: measured.totalTokens,
            netTokensSaved: Math.max(0, shadowedTokens - measured.totalTokens),
            kind,
          });
        } else {
          surfaceSeqs.push(seq);
        }
      }
    }
  }

  const buckets: Record<ContextBucketKey, { chars: number; tokens: number; count: number }> = {
    frozenL0: emptyBucket(),
    otherSystem: emptyBucket(),
    toolSchemas: emptyBucket(),
    l1StateShift: emptyBucket(),
    l3Cue: emptyBucket(),
    episodeDigest: emptyBucket(),
    otherInjected: emptyBucket(),
    user: emptyBucket(),
    assistantAnswer: emptyBucket(),
    assistantReasoning: emptyBucket(),
    assistantToolCall: emptyBucket(),
    toolResult: emptyBucket(),
  };

  const { l0Text, otherText } = splitSystemPromptL0(latestSystemText, opts.expectedL0Text);
  if (l0Text) buckets.frozenL0 = { chars: l0Text.length, tokens: estimateTokens(l0Text), count: 1 };
  if (otherText) buckets.otherSystem = { chars: otherText.length, tokens: estimateTokens(otherText), count: 1 };

  const toolNames: string[] = [];
  if (latestTools.length > 0) {
    let toolsChars = 0;
    let toolsTokens = 0;
    for (const tool of latestTools) {
      if (typeof tool.name === 'string') toolNames.push(tool.name);
      const serialized = JSON.stringify(tool);
      toolsChars += serialized.length;
      toolsTokens += estimateTokens(serialized);
    }
    buckets.toolSchemas = { chars: toolsChars, tokens: toolsTokens, count: latestTools.length };
  }

  for (const seq of surfaceSeqs) {
    const m = measuredBySeq.get(seq);
    if (!m) continue;
    for (const part of m.parts) {
      buckets[part.bucket].chars += part.chars;
      buckets[part.bucket].tokens += part.tokens;
      buckets[part.bucket].count += 1;
    }
  }

  let archivedTokens = 0;
  for (const seq of archivedSeqs) {
    archivedTokens += measuredBySeq.get(seq)?.totalTokens ?? 0;
  }

  const systemTokens = buckets.frozenL0.tokens + buckets.otherSystem.tokens;
  const toolsTokens = buckets.toolSchemas.tokens;
  const injectedTokens =
    buckets.l1StateShift.tokens +
    buckets.l3Cue.tokens +
    buckets.episodeDigest.tokens +
    buckets.otherInjected.tokens;
  const conversationTokens =
    buckets.user.tokens +
    buckets.assistantAnswer.tokens +
    buckets.assistantReasoning.tokens +
    buckets.assistantToolCall.tokens +
    buckets.toolResult.tokens;
  const activeContextTokens = systemTokens + toolsTokens + injectedTokens + conversationTokens;
  const tokensReclaimedByCompaction = compactions.reduce((acc, c) => acc + c.netTokensSaved, 0);

  const totalPromptSeen = inputTokens + cacheReadTokens;
  const cacheHitRatio = totalPromptSeen > 0 ? Number((cacheReadTokens / totalPromptSeen).toFixed(4)) : null;

  return {
    sessionId: opts.sessionId ?? null,
    totalEvents: events.length,
    requestCount,
    activeSurfaceNodes: surfaceSeqs.length,
    archivedNodes: archivedSeqs.size,
    l0PrefixHash: latestL0Hash,
    l0PrefixStable: l0PrefixBreakSeqs.length === 0,
    l0PrefixBreakSeqs,
    toolCount: latestTools.length,
    toolNames,
    buckets: buckets as Readonly<Record<ContextBucketKey, BucketSummary>>,
    totals: {
      systemTokens,
      toolsTokens,
      injectedTokens,
      conversationTokens,
      activeContextTokens,
      archivedTokens,
      tokensReclaimedByCompaction,
    },
    compactions,
    providerUsage: {
      reportedSteps,
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
      reasoningTokens,
      cacheHitRatio,
    },
  };
}
