/**
 * LivingMemory + Chain of Recall Contracts
 *
 * Unites:
 *   - Typed fine-grained `memory_atoms` with TTL & linear/exponential/step decay
 *     (`lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory`)
 *   - Isolated raw `memory_sources` provenance & structured versioned `memory_profiles`
 *   - Explainable `RecallTrace` diagnostics & restorable archive lifecycle
 *   - Bi-temporal `memories`, Chain of Recall edges & conflict adjudication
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

export type FactAtomType =
  | 'episodic'
  | 'factual'
  | 'relational'
  | 'preference'
  | 'planned'
  | 'unknown';

export type AtomDecayType = 'linear' | 'exponential' | 'step';

export type FactAtomStatus =
  | 'active'
  | 'dormant'
  | 'superseded'
  | 'expired'
  | 'forgotten';

export type RecallObjectType =
  | 'memory'
  | 'episode_digest'
  | 'life_journal'
  | 'turn_slice'
  | 'person_card'
  | 'worker_report'
  | 'user_model'
  | 'concept_crystal'
  | 'procedural_policy'
  | 'executable_skill';

export type RecallEdgeType =
  | 'derived_from'
  | 'episodic_anchor'
  | 'cooccur'
  | 'semantic'
  | 'supersedes'
  | 'superseded_by'
  | 'refines'
  | 'verifies'
  | 'distilled_from'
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
  readonly activeAccessCount?: number;
  readonly relevancy: number;
  readonly essential: boolean;
  readonly lastHitAt: string | null;
  readonly archivedAt?: string | null;
  readonly archiveReason?: string | null;
  readonly sourceSessionId: string | null;
  readonly sourceKind: string;
}

export interface MemoryFactAtom {
  readonly atomId: string;
  readonly parentMemId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly ownerPersonId: string | null;
  readonly atomType: FactAtomType;
  readonly content: string;
  readonly entities: readonly string[];
  readonly importance: number;
  readonly confidence: number;
  readonly decayType: AtomDecayType;
  readonly ttlDays: number;
  readonly eventAt: string | null;
  readonly expiresAt: string;
  readonly status: FactAtomStatus;
  readonly reinforcementCount: number;
  readonly lastAccessedAt: string;
  readonly lastReinforcedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MemorySourceRecord {
  readonly sourceId: string;
  readonly memId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly visibility: VisibilityPolicy;
  readonly sessionId: string | null;
  readonly messages: readonly {
    readonly role: string;
    readonly speaker?: string;
    readonly text: string;
    readonly ts?: string;
  }[];
  readonly rawText: string;
  readonly charCount: number;
  readonly createdAt: string;
}

export type ProfileSectionKind = 'basic' | 'preferences' | 'status' | 'task_preferences';
export type ProfileOperationKind = 'set' | 'append' | 'remove';

export interface ProfileDocument {
  readonly basic: Readonly<Record<string, string>>;
  readonly preferences: Readonly<Record<string, readonly string[]>>;
  readonly status: Readonly<Record<string, string>>;
  readonly task_preferences: Readonly<Record<string, readonly string[]>>;
}

export interface ProfileUpdateCandidate {
  readonly section: ProfileSectionKind;
  readonly field: string;
  readonly value: string;
  readonly operation: ProfileOperationKind;
  readonly evidence: readonly string[];
  readonly confidence: number;
  readonly proposedAt?: string;
  readonly reason?: string;
}

export interface UserProfileRecord {
  readonly profileId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string;
  readonly version: number;
  readonly profile: ProfileDocument;
  readonly pending: readonly ProfileUpdateCandidate[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UserProfileHistoryEntry {
  readonly historyId: string;
  readonly profileId: string;
  readonly version: number;
  readonly profile: ProfileDocument;
  readonly changeSummary: string;
  readonly createdAt: string;
}

export interface RecallTraceRouteDiag {
  readonly candidates: number;
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string | null;
}

export interface RecallTraceCandidate {
  readonly memId: string;
  readonly handle: string;
  readonly finalScore: number;
  readonly breakdown: Readonly<Record<string, number>>;
}

export interface RecallTraceRecord {
  readonly traceId: string;
  readonly sessionId: string | null;
  readonly roleId: string;
  readonly audienceId: string;
  readonly queryHash: string;
  readonly queryPreview: string | null;
  readonly agentic: boolean;
  readonly intent: string;
  readonly docWeight: number;
  readonly graphWeight: number;
  readonly routes: Readonly<Record<string, RecallTraceRouteDiag>>;
  readonly candidates: readonly RecallTraceCandidate[];
  readonly injectedIds: readonly string[];
  readonly notes: readonly string[];
  readonly totalMs: number;
  readonly createdAt: string;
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
  readonly liveAtoms?: readonly string[];
  readonly sourceScope?: 'user' | 'channel';
}
