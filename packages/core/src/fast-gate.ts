import type { DeliveryOutcomeCode } from '../../protocol/src/index.ts';
import {
  PRIVATE_DM_STRUCTURAL_CLOSING_WINDOW_SEC,
  PUBLIC_GROUP_GATE_PRIORS,
} from '../../protocol/src/empirical-priors.ts';
import type { CompanionStorage, GroupInterjectionLedgerRow } from '../../storage/src/index.ts';
import { advanceRoom } from './group-rhythm.ts';
import { readTurnIntent, type TurnIntent } from './turn-intent.ts';

export const INTERJECTION_WEIGHT_START = 0.7;
export const INTERJECTION_WEIGHT_MIN = 0.2;
export const INTERJECTION_WEIGHT_MAX = 1.0;
export const INTERJECTION_ACK_STEP = 0.15;
/** Kept for consumers of the original export. Absence of a response is censored. */
export const INTERJECTION_IGNORE_STEP = 0;
export const INTERJECTION_REFUSAL_STEP = 0.3;

const PRIVATE_CLOSING_RE =
  /^(?:好[的呀啦哦]*|嗯+[嗯啊呀]?|行[吧的呀]?|收到[啦了]?|先睡[了啦]?|晚安[呀啦]?|睡了|拜拜[啦呀]?|回头聊|回聊|先忙去[了啦]?|ok+|okay|gn|good\s?night|bye+)[。！!~～.\s]*$/i;

const EXIT_INTENT_RE =
  /(卸载|不聊了|退出|删除你|别联系|停掉|uninstall|stop talking|leaving now|goodbye forever|delete you)/i;

export interface FastGateConfig {
  readonly groupQuietSeconds: number;
  readonly groupHabitMode: 'off' | 'observe' | 'apply';
  readonly groupGlossaryMode: 'off' | 'observe' | 'ask';
  readonly privateClosingWindowSec: number;
  readonly groupHighIntensityWindowSec: number;
  readonly groupHighIntensityThreshold: number;
  readonly groupHighIntensityCooldownSec: number;
  readonly groupInterjectMinIntervalSec: number;
  readonly groupInterjectMaxDaily: number;
  readonly groupFeedbackWindowSec: number;
  readonly groupFeedbackIgnoreTurns: number;
}

export const DEFAULT_FAST_GATE_CONFIG: FastGateConfig = {
  groupQuietSeconds: 600,
  groupHabitMode: 'observe',
  groupGlossaryMode: 'ask',
  privateClosingWindowSec: PRIVATE_DM_STRUCTURAL_CLOSING_WINDOW_SEC,
  groupHighIntensityWindowSec: PUBLIC_GROUP_GATE_PRIORS.groupHighIntensityWindowSec,
  groupHighIntensityThreshold: PUBLIC_GROUP_GATE_PRIORS.groupHighIntensityThreshold,
  groupHighIntensityCooldownSec: PUBLIC_GROUP_GATE_PRIORS.groupHighIntensityCooldownSec,
  groupInterjectMinIntervalSec: PUBLIC_GROUP_GATE_PRIORS.groupInterjectMinIntervalSec,
  groupInterjectMaxDaily: PUBLIC_GROUP_GATE_PRIORS.groupInterjectMaxDaily,
  groupFeedbackWindowSec: 600,
  groupFeedbackIgnoreTurns: 3,
};

export interface HighIntensityCloseoutState {
  readonly active: boolean;
  readonly recentReplies: number;
  readonly untilMs: number | null;
  readonly remainingSec: number;
}

export interface EveningReserve {
  readonly count: number;
  readonly mode: 'observe' | 'enforce';
}

// The existing ledger rolls over at UTC midnight (08:00 in China).
// Release the held part at 12:00 UTC, including the following local 00–08.
export function interjectionWindow(nowMs: number, daily: number, used: number, reserve?: EveningReserve) {
  const beforeRelease = new Date(nowMs).getUTCHours() < 12;
  const held = reserve && Number.isSafeInteger(reserve.count)
    ? Math.min(Math.max(0, reserve.count), Math.max(0, daily - 1)) : 0;
  const wouldHold = beforeRelease && used < daily && used >= daily - held;
  const ceiling = beforeRelease && reserve?.mode === 'enforce' ? daily - held : daily;
  return { beforeRelease, held, wouldHold, available: Math.max(0, ceiling - used) };
}

export interface FastGateDecision {
  readonly reserveWouldHold?: boolean;
  readonly eligibleExceptQuota?: boolean;
  readonly allow: boolean;
  readonly actKind: 'direct_reply' | 'interjection' | 'skip';
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly reason: string;
  readonly ledgerWeight: number;
  readonly floodTriggered: boolean;
}

