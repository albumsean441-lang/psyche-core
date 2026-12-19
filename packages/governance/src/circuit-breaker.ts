export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class ProviderCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly states = new Map<string, { state: CircuitState; failures: number; openedAt: number }>();

  constructor(failureThreshold = 5, cooldownMs = 600_000) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
  }

  canCall(provider: string, nowMs = Date.now()): boolean {
    const entry = this.states.get(provider);
    if (!entry || entry.state === 'CLOSED') return true;
    if (entry.state === 'OPEN') {
      if (nowMs - entry.openedAt >= this.cooldownMs) {
        entry.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return false;
  }

  cancelProbe(provider: string) {
    const state = this.states.get(provider);
    if (state?.state === 'HALF_OPEN') state.state = 'OPEN';
  }

  recordSuccess(provider: string): void {
    this.states.set(provider, { state: 'CLOSED', failures: 0, openedAt: 0 });
  }

  recordHardFailure(provider: string, nowMs = Date.now()): CircuitState {
    const entry = this.states.get(provider) ?? { state: 'CLOSED' as CircuitState, failures: 0, openedAt: 0 };
    entry.failures += 1;
    if (entry.state === 'HALF_OPEN' || entry.failures >= this.failureThreshold) {
      entry.state = 'OPEN';
      entry.openedAt = nowMs;
    }
    this.states.set(provider, entry);
    return entry.state;
  }

  getState(provider: string): CircuitState {
    return this.states.get(provider)?.state ?? 'CLOSED';
  }
}
