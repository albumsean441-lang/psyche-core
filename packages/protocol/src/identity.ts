/**
 * Identity & 3D Isolation Contracts (Role x Audience x Visibility)
 */

export type FieldType = 'public_group' | 'private_dm' | 'session_isolated';

export type AudienceKind = 'private' | 'group' | 'role_self' | 'session_isolated';

export type VisibilityPolicy =
  | 'private_only'
  | 'group_public'
  | 'role_shared'
  | 'session_isolated';

export type SessionLane = 'persona' | 'worker';

export interface RoleSpec {
  readonly roleId: string;
  readonly displayName: string;
  readonly activeL0Rev: number;
  readonly configJson: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PersonRecord {
  readonly personId: string;
  readonly privacyHash: string;
  readonly canonicalName: string;
  readonly profileJson: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PersonAlias {
  readonly channelHint: string;
  readonly externalUserId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly nameCollision: boolean;
  readonly lastSeenAt: string;
}

export interface AudienceRecord {
  readonly audienceId: string;
  readonly roleId: string;
  readonly kind: AudienceKind;
  readonly visibilityPolicy: VisibilityPolicy;
  readonly defaultPersonId: string | null;
  readonly externalScope: string | null;
  readonly addressRulesJson: string;
  readonly createdAt: string;
}

export interface SessionBinding {
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly lane: SessionLane;
  readonly lockedL0Rev: number;
  readonly l0Hash: string;
  readonly toolsHash: string;
  readonly l1Epoch: number;
  readonly stickyProvider: string | null;
  readonly stickyModel: string | null;
  readonly experimentRunId: string | null;
  readonly experimentArm: string | null;
  readonly lastCompactedSeq: number;
  readonly parentSessionId: string | null;
  readonly forkFromSeq: number | null;
  readonly controllerStateJson: string;
  readonly forkInheritedAt: string | null;
  readonly lastActiveAt: string;
}

export interface ResolvedIdentity {
  readonly tier: 1 | 2 | 3;
  readonly roleId: string;
  readonly audienceId: string;
  readonly audienceKind: AudienceKind;
  readonly fieldType: FieldType;
  readonly visibilityPolicy: VisibilityPolicy;
  readonly allowedVisibilities: readonly VisibilityPolicy[];
  readonly speakerPersonId: string | null;
  readonly nameCollision: boolean;
}
