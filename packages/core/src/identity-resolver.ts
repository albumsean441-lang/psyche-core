import type { FieldType, ResolvedIdentity, VisibilityPolicy } from '../../protocol/src/index.ts';
import type { CompanionStorage } from '../../storage/src/index.ts';

export interface EnvelopeSpeakerHint {
  readonly channelHint: string;
  readonly externalUserId: string;
  readonly displayName?: string;
  readonly messageText?: string;
}

export interface DshImSourceMetadata {
  readonly channel: string;
  readonly conversationType: 'group' | 'direct';
  readonly senderId: string;
  readonly senderName?: string;
  readonly conversationTitle?: string;
  readonly chatId?: string;
  readonly botId?: string;
  readonly sentAt?: string;
  readonly isThirdPartyBot?: boolean;
}

const DEFAULT_ENVELOPE_RE = /<message\b[^>]*\bsender="([^"]+)"[^>]*\bid="([^"]+)"/i;
const DSH_IM_SOURCE_RE = /<dsh_im_source>\s*([\s\S]*?)\s*<\/dsh_im_source>/gi;
const DSH_IM_SOURCE_SELF_CLOSING_RE = /<dsh_im_source\b[^>]*\/>/gi;
const DSH_IM_CONTEXT_RE = /<dsh_im_context>[\s\S]*?<\/dsh_im_context>/gi;
const DSH_IM_REPLY_TO_RE = /<dsh_im_reply_to>[\s\S]*?<\/dsh_im_reply_to>/gi;
const SYSTEM_REMINDER_RE = /<system-reminder>[\s\S]*?<\/system-reminder>/gi;

export function stripInjectedTransportTags(text: string): string {
  return text
    .replace(new RegExp(DSH_IM_SOURCE_RE.source, 'gi'), '')
    .replace(DSH_IM_SOURCE_SELF_CLOSING_RE, '')
    .replace(DSH_IM_CONTEXT_RE, '')
    .replace(DSH_IM_REPLY_TO_RE, '')
    .replace(SYSTEM_REMINDER_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseDshImSourceFromText(text: string): DshImSourceMetadata | null {
  if (!text || !text.includes('<dsh_im_source>')) return null;
  let lastMatch: DshImSourceMetadata | null = null;
  const re = new RegExp(DSH_IM_SOURCE_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1]) as Record<string, unknown>;
      const rawType = String(parsed.conversationType ?? parsed.chatType ?? '').toLowerCase();
      const conversationType: 'group' | 'direct' =
        rawType === 'group' || rawType === 'channel'
          ? 'group'
          : rawType === 'direct' || rawType === 'private' || rawType === 'dm'
            ? 'direct'
            : parsed.chatId && parsed.senderId && String(parsed.chatId) !== String(parsed.senderId)
              ? 'group'
              : 'direct';
      const channel = String(parsed.channel ?? parsed.platform ?? 'im').trim().toLowerCase() || 'im';
      const senderId = String(parsed.senderId ?? parsed.userId ?? '').trim();
      const senderName = typeof parsed.senderName === 'string' && parsed.senderName.trim()
        ? parsed.senderName.trim()
        : typeof parsed.nickname === 'string' && parsed.nickname.trim()
          ? parsed.nickname.trim()
          : undefined;
      const conversationTitle =
        typeof parsed.conversationTitle === 'string' && parsed.conversationTitle.trim()
          ? parsed.conversationTitle.trim()
          : undefined;
      const chatId =
        parsed.chatId !== undefined && parsed.chatId !== null && String(parsed.chatId).trim()
          ? String(parsed.chatId).trim()
          : undefined;
      const botId =
        parsed.botId !== undefined && parsed.botId !== null && String(parsed.botId).trim()
          ? String(parsed.botId).trim()
          : undefined;
      const sentAt = typeof parsed.sentAt === 'string' ? parsed.sentAt : undefined;
      const isThirdPartyBot = Boolean(
        (parsed.isThirdPartyBot === true || parsed.isBot === true) && (!botId || senderId !== botId),
      );
      lastMatch = {
        channel,
        conversationType,
        senderId,
        senderName,
        conversationTitle,
        chatId,
        botId,
        sentAt,
        isThirdPartyBot,
      };
    } catch {
      // Ignore malformed JSON tag
    }
  }
  return lastMatch;
}

export function extractDshImSourceFromMessages(messages: readonly unknown[]): DshImSourceMetadata | null {
  let latest: DshImSourceMetadata | null = null;
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const m = msg as Record<string, unknown>;
    if (!Array.isArray(m.content)) continue;
    for (const block of m.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string') {
        const parsed = parseDshImSourceFromText(b.text);
        if (parsed) latest = parsed;
      }
    }
  }
  return latest;
}

