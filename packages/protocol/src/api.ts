/**
 * Typed HTTP/WS API Contract for Standalone Management & Research WebUI
 */

export interface WebUiRouteTable {
  readonly 'GET /api/companion/health': { readonly status: string; readonly sidecarReady: boolean };
  readonly 'GET /api/companion/roles': readonly { readonly roleId: string; readonly displayName: string; readonly activeL0Rev: number }[];
  readonly 'GET /api/companion/memories': readonly { readonly memId: string; readonly kind: string; readonly title: string; readonly status: string }[];
  readonly 'GET /api/companion/conflicts': readonly { readonly conflictId: string; readonly status: string; readonly preVerdict: string | null }[];
  readonly 'GET /api/companion/governance/snapshots': readonly { readonly thetaHash: string; readonly isSilentUndatedShift: boolean; readonly authorEffectiveAt: string }[];
  readonly 'GET /api/companion/experiments': readonly { readonly runId: string; readonly name: string; readonly status: string }[];
  readonly 'GET /api/companion/sna': { readonly meta: Readonly<Record<string, unknown>>; readonly nodes: readonly unknown[]; readonly edges: readonly unknown[] };
}
