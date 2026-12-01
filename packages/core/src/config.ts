import type { VolatileExperimentConfig } from '../../protocol/src/index.ts';
import { DEFAULT_DEBOUNCE_POLICY, type DebouncePolicy } from './debounce.ts';
import { DEFAULT_FAST_GATE_CONFIG, type FastGateConfig } from './fast-gate.ts';

export interface CompanionLabConfig {
  readonly dbPath: string;
  readonly sidecar: {
    readonly enabled: boolean;
    readonly url?: string;
    readonly authToken?: string;
    readonly budgetMs: number;
  };
  readonly experiment: VolatileExperimentConfig;
  readonly debounce?: Partial<DebouncePolicy>;
  readonly fastGate?: Partial<FastGateConfig>;
}

export function defaultCompanionLabConfig(dbPath: string): CompanionLabConfig {
  return {
    dbPath,
    sidecar: {
      enabled: true,
      budgetMs: 250,
    },
    experiment: {
      scpMode: 'scp_idiographic',
      temporalMode: 'chronos_aion_gated',
      transparencyLevel: 'reactive_honest',
      l1Transport: 'user-state-shift',
      cueCleanupMode: 'cold-boundary',
      maxCueChars: 400,
      idleFoldMinutes: 15,
      sidecarBudgetMs: 250,
      evolutionMode: 'observe',
    },
    debounce: { ...DEFAULT_DEBOUNCE_POLICY },
    fastGate: { ...DEFAULT_FAST_GATE_CONFIG },
  };
}
