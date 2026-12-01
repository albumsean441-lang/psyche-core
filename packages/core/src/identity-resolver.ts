import type { FieldType, ResolvedIdentity, VisibilityPolicy } from '../../protocol/src/index.ts';
import type { CompanionStorage } from '../../storage/src/index.ts';

export interface EnvelopeSpeakerHint {
  readonly channelHint: string;
  readonly externalUserId: string;
  readonly displayName?: string;
  readonly messageText?: string;
}

const DEFAULT_ENVELOPE_RE = /<message\b[^>]*\bsender="([^"]+)"[^>]*\bid="([^"]+)"/i;

/**
 * Channel-Agnostic 3-Tier Identity Binding Resolver:
 *   Tier 1: Explicit session_bindings row
 *   Tier 2: Passive read-only upstream envelope/metadata extraction (no IM adapter coupling)
 *   Tier 3: Fail-closed session_isolated boundary (never leaks memories across rooms)
 */
export class IdentityBindingResolver {
  private readonly storage: CompanionStorage;

  constructor(storage: CompanionStorage) {
    this.storage = storage;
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
          const alias = this.storage.connection.prepare(
            'SELECT person_id, name_collision FROM person_aliases WHERE channel_hint = ? AND external_user_id = ?',
          ).get(parsed.channelHint, parsed.externalUserId) as Record<string, unknown> | undefined;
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
      roleId: 'default',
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
      const m = DEFAULT_ENVELOPE_RE.exec(hint.messageText);
      if (m) {
        return { channelHint: hint.channelHint, externalUserId: m[2] };
      }
    }
    return { channelHint: hint.channelHint, externalUserId: '' };
  }
}
