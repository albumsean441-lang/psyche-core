/**
 * LivingMemory + Chain of Recall Contracts
 */

import type { VisibilityPolicy } from './identity.ts';

export type MemoryKind =
  | 'episode'
  | 'relational_bond'
  | 'semantic_fact'
  | 'life_trace'
  | 'expression_rule';

export type EpistemicKind =
  | 'reality'
  | 'user_claim'
  | 'plan'
  | 'dream'
  | 'fiction'
  | 'inferred';

export type MemoryStatus =
  | 'proposed'
  | 'active'
  | 'adopted'
  | 'merged'
  | 'aged'
  | 'retracted'
  | 'deleted';

export type RecallObjectType =
  | 'memory'
  | 'episode_digest'
  | 'life_journal'
  | 'turn_slice'
  | 'person_card'
  | 'worker_report';

export type RecallEdgeType =
  | 'derived_from'
  | 'episodic_anchor'
  | 'cooccur'
  | 'semantic'
  | 'supersedes'
  | 'conflicts_with'
  | 'causal'
  | 'involves_person'
  | 'follow_up'
  | 'worker_artifact';

export interface MemoryAtom {
  readonly memId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly ownerPersonId: string | null;
  readonly kind: MemoryKind;
  readonly epistemicKind: EpistemicKind;
  readonly title: string;
  readonly content: string;
  readonly firstPersonCue: string;
  readonly spokenPrefix: string;
  readonly checksum: string;
  readonly eventAt: string | null;
  readonly ingestedAt: string;
  readonly validTo: string | null;
  readonly closedAt: string | null;
  readonly status: MemoryStatus;
  readonly supersededBy: string | null;
  readonly valence: number;
  readonly arousal: number;
  readonly importance: number;
  readonly confidence: number;
  readonly halfLifeDays: number;
  readonly validatedCount: number;
  readonly hitCount: number;
  readonly relevancy: number;
  readonly essential: boolean;
  readonly lastHitAt: string | null;
  readonly sourceSessionId: string | null;
  readonly sourceKind: string;
}

export interface RecallObject {
  readonly handle: string;
  readonly objectType: RecallObjectType;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly previewText: string;
  readonly targetTable: string;
  readonly targetPk: string;
  readonly createdAt: string;
}

export interface RecallCard {
  readonly handle: string;
  readonly firstPersonCue: string;
  readonly epistemicKind: EpistemicKind;
  readonly finalScore: number;
  readonly channelScores: Readonly<Record<string, number>>;
}
