                                                           

export class ProviderCircuitBreaker {
                   failureThreshold        ;
                   cooldownMs        ;
                   states = new Map                                                                     ();

  constructor(failureThreshold = 5, cooldownMs = 600_000) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
  }

  canCall(provider        , nowMs = Date.now())          {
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

  cancelProbe(provider        ) {
    const state = this.states.get(provider);
    if (state?.state === 'HALF_OPEN') state.state = 'OPEN';
  }

  recordSuccess(provider        )       {
    this.states.set(provider, { state: 'CLOSED', failures: 0, openedAt: 0 });
  }

  recordHardFailure(provider        , nowMs = Date.now())               {
    const entry = this.states.get(provider) ?? { state: 'CLOSED'                , failures: 0, openedAt: 0 };
    entry.failures += 1;
    if (entry.state === 'HALF_OPEN' || entry.failures >= this.failureThreshold) {
      entry.state = 'OPEN';
      entry.openedAt = nowMs;
    }
    this.states.set(provider, entry);
    return entry.state;
  }

  getState(provider        )               {
    return this.states.get(provider)?.state ?? 'CLOSED';
  }
}


//# sourceURL=packages\governance\src\circuit-breaker.ts