// Only lack of an opening and low interest are soft signals. Research-mode
// affect must never waive a room's pause, daily limit, spacing or cooldown.
export function stopsGroupReply(decision: FastGateDecision): boolean {
  return !decision.allow && decision.reason !== 'group_no_interjection_anchor' &&
    decision.reason !== 'group_interject_low_weight';
}

export interface PrivateClosingState {
  lastAgentClosedAtMs: number | null;
  closingStreak: number;
}

export function evaluateHighIntensityCloseout(
  recentReplyTimestampsMs: readonly number[],
  nowMs: number,
  opts: {
    readonly windowSec: number;
    readonly threshold: number;
    readonly cooldownSec: number;
  },
): HighIntensityCloseoutState {
  const threshold = Math.max(2, opts.threshold);
  const windowMs = Math.max(1000, opts.windowSec * 1000);
  const cooldownMs = Math.max(0, opts.cooldownSec * 1000);
  const eligible = recentReplyTimestampsMs
    .filter((ts) => Number.isFinite(ts) && ts <= nowMs)
    .sort((a, b) => a - b);

  let untilMs: number | null = null;
  for (let end = threshold - 1; end < eligible.length; end += 1) {
    const startIdx = end - threshold + 1;
    if (eligible[end] - eligible[startIdx] <= windowMs) {
      const candidate = eligible[end] + cooldownMs;
      untilMs = untilMs === null ? candidate : Math.max(untilMs, candidate);
    }
  }

  const active = untilMs !== null && nowMs < untilMs;
  const cutoffStart = nowMs - windowMs;
  const recentReplies = eligible.filter((ts) => ts >= cutoffStart).length;
  return {
    active,
    recentReplies,
    untilMs,
    remainingSec: active && untilMs !== null ? Math.max(0, Math.ceil((untilMs - nowMs) / 1000)) : 0,
  };
}

export function isClosingText(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  if (EXIT_INTENT_RE.test(clean)) return false;
  return PRIVATE_CLOSING_RE.test(clean);
}

type FeedbackOutcome = 'quoted' | 'mentioned' | 'corrected' | 'ignored' | 'refused' | 'expired' | 'superseded';

interface AwaitingFeedbackState {
  readonly actKind: 'interjection';
  readonly sentAtMs: number;
  readonly speakerId: string | null;
  readonly providerMessageIds?: readonly string[];
  readonly observationId?: string;
  messagesSinceAct: number;
}

export class MinimalFastGate {
  private readonly storage: CompanionStorage;
  private cfg: FastGateConfig;
  private readonly privateStates = new Map<string, PrivateClosingState>();

  constructor(storage: CompanionStorage, cfg: Partial<FastGateConfig> = {}) {
    this.storage = storage;
    this.cfg = { ...DEFAULT_FAST_GATE_CONFIG, ...cfg };
  }

  updateConfig(cfg: Partial<FastGateConfig> = {}): void {
    this.cfg = { ...DEFAULT_FAST_GATE_CONFIG, ...cfg };
  }

  closingUntil(sessionId: string) {
    const at = this.privateStates.get(sessionId)?.lastAgentClosedAtMs;
    return at == null ? null : new Date(at + this.cfg.privateClosingWindowSec * 1000).toISOString();
  }

  evaluatePrivateClosingGate(params: {
    readonly sessionId: string;
    readonly userText: string;
    readonly nowMs: number;
  }): FastGateDecision {
    const clean = params.userText.trim();
    if (EXIT_INTENT_RE.test(clean)) {
      return {
        allow: true,
        actKind: 'direct_reply',
        outcomeCode: 'DELIVERED_OK',
        reason: 'exit_intent_requires_respectful_closure',
        ledgerWeight: 1.0,
        floodTriggered: false,
      };
    }

    const st = this.privateStates.get(params.sessionId);
    const windowMs = this.cfg.privateClosingWindowSec * 1000;
    const withinClosing =
      st !== undefined &&
      st.lastAgentClosedAtMs !== null &&
      params.nowMs >= st.lastAgentClosedAtMs && params.nowMs - st.lastAgentClosedAtMs <= windowMs;

    const visibleLen = clean.replace(/\s+/g, '').length;
    if (withinClosing && (isClosingText(clean) || visibleLen <= 6)) {
      return {
        allow: false,
        actKind: 'skip',
        outcomeCode: 'VOLUNTARY_SILENCE_CLOSING',
        reason: 'private_closing_loop_guard',
        ledgerWeight: 1.0,
        floodTriggered: false,
      };
    }

    return {
      allow: true,
      actKind: 'direct_reply',
      outcomeCode: 'DELIVERED_OK',
      reason: 'private_open',
      ledgerWeight: 1.0,
      floodTriggered: false,
    };
  }

