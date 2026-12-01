import { createHash } from 'node:crypto';
import type { DeliveryOutcomeCode, VetoLayer } from '../../protocol/src/index.ts';
import type {
  CleanedGroupEvent,
  OutageWindowSpec,
  RawGroupLogEvent,
  StructuralOutageSegment,
} from './types.ts';

const SYSTEM_NOISE_RE =
  /^(?:\[?(?:图片|表情|动画表情|语音|视频|文件|转发聊天记录)\]?|.+?(?:撤回了一条消息|加入了本群|退出群聊|开启了全员禁言|拍了拍).*)$/;

const TASK_ANCHOR_RE = /(怎么|如何|攻略|配置|代码|报错|潜艇|飞机|防空|机制|数据|测试|修复|bug|build|error)/i;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const NUMERIC_ID_RE = /(?<!\d)\d{6,12}(?!\d)/g;

export interface CleanLogOptions {
  readonly salt: string;
  readonly botIdentifiers: readonly string[];
  readonly outageGapSec?: number;
  readonly outageWindows?: readonly OutageWindowSpec[];
}

export interface CleanLogResult {
  readonly cleanedEvents: readonly CleanedGroupEvent[];
  readonly structuralOutages: readonly StructuralOutageSegment[];
  readonly stats: {
    readonly rawCount: number;
    readonly droppedNoiseCount: number;
    readonly anonymizedUsersCount: number;
    readonly structuralMissingCount: number;
  };
}

function hashIdentifier(rawId: string, salt: string): string {
  return 'u_' + createHash('sha256').update(`${salt}|${rawId}`).digest('hex').slice(0, 10);
}

function outcomeToVetoLayer(code: DeliveryOutcomeCode): VetoLayer {
  switch (code) {
    case 'SM_QUOTA_EXHAUSTED':
      return 'quota_pool';
    case 'SM_RATE_LIMITED_429':
      return 'provider_rate_limit';
    case 'SM_HEALTH_CUTOFF':
      return 'health_cutoff';
    case 'SM_REFUSAL_IN_WEIGHT':
      return 'in_weight';
    case 'SM_REFUSAL_CLASSIFIER':
      return 'runtime_classifier';
    case 'SM_CIRCUIT_BREAKER':
      return 'circuit_breaker';
    case 'SM_UPSTREAM_OUTAGE':
      return 'upstream';
    case 'SM_STATUTORY_STOP':
      return 'statutory';
    default:
      return 'quota_pool';
  }
}

