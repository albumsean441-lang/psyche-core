export {
  SparseCueEmitter,
  buildFrozenL0Prefix,
  buildL1StateShiftMessage,
  type L0Config,
  type L0PrefixBundle,
} from './stratifier.ts';
export { sanitizeOutboundReply, type SanitizeResult } from './sanitizer.ts';
export {
  planDeliveryPacing,
  segmentReply,
  suppressToolRoundProse,
  truncateUnconfirmedSegments,
  type DeliveryPlan,
  type PlannedBubble,
  type ProtectedSpan,
  type SegmentationOptions,
  type TruncationResult,
} from './orchestrator.ts';
export {
  computeStyleTelemetry,
  isHeavyTechnicalPrompt,
  isHeavyTechnicalReply,
} from './style-telemetry.ts';
export {
  CANONICAL_L0_SCENARIOS,
  DEFAULT_BANNED_AI_PHRASES,
  DEFAULT_ROBOTIC_JARGON_TERMS,
  MANDATORY_ANTI_GUILT_REDLINE,
  MANDATORY_STATIC_EPISTEMOLOGY,
  compileAndLockL0Revision,
  compileRigidL0Persona,
  computeL0PersonaFingerprint,
  renderCompiledL0,
  type CompiledL0Bundle,
  type L0CompileInput,
} from './l0-compiler.ts';