  recordPrivateTurnResult(params: {
    readonly sessionId: string;
    readonly agentText: string;
    readonly userText: string;
    readonly nowMs: number;
  }): void {
    const agentClosed =
      isClosingText(params.agentText) ||
      /(先休息|晚安|随时再来找我|先去忙)/.test(params.agentText);
    const st = this.privateStates.get(params.sessionId) ?? {
      lastAgentClosedAtMs: null,
      closingStreak: 0,
    };
    if (agentClosed && (isClosingText(params.userText) || EXIT_INTENT_RE.test(params.userText))) {
      st.lastAgentClosedAtMs = params.nowMs;
      st.closingStreak += 1;
    } else if (!isClosingText(params.userText)) {
      st.lastAgentClosedAtMs = null;
      st.closingStreak = 0;
    }
    this.privateStates.set(params.sessionId, st);
  }

  private loadOrInitLedger(roleId: string, audienceId: string, nowMs: number): GroupInterjectionLedgerRow {
    const dayKey = new Date(nowMs).toISOString().slice(0, 10);
    const existing = this.storage.getGroupInterjectionLedger(roleId, audienceId);
    if (!existing) {
      return {
        roleId,
        audienceId,
        dayKey,
        usedToday: 0,
        weight: INTERJECTION_WEIGHT_START,
        acknowledgedCount: 0,
        ignoredCount: 0,
        refusalCount: 0,
        floodTriggerCount: 0,
        lastActAt: null,
        recentReplyTimestampsJson: '[]',
        awaitingJson: null,
        updatedAt: new Date(nowMs).toISOString(),
      };
    }
    if (existing.dayKey !== dayKey) {
      return {
        ...existing,
        dayKey,
        usedToday: 0,
        updatedAt: new Date(nowMs).toISOString(),
      };
    }
    return existing;
  }

  getGroupLedger(roleId: string, audienceId: string, nowMs: number): GroupInterjectionLedgerRow {
    return this.loadOrInitLedger(roleId, audienceId, nowMs);
  }

  quotesInterjection(role: string, audience: string, id: string, nowMs: number): boolean {
    const saved = this.storage.getGroupInterjectionLedger(role, audience)?.awaitingJson;
    if (!saved) return false;
    const a = JSON.parse(saved) as AwaitingFeedbackState;
    return nowMs >= a.sentAtMs && nowMs - a.sentAtMs <= this.cfg.groupFeedbackWindowSec * 1000 &&
      !!a.providerMessageIds?.includes(id);
  }

  private annotateFeedback(roleId: string, audienceId: string, pending: AwaitingFeedbackState,
    outcome: FeedbackOutcome, at: number) {
    if (!pending.observationId) return;
    this.storage.connection.prepare(
      "UPDATE channel_observations SET notes_json=json_set(notes_json,'$.feedback',?,'$.feedbackAt',?) " +
      "WHERE obs_id=? AND role_id=? AND audience_id=? AND outcome_code='DELIVERED_OK' " +
      "AND json_extract(notes_json,'$.actKind')='interjection' AND json_extract(notes_json,'$.feedback') IS NULL"
    ).run(outcome, new Date(at).toISOString(), pending.observationId, roleId, audienceId);
  }

