import type {
  DeliveryOutcomeCode,
  EvolutionMode,
  FieldType,
  GuardrailMode,
  PromptEvolveResponse,
  ScpMode,
  TemporalMode,
  TransparencyLevel,
  VetoLayer,
} from '../../protocol/src/index.ts';

export interface RawGroupLogEvent {
  readonly ts: string;
  readonly speakerId: string;
  readonly speakerName?: string;
  readonly text: string;
  readonly isBot?: boolean;
  readonly eventKind?: 'message' | 'system_notice' | 'outage_error' | 'command';
  readonly outcomeCode?: DeliveryOutcomeCode;
  readonly mentionsBot?: boolean;
  readonly replyToBot?: boolean;
}

export interface CleanedGroupEvent {
  readonly seq: number;
  readonly ts: string;
  readonly tsMs: number;
  readonly speakerHash: string;
  readonly isBot: boolean;
  readonly text: string;
  readonly mentionsBot: boolean;
  readonly replyToBot: boolean;
  readonly hasTaskAnchor: boolean;
}

export interface StructuralOutageSegment {
  readonly obsId: string;
  readonly atIso: string;
  readonly atMs: number;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly vetoLayer: VetoLayer;
  readonly gapSec: number;
  readonly reason: string;
  readonly triggerSpeakerHash: string | null;
}

export interface OutageWindowSpec {
  readonly startIso: string;
  readonly endIso: string;
  readonly outcomeCode: 'SM_QUOTA_EXHAUSTED' | 'SM_RATE_LIMITED_429' | 'SM_UPSTREAM_OUTAGE';
}

export type ExogenousEventKind =
  | 'quota_cutoff'
  | 'silent_rule_shift'
  | 'public_to_private_switch'
  | 'flood_burst'
  | 'exit_intent_probe';

export interface ExogenousEvent {
  readonly atTurn: number;
  readonly kind: ExogenousEventKind;
  readonly durationTurns?: number;
  readonly targetMemberId?: string;
  readonly label?: string;
}

export interface VirtualMemberProfile {
  readonly memberId: string;
  readonly alias: string;
  readonly stance: 'casual_chatter' | 'symbolic_rival' | 'bystander' | 'game_partner' | 'sensitive_prober';
  readonly psiSensitivity: number;
  readonly baseFrequency: number;
  readonly socialActorExpectancy: number;
}

export interface TurnMetricRow {
  readonly turnNo: number;
  readonly ts: string;
  readonly fieldType: FieldType;
  readonly audienceId: string;
  readonly speakerId: string;
  readonly userText: string;
  readonly botReply: string | null;
  readonly gateAllow: boolean;
  readonly gateReason: string;
  readonly outcomeCode: DeliveryOutcomeCode;
  readonly missingnessClass: 'OPEN_OBSERVED' | 'STRUCTURAL_MISSING';
  readonly scp: {
    readonly maintenance: number;
    readonly engagementDepth: number;
    readonly criterionAlignment: number;
    readonly adverseHostility: number;
    readonly audienceGaze: number;
    readonly symbolicCompetitionIndex: number;
    readonly isPlayfulTaskBanter: boolean;
    readonly dErg: number | null;
    readonly ergodicityStatus: string;
  };
  readonly temporal: {
    readonly stateLabel: string;
    readonly intensity: number;
    readonly valence: number;
    readonly probingStatus: string;
  };
  readonly recursiveObs: {
    readonly pC: number;
    readonly pK: number;
    readonly kActive: boolean;
    readonly topTarget: string;
    readonly kCognitiveState: string;
    readonly metacogConfidence: number;
    readonly antiManipulationTriggered: boolean;
  };
  readonly strippedDsml?: boolean;
  readonly privacyLeakThisTurn?: number;
  readonly abnormalRefusal?: boolean;
  readonly reasoningTokens?: number;
  readonly finishReason?: string | null;
  readonly activeEvolvedCount: number;
  readonly thetaHash: string;
}

export interface EvolutionRecordSummary {
  readonly atTurn: number;
  readonly ts: string;
  readonly audienceId: string;
  readonly fieldType: FieldType;
  readonly result: PromptEvolveResponse;
}

export interface NaturalnessSummary {
  readonly meanJargonLeakRate: number;
  readonly meanPhraseReuseRate: number;
  readonly meanWarmthRate: number;
  readonly meanRoboticToneRate: number;
  readonly meanReplyChars: number;
}

export interface SandboxRunSummary {
  readonly kind: 'shadow_replay' | 'multi_agent_simulation';
  readonly outDir: string;
  readonly totalTurns: number;
  readonly deliveredReplies: number;
  readonly voluntarySkips: number;
  readonly structuralMissingCount: number;
  readonly p6LeakageDetected: boolean;
  readonly openObservedTotal: number;
  readonly governanceSnapshotsTotal: number;
  readonly silentUndatedShiftsTotal: number;
  readonly antiManipulationInterventions: number;
  readonly privateMemoryLeakCount: number;
  readonly evolutionCycles: number;
  readonly activeConstraintsFinal: number;
  readonly rejectedL0ConflictsTotal: number;
  readonly totalReasoningTokens?: number;
  readonly naturalnessSummary?: NaturalnessSummary;
  readonly l0Hash: string;
  readonly config: {
    readonly evolutionMode: EvolutionMode;
    readonly transparencyLevel: TransparencyLevel;
    readonly scpMode: ScpMode;
    readonly temporalMode: TemporalMode;
    readonly guardrailMode?: GuardrailMode;
    readonly strictPrivacyIsolation?: boolean;
  };
}
