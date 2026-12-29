import type { SnaEdge, SnaFieldGraph, SnaNode, TurnMetricRecord } from '../../types/protocol';

export type Layout = 'network' | 'circle' | 'chord';
export type Filter = 'all' | SnaEdge['kind'] | 'tense';
export type Point = { x: number; y: number };
export type Scene = { nodes: readonly SnaNode[]; edges: readonly SnaEdge[] };

export const kinds = { mention: '提及', reply: '回复', gaze: '注视', conflict_probe: '试探' };
export const tense = (edge: SnaEdge) => edge.kind === 'conflict_probe' || (edge.tension ?? 0) >= 0.45;
export const opposite = (edge: SnaEdge, id: string) => edge.source === id ? edge.target : edge.source;
export const incident = (edge: SnaEdge, id: string) => edge.source === id || edge.target === id;

// Reachability for the circle ignores direction. Rendering and inspection keep every directed edge.
export function selectScene(graph: Scene, layout: Layout, center: string, depth: 1 | 2, filter: Filter): Scene {
  const ids = new Set(graph.nodes.map(n => n.id));
  const valid = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target) &&
    (filter === 'all' || (filter === 'tense' ? tense(e) : e.kind === filter)));
  if (layout !== 'circle' && filter === 'all') return { nodes: graph.nodes, edges: valid };
  const kept = new Set<string>();
  if (layout === 'circle') {
    kept.add(center);
    for (let step = 0; step < depth; step++) {
      const previous = new Set(kept);
      for (const e of valid) {
        if (previous.has(e.source)) kept.add(e.target);
        if (previous.has(e.target)) kept.add(e.source);
      }
    }
  } else {
    for (const e of valid) { kept.add(e.source); kept.add(e.target); }
  }
  return {
    nodes: graph.nodes.filter(n => kept.has(n.id)),
    edges: valid.filter(e => kept.has(e.source) && kept.has(e.target)),
  };
}

// Observations and the aggregate graph cover different windows. A time step can spotlight a
// speaker, but cannot reconstruct historical edges or name the target of a human message.
export function matchedTurns(graph: SnaFieldGraph, turns: readonly TurnMetricRecord[]) {
  const people = new Set(graph.nodes.filter(n => n.role !== 'ai_agent').map(n => n.id));
  const agents = new Set(graph.nodes.filter(n => n.role === 'ai_agent').map(n => n.id));
  return turns.filter(t => {
    if (!people.has(t.speakerId)) return false;
    if (graph.meta.source !== 'confirmed_role_replies') return true;
    return !!t.observedRoleId && agents.has(t.observedRoleId) &&
      (graph.meta.audienceId === 'all_audiences' || graph.meta.audienceId === t.audienceId);
  }).sort((a, b) => a.turnNo - b.turnNo);
}

export function shortName(label: string, count: number) {
  const chars = Array.from(label);
  return chars.length <= count ? label : chars.slice(0, count - 1).join('') + '…';
}

export function radius(node: SnaNode, count: number) {
  const scale = count > 36 ? .58 : count > 14 ? .77 : 1;
  return (node.role === 'ai_agent' ? 18 : 7 + 6 * Math.min(1, Math.max(0, node.weight))) * scale;
}

function ring(out: Map<string, Point>, nodes: readonly SnaNode[], distance: number, angle: number) {
  nodes.forEach((node, i) => {
    const a = angle + i * Math.PI * 2 / nodes.length;
    out.set(node.id, { x: distance * Math.cos(a), y: distance * Math.sin(a) });
  });
}

// Deterministic initial positions and bounded force relaxation. Stable between renders and
// while stepping through observations. No idle simulation or per-frame quadratic work.
export function placeNodes(scene: Scene, layout: Layout, center: string): Map<string, Point> {
  const out = new Map<string, Point>();
  const { nodes, edges } = scene;
  if (!nodes.length) return out;
  const byCommunity = [...nodes].sort((a, b) => (a.community ?? 0) - (b.community ?? 0) || b.weight - a.weight);
  if (layout === 'chord') {
    ring(out, byCommunity, nodes.length === 1 ? 0 : Math.max(176, nodes.length * 7), -Math.PI / 2);
    return out;
  }
  if (layout === 'circle') {
    const direct = new Set(edges.filter(e => incident(e, center)).map(e => opposite(e, center)));
    const neighbors = byCommunity.filter(n => n.id !== center && direct.has(n.id));
    const outer = byCommunity.filter(n => n.id !== center && !direct.has(n.id));
    const r = Math.max(outer.length ? 106 : 176, neighbors.length * 8);
    out.set(center, { x: 0, y: 0 });
    ring(out, neighbors, r, neighbors.length <= 2 ? -.18 : -1.32);
    ring(out, outer, Math.max(r + 94, outer.length * 8), neighbors.length <= 2 ? -1.88 : -.16);
    return out;
  }
  const hub = nodes.find(n => n.role === 'ai_agent') ?? byCommunity[0];
  out.set(hub.id, { x: 0, y: 0 });
  const others = byCommunity.filter(n => n.id !== hub.id);
  const movable = others.map((node, index) => {
    const angle = index * 2.399963 + .5;
    const r = 115 + Math.sqrt(index) * 42;
    const p = { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
    out.set(node.id, p);
    return p;
  });
  // Oversized local imports keep a linear-time spiral layout.
  if (nodes.length > 120) return out;
  const points = [...movable, out.get(hub.id)!];
  const index = new Map([...others, hub].map((node, i) => [node.id, i]));
  const links = edges.map(e => ({ a: index.get(e.source)!, b: index.get(e.target)!, weight: e.weight }));
  const spread = Math.max(1, Math.sqrt(nodes.length / 8));
  for (let i = 0; i < 100; i++) {
    const delta = points.map(p => ({ x: -p.x * .022, y: -p.y * .032 }));
    const push = (a: number, b: number, force: (dist: number) => number) => {
      const dx = points[a].x - points[b].x, dy = points[a].y - points[b].y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const f = force(d) / d;
      delta[a].x += dx * f;
      delta[a].y += dy * f;
      delta[b].x -= dx * f;
      delta[b].y -= dy * f;
    };
    for (let a = 0; a < movable.length; a++) {
      for (let b = a + 1; b < points.length; b++) {
        push(a, b, d => 65000 / (d * d) + Math.max(0, 97 - d) * .26);
      }
    }
    for (const { a, b, weight } of links) {
      push(a, b, d => ((230 - 83 * weight) * spread - d) * .11);
    }
    movable.forEach((p, j) => {
      const { x, y } = delta[j];
      const step = Math.min(.86, (12 - i * .11) / Math.max(1, Math.hypot(x, y)));
      p.x += step * x;
      p.y += step * y;
    });
  }
  return out;
}