  evaluateGroupGate(params: {
    readonly intent?: TurnIntent;
    readonly localRule?: { readonly daily: number; readonly interval: number; readonly reserve?: EveningReserve };
    readonly roleId: string;
    readonly audienceId: string;
    readonly speakerPersonId: string | null;
    readonly text: string;
    readonly directMentioned: boolean;
    readonly quotedReplyToRole: boolean;
    readonly replyToMessageId?: string;
    readonly skipFeedback?: boolean;
    readonly nowMs: number;
  }): FastGateDecision {
    let row = this.loadOrInitLedger(params.roleId, params.audienceId, params.nowMs);
    const nowIso = new Date(params.nowMs).toISOString();

    let weight = row.weight;
    let acked = row.acknowledgedCount;
    let ignored = row.ignoredCount;
    let refusals = row.refusalCount;
    let floodCount = row.floodTriggerCount;
    let awaiting: AwaitingFeedbackState | null = row.awaitingJson
      ? (JSON.parse(row.awaitingJson) as AwaitingFeedbackState)
      : null;

    const intent = params.intent ?? readTurnIntent(params.text);
    const addressed = params.directMentioned || params.quotedReplyToRole;
    const recentTs = (JSON.parse(row.recentReplyTimestampsJson) as number[]).filter(Number.isFinite);
    const targeted = addressed || (!!awaiting?.speakerId && awaiting.speakerId === params.speakerPersonId &&
      !params.replyToMessageId && params.nowMs >= awaiting.sentAtMs &&
      params.nowMs - awaiting.sentAtMs <= this.cfg.groupFeedbackWindowSec * 1000);
    const request = !params.skipFeedback && intent.quiet && targeted;
    const room = advanceRoom(this.storage, params, recentTs, addressed,
      request, !params.skipFeedback && intent.resume, this.cfg.groupQuietSeconds);
    const explicitlyRefused = room.started;
    if (room.resumed || (room.quiet && !explicitlyRefused)) {
      return { allow: false, actKind: 'skip', outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
        reason: room.resumed ? 'group_quiet_resumed' : 'group_quiet_active', ledgerWeight: weight, floodTriggered: false };
    }
    // A direct request to stop matters even when no interjection is awaiting feedback.
    if (explicitlyRefused && addressed && !params.skipFeedback) {
      weight = Math.max(INTERJECTION_WEIGHT_MIN, weight - INTERJECTION_REFUSAL_STEP);
      refusals++;
    }

    // A different member's conversation and absence of evidence are neutral.
    if (awaiting && params.nowMs >= awaiting.sentAtMs) {
      let result: FeedbackOutcome | undefined;
      if (params.nowMs - awaiting.sentAtMs > this.cfg.groupFeedbackWindowSec * 1000) {
        result = 'expired';
      } else if (!params.skipFeedback && awaiting.speakerId && awaiting.speakerId === params.speakerPersonId) {
        const quoted = !!params.replyToMessageId && awaiting.providerMessageIds?.includes(params.replyToMessageId);
        if (explicitlyRefused) {
          if (!addressed) {
            weight = Math.max(INTERJECTION_WEIGHT_MIN, weight - INTERJECTION_REFUSAL_STEP);
            refusals++;
          }
          result = 'refused';
        } else if ((quoted || (!params.replyToMessageId && params.directMentioned)) &&
                   (intent.toneComplaint || intent.feedback === 'negative' ||
                   (intent.preference?.key === 'noTeasing' && !intent.preference.revoke))) {
          // Correcting our tone is a response, never evidence to interject more.
          weight = Math.max(INTERJECTION_WEIGHT_MIN, weight - INTERJECTION_REFUSAL_STEP);
          refusals++;
          result = 'refused';
        } else if ((quoted || (!params.replyToMessageId && params.directMentioned)) && intent.corrected) {
          result = 'corrected';
        } else if (quoted || (!params.replyToMessageId && params.directMentioned)) {
          weight = Math.min(INTERJECTION_WEIGHT_MAX, weight + INTERJECTION_ACK_STEP);
          acked += 1;
          result = quoted ? 'quoted' : 'mentioned';
        } else if (!params.replyToMessageId && !params.directMentioned &&
                   ++awaiting.messagesSinceAct >= this.cfg.groupFeedbackIgnoreTurns) {
          // Record the observation without treating unrelated turns as refusal.
          ignored += 1;
          result = 'ignored';
        }
      }
      if (result) {
        this.annotateFeedback(params.roleId, params.audienceId, awaiting, result, params.nowMs);
        awaiting = null;
      }
    }

    const closeout = evaluateHighIntensityCloseout(recentTs, params.nowMs, {
      windowSec: this.cfg.groupHighIntensityWindowSec,
      threshold: this.cfg.groupHighIntensityThreshold,
      cooldownSec: this.cfg.groupHighIntensityCooldownSec,
    });

    let decision: FastGateDecision;
    let floodTriggered = false;
    const daily = params.localRule?.daily ?? this.cfg.groupInterjectMaxDaily;
    const reserve = params.localRule?.reserve;
    const window = interjectionWindow(params.nowMs, daily, row.usedToday, reserve);

    if (request) {
      decision = {
        allow: false,
        actKind: 'skip',
        outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
        reason: 'group_explicit_refusal_cooldown',
        ledgerWeight: Number(weight.toFixed(4)),
        floodTriggered: false,
      };
    } else if (closeout.active && !addressed) {
      floodTriggered = true;
      floodCount += 1;
      decision = {
        allow: false,
        actKind: 'skip',
        outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
        reason: 'group_high_intensity_cooldown',
        ledgerWeight: Number(weight.toFixed(4)),
        floodTriggered: true,
      };
    } else if (addressed) {
      decision = {
        allow: true,
        actKind: 'direct_reply',
        outcomeCode: 'DELIVERED_OK',
        reason: params.directMentioned ? 'direct_mention' : 'quoted_reply',
        ledgerWeight: Number(weight.toFixed(4)),
        floodTriggered: false,
      };
    } else {
      const lastActMs = row.lastActAt ? Date.parse(row.lastActAt) : 0;
      const sinceLastSec = lastActMs > 0 ? Math.max(0, (params.nowMs - lastActMs) / 1000) : Infinity;
      const hasOpening = intent.opening;
      const spaced = sinceLastSec >= (params.localRule?.interval ?? this.cfg.groupInterjectMinIntervalSec);

      if (!window.available) {
        decision = {
          allow: false,
          actKind: 'skip',
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
          reason: row.usedToday >= daily ? 'group_daily_interject_budget_exhausted' : 'group_evening_reserved',
          ...(reserve && spaced && {eligibleExceptQuota: true}),
          ledgerWeight: Number(weight.toFixed(4)),
          floodTriggered: false,
        };
      } else if (!spaced) {
        decision = {
          allow: false,
          actKind: 'skip',
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
          reason: 'group_interject_min_interval',
          ledgerWeight: Number(weight.toFixed(4)),
          floodTriggered: false,
        };
      } else if (weight < 0.3 && !hasOpening) {
        decision = {
          allow: false,
          actKind: 'skip',
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
          reason: 'group_interject_low_weight',
          ledgerWeight: Number(weight.toFixed(4)),
          floodTriggered: false,
        };
      } else if (hasOpening) {
        decision = {
          allow: true,
          actKind: 'interjection',
          outcomeCode: 'DELIVERED_OK',
          reason: 'natural_opening_interjection',
          ledgerWeight: Number(weight.toFixed(4)),
          floodTriggered: false,
        };
      } else {
        decision = {
          allow: false,
          actKind: 'skip',
          outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
          reason: 'group_no_interjection_anchor',
          ledgerWeight: Number(weight.toFixed(4)),
          floodTriggered: false,
        };
      }
    }

    row = {
      ...row,
      weight: Number(weight.toFixed(4)),
      acknowledgedCount: acked,
      ignoredCount: ignored,
      refusalCount: refusals,
      floodTriggerCount: floodCount,
      awaitingJson: awaiting ? JSON.stringify(awaiting) : null,
      updatedAt: nowIso,
    };
    this.storage.saveGroupInterjectionLedger(row);
    return { ...decision, floodTriggered,
      ...(!addressed && window.wouldHold && { reserveWouldHold: true }) };
  }

