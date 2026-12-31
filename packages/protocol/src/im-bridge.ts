/**
 * CompanionBridgeContract v1 — Channel-Agnostic IM & Frontend Bridge Protocol
 *
 * Shared frozen contract between `psyche-core` (`dsh-companion-lab`) and companion
 * IM/UI adapters (e.g. `dsh-companion-im` for Tencent Official QQ Bot, optional
 * OneBot v11, and deeply coupled DSH session-window IM frontends).
 *
 * Hard Architectural Invariants preserved for Phase 2 (`psyche-core` ①②④):
 *   1. Zero IM Coupling inside `psyche-core`: all platform encoding (SILK, chunked
 *      uploads, passive msg_id window tracking, WebSocket/Webhook) lives in IM adapters.
 *   2. Frozen L0 & Constant `tools_hash`: any Phase 2 module extension MUST dispatch
 *      through static tools and L3 context slots rather than mutating L0 or tool schemas.
 *   3. Single-Writer SQLite: IM adapters interact with `psyche-core` exclusively via
 *      `PsycheCompanionBridgeService` (in-process Cordis service) or same-origin HTTP/SSE.
 */

import type { DeliveryOutcomeCode } from './governance.ts';
import type { FieldType, ResolvedIdentity } from './identity.ts';

export const COMPANION_BRIDGE_CONTRACT_VERSION = 1 as const;
export const PSYCHE_COMPANION_SERVICE_KEY = 'psycheCompanion' as const;

export type ImPlatformKind = 'qq_official' | 'onebot_v11' | 'local_im' | 'custom';

/**
 * Platform delivery & reception capabilities declared by an IM transport so
 * `psyche-core` can shape outbound segmentation, media intent, and proactive plans
 * without hardcoding platform-specific assumptions.
 */
export interface ChannelCapabilities {
  readonly platform: ImPlatformKind;
  readonly maxPassiveBubblesPrivate: number;
  readonly maxPassiveBubblesGroup: number;
  readonly passiveWindowPrivateMs: number;
  readonly passiveWindowGroupMs: number;
  readonly supportsMarkdown: boolean;
  readonly supportsImage: boolean;
  readonly supportsVoiceSilk: boolean;
  readonly supportsVoiceAudio: boolean;
  readonly supportsFile: boolean;
  readonly supportsProactive: boolean;
  readonly supportsNonMentionGroup: boolean;
  readonly supportsTypingIndicator: boolean;
  readonly supportsQuoteReply: boolean;
}

export const QQ_OFFICIAL_DEFAULT_CAPABILITIES: ChannelCapabilities = Object.freeze({
  platform: 'qq_official',
  maxPassiveBubblesPrivate: 4,
  maxPassiveBubblesGroup: 5,
  passiveWindowPrivateMs: 60 * 60_000,
  passiveWindowGroupMs: 5 * 60_000,
  supportsMarkdown: true,
  supportsImage: true,
  supportsVoiceSilk: true,
  supportsVoiceAudio: false,
  supportsFile: true,
  supportsProactive: true,
  supportsNonMentionGroup: false,
  supportsTypingIndicator: true,
  supportsQuoteReply: true,
});

export const LOCAL_IM_DEFAULT_CAPABILITIES: ChannelCapabilities = Object.freeze({
  platform: 'local_im',
  maxPassiveBubblesPrivate: 6,
  maxPassiveBubblesGroup: 6,
  passiveWindowPrivateMs: 24 * 60 * 60_000,
  passiveWindowGroupMs: 24 * 60 * 60_000,
  supportsMarkdown: true,
  supportsImage: true,
  supportsVoiceSilk: false,
  supportsVoiceAudio: true,
  supportsFile: true,
  supportsProactive: true,
  supportsNonMentionGroup: true,
  supportsTypingIndicator: true,
  supportsQuoteReply: true,
});

export type InboundAttachmentKind = 'image' | 'audio' | 'video' | 'file';

export interface InboundMediaAttachment {
  readonly kind: InboundAttachmentKind;
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
  readonly localPath?: string;
  readonly url?: string;
  readonly asrText?: string;
}