/**
 * Channel-Agnostic 3-Tier Identity Binding Resolver:
 *   Tier 1: Explicit session_bindings row
 *   Tier 2: Passive read-only upstream envelope/metadata extraction (no IM adapter coupling)
 *   Tier 3: Fail-closed session_isolated boundary (never leaks memories across rooms)
 */
export class IdentityBindingResolver {
  private readonly storage: CompanionStorage;
  private defaultRoleId: string;

  constructor(storage: CompanionStorage, defaultRoleId = 'default') {
    this.storage = storage;
    this.defaultRoleId = defaultRoleId;
  }

  setDefaultRoleId(roleId: string): void {
    const clean = roleId.trim();
    if (clean) this.defaultRoleId = clean;
  }

  resolve(
    sessionId: string,
    hint?: EnvelopeSpeakerHint,
    opts?: { readonly strictPrivacyIsolation?: boolean },
  ): ResolvedIdentity {
    const strictPrivacy = opts?.strictPrivacyIsolation !== false;
    const binding = this.storage.getSessionBinding(sessionId);
    if (binding !== null) {
      const aud = this.storage.connection.prepare(
        'SELECT kind, visibility_policy, default_person_id FROM audiences WHERE audience_id = ?',
      ).get(binding.audienceId) as Record<string, unknown> | undefined;

      const audKind = (aud?.kind as ResolvedIdentity['audienceKind']) ?? 'session_isolated';
      const vis = (aud?.visibility_policy as VisibilityPolicy) ?? 'session_isolated';
      const fieldType: FieldType =
        audKind === 'group' ? 'public_group' : audKind === 'private' ? 'private_dm' : 'session_isolated';

      let speakerPersonId: string | null = aud?.default_person_id ? String(aud.default_person_id) : null;
      let nameCollision = false;

      if (hint) {
        const parsed = this.extractSpeaker(hint);
        if (parsed.externalUserId) {
          const alias = (this.storage.connection.prepare(
            'SELECT person_id, name_collision FROM person_aliases WHERE channel_hint = ? AND external_user_id = ?',
          ).get(parsed.channelHint, parsed.externalUserId) ??
            (parsed.channelHint !== 'dsh'
              ? this.storage.connection.prepare(
                  'SELECT person_id, name_collision FROM person_aliases WHERE channel_hint = ? AND external_user_id = ?',
                ).get('dsh', parsed.externalUserId)
              : undefined)) as Record<string, unknown> | undefined;
          if (alias) {
            speakerPersonId = String(alias.person_id);
            nameCollision = Boolean(alias.name_collision);
          }
        }
      }

      const allowedVisibilities: VisibilityPolicy[] = !strictPrivacy
        ? audKind === 'group' || audKind === 'private'
          ? ['private_only', 'group_public', 'role_shared']
          : [vis, 'private_only', 'group_public', 'role_shared']
        : audKind === 'group'
          ? ['group_public']
          : audKind === 'private'
            ? ['private_only', 'role_shared']
            : [vis];

      return {
        tier: 1,
        roleId: binding.roleId,
        audienceId: binding.audienceId,
        audienceKind: audKind,
        fieldType,
        visibilityPolicy: vis,
        allowedVisibilities,
        speakerPersonId,
        nameCollision,
      };
    }

    // Tier 3 Fail-closed isolation for unbound sessions
    return {
      tier: 3,
      roleId: this.defaultRoleId,
      audienceId: `isolated:${sessionId}`,
      audienceKind: 'session_isolated',
      fieldType: 'session_isolated',
      visibilityPolicy: 'session_isolated',
      allowedVisibilities: ['session_isolated'],
      speakerPersonId: null,
      nameCollision: false,
    };
  }

  private extractSpeaker(hint: EnvelopeSpeakerHint): { readonly channelHint: string; readonly externalUserId: string } {
    if (hint.externalUserId) {
      return { channelHint: hint.channelHint, externalUserId: hint.externalUserId };
    }
    if (hint.messageText) {
      const imMeta = parseDshImSourceFromText(hint.messageText);
      if (imMeta?.senderId) {
        return { channelHint: imMeta.channel, externalUserId: imMeta.senderId };
      }
      const m = DEFAULT_ENVELOPE_RE.exec(hint.messageText);
      if (m) {
        return { channelHint: hint.channelHint, externalUserId: m[2] };
      }
    }
    return { channelHint: hint.channelHint, externalUserId: '' };
  }
}