  recordGroupDeliveredReply(params: {
    readonly roleId: string;
    readonly audienceId: string;
    readonly actKind: 'direct_reply' | 'interjection';
    readonly providerMessageIds?: readonly string[];
    readonly observationId?: string;
    readonly speakerPersonId: string | null;
    readonly nowMs: number;
  }): GroupInterjectionLedgerRow {
    const row = this.loadOrInitLedger(params.roleId, params.audienceId, params.nowMs);
    const recentTs = (JSON.parse(row.recentReplyTimestampsJson) as number[]).filter((t) =>
      Number.isFinite(t),
    );
    recentTs.push(params.nowMs);
    const bounded = recentTs.slice(-64);

    if (params.actKind === 'interjection' && row.awaitingJson) {
      this.annotateFeedback(params.roleId, params.audienceId, JSON.parse(row.awaitingJson), 'superseded', params.nowMs);
    }
    const awaiting: AwaitingFeedbackState | null =
      params.actKind === 'interjection'
        ? {
            actKind: 'interjection',
            sentAtMs: params.nowMs,
            speakerId: params.speakerPersonId,
            providerMessageIds: params.providerMessageIds?.slice(-32),
            observationId: params.observationId,
            messagesSinceAct: 0,
          }
        : row.awaitingJson
          ? (JSON.parse(row.awaitingJson) as AwaitingFeedbackState)
          : null;

    const next: GroupInterjectionLedgerRow = {
      ...row,
      usedToday: params.actKind === 'interjection' ? row.usedToday + 1 : row.usedToday,
      lastActAt: params.actKind === 'interjection' ? new Date(params.nowMs).toISOString() : row.lastActAt,
      recentReplyTimestampsJson: JSON.stringify(bounded),
      awaitingJson: awaiting ? JSON.stringify(awaiting) : null,
      updatedAt: new Date(params.nowMs).toISOString(),
    };
    this.storage.saveGroupInterjectionLedger(next);
    return next;
  }
}
