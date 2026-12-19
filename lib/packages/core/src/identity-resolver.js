                                                                                                 
                                                                   

/** The QQ bridge calls the platform qq, while IM transport tags use qq_official. */
export function canonicalImChannel(channel        )         {
  return channel === 'qq_official' ? 'qq' : channel;
}

                                      
                               
                                  
                                
                                
 

                                      
                           
                                                
                            
                             
                               
                                      
                           
                          
                           
                                     
                                     
 

const DEFAULT_ENVELOPE_RE = /<message\b[^>]*\bsender="([^"]+)"[^>]*\bid="([^"]+)"/i;
const DSH_IM_SOURCE_RE = /<dsh_im_source>\s*([\s\S]*?)\s*<\/dsh_im_source>/gi;
export { stripInjectedTransportTags } from '../../protocol/src/transport-text.js';

export function parseDshImSourceFromText(text        )                             {
  if (!text || !text.includes('<dsh_im_source>')) return null;
  let lastMatch                             = null;
  const re = new RegExp(DSH_IM_SOURCE_RE.source, 'gi');
  let m                        ;
  while ((m = re.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1])                           ;
      const rawType = String(parsed.conversationType ?? parsed.chatType ?? '').toLowerCase();
      const conversationType                     =
        rawType === 'group' || rawType === 'channel'
          ? 'group'
          : rawType === 'direct' || rawType === 'private' || rawType === 'dm'
            ? 'direct'
            : parsed.chatId && parsed.senderId && String(parsed.chatId) !== String(parsed.senderId)
              ? 'group'
              : 'direct';
      const channel = canonicalImChannel(String(parsed.channel ?? parsed.platform ?? 'im').trim().toLowerCase() || 'im');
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
        messageId:typeof parsed.messageId === 'string' ? parsed.messageId : undefined,
        channel,
        conversationType,
        senderId,
        senderName,
        conversationTitle,
        chatId,
        botId,
        sentAt,
        isThirdPartyBot,
        directMentioned: typeof parsed.directMentioned === 'boolean' ? parsed.directMentioned : undefined,
      };
      break; // User content following the envelope cannot replace the sender.
    } catch {
      return null; // A second tag in user content must never recover an invalid envelope.
    }
  }
  return lastMatch;
}

export function extractDshImSourceFromMessages(messages                    )                             {
  let latest                             = null;
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const m = msg                           ;
    if (m.role && m.role !== 'user') continue;
    latest = null;
    if (!Array.isArray(m.content)) continue;
    for (const block of m.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block                           ;
      if (b.type === 'text' && typeof b.text === 'string') {
        const parsed = parseDshImSourceFromText(b.text);
        if (parsed) {
          const source = m.source                                      ;
          if (source?.kind==='companion-im' && (source.senderId !== parsed.senderId ||
            (source.chatId && source.chatId !== parsed.chatId) || (source.botId && source.botId !== parsed.botId) ||
          (source.messageId && source.messageId !== parsed.messageId) ||
          (source.platform && canonicalImChannel(String(source.platform)) !== parsed.channel) ||
          (source.conversationType && source.conversationType !== parsed.conversationType))) return null;
          latest = parsed;
          break;
        }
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
                   storage                  ;
          defaultRoleId        ;

  constructor(storage                  , defaultRoleId = 'default') {
    this.storage = storage;
    this.defaultRoleId = defaultRoleId;
  }

  setDefaultRoleId(roleId        )       {
    const clean = roleId.trim();
    if (clean) this.defaultRoleId = clean;
  }

  resolve(
    sessionId        ,
    hint                      ,
    opts                                                ,
  )                   {
    const strictPrivacy = opts?.strictPrivacyIsolation !== false;
    const binding = this.storage.getSessionBinding(sessionId);
    if (binding !== null) {
      const aud = this.storage.connection.prepare(
        'SELECT kind, visibility_policy, default_person_id FROM audiences WHERE audience_id = ?',
      ).get(binding.audienceId)                                       ;

      const audKind = (aud?.kind                                    ) ?? 'session_isolated';
      const vis = (aud?.visibility_policy                    ) ?? 'session_isolated';
      const fieldType            =
        audKind === 'group' ? 'public_group' : audKind === 'private' ? 'private_dm' : 'session_isolated';

      let speakerPersonId                = aud?.default_person_id ? String(aud.default_person_id) : null;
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
              : undefined))                                       ;
          if (alias) {
            speakerPersonId = String(alias.person_id);
            nameCollision = Boolean(alias.name_collision);
          }
        }
      }

      const allowedVisibilities                     = !strictPrivacy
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

          extractSpeaker(hint                     )                                                                    {
    if (hint.externalUserId) {
      return { channelHint: canonicalImChannel(hint.channelHint), externalUserId: hint.externalUserId };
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


//# sourceURL=packages\core\src\identity-resolver.ts