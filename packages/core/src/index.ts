export { defaultCompanionLabConfig, type CompanionLabConfig } from './config.ts';
export { IdentityBindingResolver, type EnvelopeSpeakerHint } from './identity-resolver.ts';
export {
  DEFAULT_DEBOUNCE_POLICY,
  InputDebouncer,
  computeQuietWindowMs,
  type DebouncePolicy,
  type DebouncePushInput,
  type DebouncedBatch,
  type TimerScheduler,
} from './debounce.ts';
export {
  DEFAULT_FAST_GATE_CONFIG,
  INTERJECTION_ACK_STEP,
  INTERJECTION_IGNORE_STEP,
  INTERJECTION_REFUSAL_STEP,
  INTERJECTION_WEIGHT_MAX,
  INTERJECTION_WEIGHT_MIN,
  INTERJECTION_WEIGHT_START,
  MinimalFastGate,
  evaluateHighIntensityCloseout,
  isClosingText,
  type FastGateConfig,
  type FastGateDecision,
  type HighIntensityCloseoutState,
} from './fast-gate.ts';
export {
  CompanionLabRuntime,
  apply,
  inject,
  name,
  type DshContextLike,
} from './plugin.ts';