/** Optional narrowing of background material for a spontaneous social turn. */
export type AmbientFocus = 'current' | 'same_speaker' | 'discussion';

/** Ephemeral local context, oldest first. 0 = delivered assistant, 1 = current
 * speaker, 2+ = other participants. These ordinals are never identity evidence. */
export interface GroupHistoryTurn {
  readonly speaker: number;
  readonly ageMs: number;
  readonly text: string;
  readonly image: boolean;
  readonly toPeer?: boolean;
  readonly service?: boolean;
  /** Admitted for processing, not a delivery receipt. */
  readonly entered?: boolean;
}

/** Transient QQ evidence. Never forward message text or quote content. */
export interface GroupInteraction {
  readonly sessionId: string;
  readonly roomLabel?: string;
  readonly botId: string;
  readonly chatId: string;
  readonly eventId: string;
  readonly atMs: number;
  readonly sender: { id: string; name?: string };
  readonly targets: readonly { id: string; name?: string; kind: 'mention' | 'reply' }[];
}

export interface CompanionInboundEnvelope {
  readonly platform: ImPlatformKind;
  readonly botId: string;
  readonly chatId: string;
  readonly conversationType: 'direct' | 'group';
  readonly senderId: string;
  readonly senderName?: string;
  readonly conversationTitle?: string;
  readonly messageId?: string;
  readonly text: string;
  readonly directMentioned: boolean;
  /** Set only by a live IM binding that allows group interjections. */
  readonly canAskGroupTerm?: boolean;
  readonly isOwner?: boolean;
  readonly isThirdPartyBot?: boolean;
  readonly replyToMessageId?: string;
  readonly replyToText?: string;
  readonly attachments?: readonly InboundMediaAttachment[];
  readonly receivedAtIso?: string;
}

export interface InboundGateEvaluation {
  readonly shouldEnter: boolean;
  readonly skipReason: string | null;
  readonly scope: ResolvedIdentity;
  readonly fieldType: FieldType;
  readonly directMentioned: boolean;
  readonly harassmentVerdict: 'allow' | 'warn' | 'cooldown' | 'blocked';
  readonly willingnessScore: number | null;
  readonly ambientFocus?: AmbientFocus;
  readonly decisionBackend: string | null;
  readonly debouncePolicy: {
    readonly enabled: boolean;
    readonly minMs: number;
    readonly maxMs: number;
    readonly totalCeilingMs: number;
    readonly maxMergedChars: number;
  };
}

/**
 * Multimodal outbound segment union.
 * Phase 1 uses `text`, `image`, `voice`, `file`; Phase 2 (`psyche-core` ①②) populates
 * `sticker` (emotion/tag matched) and rich `voice` (TTS orchestration) seamlessly.
 */
export type OutboundSegment =
  | {
      readonly kind: 'text';
      readonly index: number;
      readonly text: string;
      readonly delayMs: number;
      readonly quoteMessageId?: string | null;
    }
  | {
      readonly kind: 'image';
      readonly index: number;
      readonly localPath?: string;
      readonly url?: string;
      readonly mimeType?: string;
      readonly alt?: string;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'sticker';
      readonly index: number;
      readonly stickerId?: string;
      readonly tag: string;
      readonly localPath?: string;
      readonly url?: string;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'voice';
      readonly index: number;
      readonly text: string;
      readonly localPath?: string;
      readonly audioBase64?: string;
      readonly mimeType?: string;
      readonly voiceId?: string;
      readonly emotion?: string;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'file';
      readonly index: number;
      readonly localPath: string;
      readonly fileName?: string;
      readonly mimeType?: string;
      readonly delayMs: number;
    };

export interface RichDeliveryPlan {
  readonly contractVersion: typeof COMPANION_BRIDGE_CONTRACT_VERSION;
  readonly planId: string;
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly fieldType: FieldType;
  readonly sanitizedText: string;
  readonly segments: readonly OutboundSegment[];
  readonly totalDelayMs: number;
  readonly pacingFactor: number;
  readonly cappedByChannelBudget: boolean;
  readonly originalSegmentCount: number;
  readonly energy: number;
  readonly sleepState: 'awake' | 'sleeping' | 'paused_wake';
  readonly moodDesc: string;
  readonly createdAtIso: string;
}

