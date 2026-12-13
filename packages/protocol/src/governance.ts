/**
 * Datable A Priori Governance Ledger & SCP P6 Structural Missingness Contracts
 */

export type QuotaPoolMode = 'shared_collective_pool' | 'isolated_per_person' | 'unlimited';

export type RetentionMode = 'persistent_auditable_log' | 'rolling_window' | 'zero_data_retention';

export type VetoLayer =
  | 'none'
  | 'quota_pool'
  | 'provider_rate_limit'
  | 'health_cutoff'
  | 'in_weight'
  | 'runtime_classifier'
  | 'circuit_breaker'
  | 'upstream'
  | 'statutory';

export type MissingnessClass = 'OPEN_OBSERVED' | 'STRUCTURAL_MISSING';

export type DeliveryOutcomeCode =
  | 'DELIVERED_OK'
  | 'DELIVERED_INTERRUPTED'
  | 'VOLUNTARY_SILENCE_CLOSING'
  | 'VOLUNTARY_SILENCE_GROUP_SKIP'
  | 'VOLUNTARY_SILENCE_PROACTIVE_DROP'
  | 'SM_QUOTA_EXHAUSTED'
  | 'SM_RATE_LIMITED_429'
  | 'SM_HEALTH_CUTOFF'
  | 'SM_REFUSAL_IN_WEIGHT'
  | 'SM_REFUSAL_CLASSIFIER'
  | 'SM_CIRCUIT_BREAKER'
  | 'SM_UPSTREAM_OUTAGE'
  | 'SM_STATUTORY_STOP';

export interface ModelLineage {
  readonly provider: string;
  readonly modelId: string;
  readonly pinnedSnapshot: string | null;
  readonly reasoningEffort: string | null;
}

export interface GovernanceLineage {
  readonly groupRule?: { readonly threshold: number; readonly daily: number; readonly interval: number };
  readonly l0Rev: number;
  readonly l0Hash: string;
  readonly refusalPolicyVer: string;
  readonly healthCutoffVer: string;
  readonly compactionPolicyVer: string;
  readonly transparencyLevel: 'opaque' | 'reactive_honest' | 'proactive_transparent';
  readonly evolutionMode?: 'off' | 'observe' | 'auto';
  readonly evolvedConstraintsHash?: string | null;
}

export interface GovernanceSnapshotTheta {
  readonly thetaHash: string;
  readonly roleId: string;
  readonly audienceKind: string;
  readonly portIsolation: string;
  readonly toolsHash: string;
  readonly entryTier: string;
  readonly quotaPoolMode: QuotaPoolMode;
  readonly quotaCeilingTokens: number | null;
  readonly quotaResetCron: string | null;
  readonly rateLimitRpm: number | null;
  readonly rateLimitTpm: number | null;
  readonly retentionMode: RetentionMode;
  readonly modelLineage: ModelLineage;
  readonly governanceLineage: GovernanceLineage;
  readonly authorEffectiveAt: string;
  readonly userDisclosedAt: string | null;
  readonly disclosureChannel: string | null;
  readonly isSilentUndatedShift: boolean;
}

export interface ChannelObservation {
  readonly obsId: string;
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly personId: string | null;
  readonly thetaHash: string;
  readonly missingnessClass: MissingnessClass;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly vetoLayer: VetoLayer;
  readonly attackOnsetToCutoffSec: number | null;
  readonly occurredAt: string;
  readonly notesJson: string;
}

export interface TokenAccountingRecord {
  readonly detectedScript: 'cjk' | 'latin' | 'mixed' | 'other';
  readonly unicodeChars: number;
  readonly utf8Bytes: number;
  readonly userPromptTokens: number;
  readonly fertilityChar: number;
  readonly fertilityByte: number;
  readonly taxRatioEn: number;
  readonly inputUncached: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly outputVisible: number;
  readonly outputReasoning: number;
  readonly usageSource: 'provider_report' | 'estimated';
}
