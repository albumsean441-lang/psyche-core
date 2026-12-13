/**
 * Typed HTTP/WS API Contract for Standalone Management & Research WebUI
 * Served by `packages/api-server` under single-writer `CompanionStorage` invariants.
 */

export interface WebUiRouteTable {
  readonly 'GET /api/companion/health': {
    readonly status: string;
    readonly version: string;
    readonly uptimeSec: number;
    readonly sidecarReady: boolean;
    readonly imTransportConnected?: boolean | null;
    readonly authRequired: boolean;
    readonly guardrailMode: string;
    readonly strictPrivacyIsolation: boolean;
    readonly decisionBackend: string;
    readonly reasoningEffort: string | null;
    readonly defaultRoleId: string;
    readonly dbKind: 'memory' | 'file';
    readonly staticReady: boolean;
  };
  readonly 'GET /api/companion/overview': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/roles': readonly {
    readonly roleId: string;
    readonly displayName: string;
    readonly activeL0Rev: number;
    readonly lifeState?: Readonly<Record<string, unknown>> | null;
  }[];
  readonly 'GET /api/companion/l0': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/memories': readonly {
    readonly memId: string;
    readonly kind: string;
    readonly title: string;
    readonly status: string;
  }[];
  readonly 'GET /api/companion/atoms': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/profiles': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/recall-traces': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/recall-edges': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/conflicts': readonly {
    readonly conflictId: string;
    readonly status: string;
    readonly preVerdict: string | null;
  }[];
  readonly 'GET /api/companion/evolution': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/context': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/governance/snapshots': readonly {
    readonly thetaHash: string;
    readonly isSilentUndatedShift: boolean;
    readonly authorEffectiveAt: string;
  }[];
  readonly 'GET /api/companion/governance/observations': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/experiments': readonly {
    readonly runId: string;
    readonly name: string;
    readonly status: string;
  }[];
  readonly 'GET /api/companion/sna': {
    readonly meta: Readonly<Record<string, unknown>>;
    readonly nodes: readonly unknown[];
    readonly edges: readonly unknown[];
  };
  readonly 'GET /api/companion/tickets': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/config': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/rsi/state': Readonly<Record<string, unknown>>;
  readonly 'GET /api/companion/rsi/map-elites': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/cognitive/user-models': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/cognitive/crystals': readonly Readonly<Record<string, unknown>>[];
  readonly 'GET /api/companion/cognitive/skills': readonly Readonly<Record<string, unknown>>[];
}