export interface DeliveryReceiptReport {
  readonly deliveryMode?: 'external' | 'local' | 'dry_run';
  readonly planId?: string;
  readonly sessionId: string;
  readonly chatId?: string;
  readonly deliveredCount: number;
  readonly totalCount: number;
  readonly interrupted: boolean;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly providerMessageIds?: readonly string[];
  /** Quote keys can be distinct from passive message IDs. [] means unavailable. */
  readonly providerQuoteIds?: readonly string[];
  readonly failedReason?: string | null;
  readonly settledAtIso?: string;
}

export interface ProactiveOutboxEnvelope {
  readonly messageId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly targetSessionId: string | null;
  readonly producerKind: string;
  readonly text: string;
  readonly metadataJson: string;
  readonly createdAt: string;
  readonly expiresAt: string | null;
  readonly followupTopic: string | null;
}

export type BridgeOutboxDeliveryResult = 'sent' | 'dry_run' | 'waiting' | 'channel_ignored' | 'channel_gone';

export type BridgeOutboxTransport = (
  receipt: ProactiveOutboxEnvelope,
) => Promise<BridgeOutboxDeliveryResult>;

export interface SessionCompanionSnapshot {
  readonly contractVersion: typeof COMPANION_BRIDGE_CONTRACT_VERSION;
  readonly sessionId: string;
  readonly roleId: string;
  readonly roleName: string;
  readonly scope: ResolvedIdentity;
  readonly guardrailMode: string;
  readonly lifeState: {
    readonly sleepState: 'awake' | 'sleeping' | 'paused_wake';
    readonly energy: number;
    readonly moodDesc: string;
    readonly joy: number;
    readonly anger: number;
    readonly sorrow: number;
    readonly fear: number;
    readonly valence: number;
    readonly arousal: number;
  };
  readonly relationshipLock: {
    readonly preferredAddress: string | null;
    readonly roleRelation: string | null;
    readonly boundaries: readonly string[];
  };
  readonly pendingOutbox: readonly ProactiveOutboxEnvelope[];
  readonly lastTurnCue: {
    readonly turnNo: number;
    readonly l3Emitted: boolean;
    readonly cueHandles: readonly string[];
    readonly decisionBackend: string | null;
    readonly decisionScore: number | null;
  } | null;
  readonly lastDeliveryPlan: RichDeliveryPlan | null;
  readonly lastDeliveryReceipt: DeliveryReceiptReport | null;
  readonly updatedAtIso: string;
}

export type CompanionRealtimeEvent =
  | {
      readonly type: 'delivery_planned';
      readonly sessionId: string;
      readonly at: string;
      readonly plan: RichDeliveryPlan;
    }
  | {
      readonly type: 'delivery_settled';
      readonly sessionId: string;
      readonly at: string;
      readonly receipt: DeliveryReceiptReport;
    }
  | {
      readonly type: 'turn_cue_prepared';
      readonly sessionId: string;
      readonly at: string;
      readonly turnNo: number;
      readonly l3Emitted: boolean;
      readonly cueHandles: readonly string[];
      readonly decisionScore: number | null;
    }
  | {
      readonly type: 'life_state_updated';
      readonly sessionId: string;
      readonly roleId: string;
      readonly at: string;
      readonly lifeState: SessionCompanionSnapshot['lifeState'];
    }
  | {
      readonly type: 'outbox_enqueued';
      readonly sessionId: string | null;
      readonly audienceId: string;
      readonly at: string;
      readonly receipt: ProactiveOutboxEnvelope;
    };

/**
 * KV-Cache-Safe Phase 2 Extension Hook Contract (for ④ hot-reloadable modules).
 * Guarantees L0 immutability and constant `tools_hash` when user modules hot-reload.
 */