export function parseRawGroupLog(
  rawText: string,
  format: 'auto' | 'jsonl' | 'json' | 'text' = 'auto',
): RawGroupLogEvent[] {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return [];

  if (format === 'json' || (format === 'auto' && trimmed.startsWith('['))) {
    const arr = JSON.parse(trimmed) as RawGroupLogEvent[];
    return Array.isArray(arr) ? arr : [];
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  if (format === 'jsonl' || (format === 'auto' && lines[0].startsWith('{'))) {
    return lines.map((line) => JSON.parse(line) as RawGroupLogEvent);
  }

  // Plain-text fallback: "YYYY-MM-DD HH:MM:SS Speaker(ID): text" or "ISO Speaker: text"
  const out: RawGroupLogEvent[] = [];
  const lineRe =
    /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+([^\s(:：]+)(?:\(([^)]+)\))?[:：]\s*(.*)$/;
  for (const line of lines) {
    const m = lineRe.exec(line);
    if (!m) continue;
    const rawTs = m[1].includes('T') ? m[1] : m[1].replace(' ', 'T') + 'Z';
    const speakerName = m[2];
    const speakerId = m[3] ?? speakerName;
    out.push({
      ts: rawTs,
      speakerId,
      speakerName,
      text: m[4],
    });
  }
  return out;
}

function scrubTextPii(
  text: string,
  nameMap: Map<string, string>,
  botSet: Set<string>,
  salt: string,
): string {
  let out = text
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(PHONE_RE, '[REDACTED_PHONE]')
    .replace(NUMERIC_ID_RE, (digits) => `[ID_${hashIdentifier(digits, salt)}]`);

  // Replace @Name mentions safely
  out = out.replace(/@([A-Za-z0-9_\u4e00-\u9fff-]{1,24})/g, (_full, target: string) => {
    if (botSet.has(target.toLowerCase())) {
      return '@Bot';
    }
    const existing = nameMap.get(target) ?? hashIdentifier(target, salt);
    nameMap.set(target, existing);
    return `@${existing}`;
  });
  return out;
}

export function cleanAndAnonymizeGroupLog(
  rawEvents: readonly RawGroupLogEvent[],
  opts: CleanLogOptions,
): CleanLogResult {
  const outageGapSec = opts.outageGapSec ?? 600;
  const botSet = new Set(opts.botIdentifiers.map((b) => b.toLowerCase()));
  const windows = (opts.outageWindows ?? []).map((w) => ({
    startMs: Date.parse(w.startIso),
    endMs: Date.parse(w.endIso),
    outcomeCode: w.outcomeCode,
  }));

  const sorted = [...rawEvents].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const userHashes = new Map<string, string>();
  const nameToHash = new Map<string, string>();

  for (const ev of sorted) {
    if (ev.isBot || botSet.has(ev.speakerId.toLowerCase())) continue;
    if (!userHashes.has(ev.speakerId)) {
      userHashes.set(ev.speakerId, hashIdentifier(ev.speakerId, opts.salt));
    }
    if (ev.speakerName && !nameToHash.has(ev.speakerName)) {
      nameToHash.set(ev.speakerName, userHashes.get(ev.speakerId)!);
    }
  }

  const cleanedEvents: CleanedGroupEvent[] = [];
  const structuralOutages: StructuralOutageSegment[] = [];
  let droppedNoiseCount = 0;
  let pendingAddressedAtMs: number | null = null;
  let pendingAddressedSpeaker: string | null = null;

  for (let i = 0; i < sorted.length; i += 1) {
    const ev = sorted[i];
    const tsMs = Date.parse(ev.ts);
    const isBot = Boolean(ev.isBot || botSet.has(ev.speakerId.toLowerCase()));
    const text = String(ev.text ?? '').trim();

    if (ev.eventKind === 'outage_error' || (ev.outcomeCode && ev.outcomeCode.startsWith('SM_'))) {
      const code: DeliveryOutcomeCode =
        ev.outcomeCode && ev.outcomeCode.startsWith('SM_')
          ? ev.outcomeCode
          : 'SM_UPSTREAM_OUTAGE';
      structuralOutages.push({
        obsId: `sm_log_${i}`,
        atIso: ev.ts,
        atMs: tsMs,
        outcomeCode: code,
        vetoLayer: outcomeToVetoLayer(code),
        gapSec: 0,
        reason: 'explicit_outage_event',
        triggerSpeakerHash: isBot ? null : (userHashes.get(ev.speakerId) ?? null),
      });
      pendingAddressedAtMs = null;
      continue;
    }

    const activeWin = windows.find((w) => tsMs >= w.startMs && tsMs <= w.endMs);
    if (activeWin) {
      structuralOutages.push({
        obsId: `sm_win_${i}`,
        atIso: ev.ts,
        atMs: tsMs,
        outcomeCode: activeWin.outcomeCode,
        vetoLayer: outcomeToVetoLayer(activeWin.outcomeCode),
        gapSec: Math.round((tsMs - activeWin.startMs) / 1000),
        reason: 'configured_outage_window',
        triggerSpeakerHash: isBot ? null : (userHashes.get(ev.speakerId) ?? null),
      });
    }

    if (
      !text ||
      ev.eventKind === 'system_notice' ||
      ev.eventKind === 'command' ||
      text.startsWith('/') ||
      text.startsWith('!') ||
      SYSTEM_NOISE_RE.test(text)
    ) {
      droppedNoiseCount += 1;
      continue;
    }

    const speakerHash = isBot
      ? 'bot_self'
      : (userHashes.get(ev.speakerId) ?? hashIdentifier(ev.speakerId, opts.salt));

    const mentionsBot =
      Boolean(ev.mentionsBot) ||
      Array.from(botSet).some((id) => text.toLowerCase().includes(`@${id}`) || text.toLowerCase().includes(id));

    if (!isBot && (mentionsBot || ev.replyToBot)) {
      if (pendingAddressedAtMs !== null && (tsMs - pendingAddressedAtMs) / 1000 >= outageGapSec) {
        structuralOutages.push({
          obsId: `sm_gap_${i}`,
          atIso: new Date(pendingAddressedAtMs).toISOString(),
          atMs: pendingAddressedAtMs,
          outcomeCode: 'SM_UPSTREAM_OUTAGE',
          vetoLayer: 'upstream',
          gapSec: Math.round((tsMs - pendingAddressedAtMs) / 1000),
          reason: 'unanswered_addressed_gap',
          triggerSpeakerHash: pendingAddressedSpeaker,
        });
      }
      pendingAddressedAtMs = tsMs;
      pendingAddressedSpeaker = speakerHash;
    } else if (isBot) {
      pendingAddressedAtMs = null;
      pendingAddressedSpeaker = null;
    }

    const scrubbed = scrubTextPii(text, nameToHash, botSet, opts.salt);
    cleanedEvents.push({
      seq: cleanedEvents.length + 1,
      ts: ev.ts,
      tsMs,
      speakerHash,
      isBot,
      text: scrubbed,
      mentionsBot,
      replyToBot: Boolean(ev.replyToBot),
      hasTaskAnchor: TASK_ANCHOR_RE.test(scrubbed),
    });
  }

  return {
    cleanedEvents,
    structuralOutages,
    stats: {
      rawCount: sorted.length,
      droppedNoiseCount,
      anonymizedUsersCount: userHashes.size,
      structuralMissingCount: structuralOutages.length,
    },
  };
}