export interface CompanionExtensionHookContract {
  readonly id: string;
  readonly version: string;
  readonly immutableL0: true;
  readonly constantToolsHash: true;
  readonly onInbound?: (
    envelope: CompanionInboundEnvelope,
  ) => Promise<CompanionInboundEnvelope | null> | CompanionInboundEnvelope | null;
  readonly onOutboundPlan?: (
    plan: RichDeliveryPlan,
  ) => Promise<RichDeliveryPlan | null> | RichDeliveryPlan | null;
  readonly provideL3Context?: (params: {
    readonly sessionId: string;
    readonly scope: ResolvedIdentity;
    readonly userText: string;
  }) => Promise<string | null> | string | null;
}

/**
 * In-process Cordis service contract provided by `dsh-companion-lab` (`psyche-core`)
 * under service name `'psycheCompanion'` and consumed by `dsh-companion-im`.
 */
export interface PsycheCompanionBridgeService {
  /** Snapshot for comparison only. Actual calls must pass the DSH pipeline again. */
  inspectImTool?(agent: object, name: string, captured?: object): {
    fingerprint: string; scope: string; kind: string; allowed: boolean;
  } | undefined;
  recordGroupInteraction?(event: GroupInteraction): boolean;
  readonly supportsOutboxDryRun?: true;
  readonly contractVersion: typeof COMPANION_BRIDGE_CONTRACT_VERSION;
  readonly pluginVersion: string;
  ensureImScopeBound(sessionId: string, envelope: CompanionInboundEnvelope, nowIso?: string): ResolvedIdentity;
  evaluateInbound(params: {
    readonly sessionId: string;
    readonly envelope: CompanionInboundEnvelope;
    readonly recentTurns?: readonly string[];
    readonly groupHistory?: readonly GroupHistoryTurn[];
    readonly nowIso?: string;
  }): Promise<InboundGateEvaluation>;
  /** Non-consuming check before a tool sends an in-turn media receipt. */
  isTurnSilent?(sessionId: string, turn: number): boolean;
  consumeSilence?(sessionId: string, turn: number): boolean;
  /** In-process only. Reserve a same-speaker continuation until DSH records its user message. */
  tryJoinGroupTurn?(sessionId: string, turn: number, chatId: string, senderId: string, messageId: string): boolean;
  releaseGroupInput?(sessionId: string, messageId: string): void;
  debounceDelay?(input: {
    group: boolean;
    parts: readonly string[];
    elapsedMs: number;
    lastHasImage?: boolean;
    directMentioned?: boolean;
  }): Promise<number>;
  planOutbound(params: {
    readonly turnNo?: number;
    readonly sessionId: string;
    readonly rawText: string;
    readonly exitIntentActive?: boolean;
    readonly hasExecutionReceipt?: boolean;
    readonly capabilities?: Partial<ChannelCapabilities>;
    readonly nowIso?: string;
  }): RichDeliveryPlan;
  settleDelivery(report: DeliveryReceiptReport): void;
  noteSessionReset?(sessionId: string): void;
  registerImConnectionProbe?(probe: () => boolean): () => void;
  manageGroupTrial?(sessionId: string, request: Record<string, unknown>): unknown;
  setOutboxTransport(transport: BridgeOutboxTransport | null, options?: {reportsDryRun:true}): () => void;
  flushOutbox(): Promise<number>;
  enqueueProactiveTest(params: {
    readonly roleId?: string;
    readonly audienceId: string;
    readonly targetSessionId?: string | null;
    readonly text: string;
    readonly producerKind?: string;
  }): ProactiveOutboxEnvelope;
  withdrawOutbox(messageId: string): boolean;
  getSessionSnapshot(sessionId: string, nowIso?: string): SessionCompanionSnapshot;
  subscribeEvents(listener: (event: CompanionRealtimeEvent) => void): () => void;
  listSessions(): readonly {
    readonly sessionId: string;
    readonly roleId: string;
    readonly audienceId: string;
    readonly lastActiveAt: string;
  }[];
}
