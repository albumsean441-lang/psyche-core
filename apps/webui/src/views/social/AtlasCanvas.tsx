import { memo, useMemo, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../Visuals';
import type { SnaEdge, SnaNode } from '../../types/protocol';
import { incident, kinds, placeNodes, radius, tense, type Layout, type Point, type Scene } from './graph';
import { placeLabels, type Marker } from './labels';
import { useViewport } from './useViewport';

export type Display = { names: boolean; arrows: boolean; ambience: boolean };
interface Props {
  scene: Scene;
  reference?: Scene;
  layout: Layout;
  center: string;
  selected?: string;
  edge?: SnaEdge;
  speaker?: string;
  display: Display;
  onPick: (id?: string, edge?: SnaEdge) => void;
}

const peach = '#ffd09e';
const rose = '#f5919d';
const lavender = '#bdadff';
export function nodeColor(n: SnaNode) {
  return n.role === 'ai_agent' ? peach : n.role === 'bystander' ? '#8dd6cf' :
    [lavender, '#eda6cb', '#83bfef', '#abd4a5'][Math.abs(n.community ?? 0) % 4];
}

function edgePath(a: Point, b: Point, ra: number, rb: number, center: Point, chord: boolean, parallel: boolean) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1) return `M${a.x - ra} ${a.y}c-65 -74 90 -74 ${ra * 2} 0`;
  const pull = chord ? .72 : 0;
  const bend = (chord ? .055 : .095) + (parallel ? Math.min(.45, 42 / Math.max(1, Math.hypot(dx, dy))) : 0);
  const c = {
    x: (a.x + b.x) / 2 * (1 - pull) + center.x * pull - dy * bend,
    y: (a.y + b.y) / 2 * (1 - pull) + center.y * pull + dx * bend,
  };
  const tip = (p: Point, r: number) => {
    const f = Math.min(.46, (r + 3) / Math.max(1, Math.hypot(c.x - p.x, c.y - p.y)));
    return `${p.x + (c.x - p.x) * f} ${p.y + (c.y - p.y) * f}`;
  };
  return `M${tip(a, ra)} Q${c.x} ${c.y} ${tip(b, rb)}`;
}

function download(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const { width, height } = svg.getBoundingClientRect();
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  copy.setAttribute('style', 'background:#161521');
  // Only visible shapes and labels go into the file, never hidden identifiers or conversation snippets.
  copy.querySelectorAll('title, [data-hit]').forEach(el => el.remove());
  copy.querySelectorAll('*').forEach(el => {
    for (const a of ['data-node', 'data-edge', 'tabindex', 'role', 'aria-label', 'aria-pressed']) el.removeAttribute(a);
  });
  const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'PsycheCore-social.svg';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const Sky = memo(function Sky({ w, h }: { w: number; h: number }) {
  return (
    <g pointerEvents="none" aria-hidden="true">
      <defs>
        <radialGradient id="starlight">
          <stop stopColor="#433047" stopOpacity=".66" />
          <stop offset="1" stopColor="#221e35" stopOpacity="0" />
        </radialGradient>
        <pattern id="starfield" width="251" height="197" patternUnits="userSpaceOnUse">
          {Array.from({ length: 36 }, (_, i) => (
            <circle key={i} cx={(i * 41 + i * i * 127) % 251} cy={(i * 59 + i * i * 13) % 197}
              r={i % 5 ? .55 : .95} fill="#ffe9dc" opacity={.12 + i % 6 * .044} />
          ))}
        </pattern>
      </defs>
      <rect width={w} height={h} fill="url(#starlight)" />
      <rect width={w} height={h} fill="url(#starfield)" />
      <g fill="none" stroke="#e3cbe8" transform={`translate(${w / 2} ${h / 2})`}>
        {[.24, .42, .425, .67].map((r, i) =>
          <circle key={r} r={Math.min(w, h) * r} strokeOpacity={i === 1 ? .105 : .055} strokeDasharray={i === 1 ? '1 5' : 'none'} />)}
        <path d={`M${-w / 2} 0H${w / 2}M0 ${-h / 2}V${h / 2}`} strokeOpacity=".045" strokeDasharray="3 6"/>
      </g>
    </g>
  );
});

function enter(e: KeyboardEvent<SVGGElement>, action: () => void) {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); }
}

export function AtlasCanvas({ scene, reference, layout, center, selected, edge, speaker, display, onPick }: Props) {
  const [hover, setHover] = useState<string>();
  const [overEdge, setOverEdge] = useState<SnaEdge>();
  const { svg, camera, size: { w, h }, adjustments, zoom, reset, handlers } =
    useViewport((id, index) => onPick(id, index == null ? undefined : scene.edges[index]));
  const { nodes, edges } = scene;
  const base = reference ?? scene;
  const positions = useMemo(() => placeNodes(base, layout, center), [base, layout, center]);
  const parallels = useMemo(() => new Set(edges.filter(e => e.count != null && e.kind === 'reply')
    .map(e => e.source + ':' + e.target)), [edges]);
  const geometry = useMemo(() => {
    const points = [...positions.values()];
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const x1 = Math.min(0, ...xs), x2 = Math.max(0, ...xs), y1 = Math.min(0, ...ys), y2 = Math.max(0, ...ys);
    const distances = points.map(p => Math.hypot(p.x, p.y));
    const orbit = Math.max(1, ...distances);
    const normal = layout === 'network';
    const inset = layout === 'chord' && w > 440 ? 88 : w < 440 ? 34 : 62;
    const kx = (w - 2 * inset) / (normal ? Math.max(1, x2 - x1) : 2 * orbit);
    const ky = (h - 92) / (normal ? Math.max(1, y2 - y1) : 2 * orbit);
    const k = Math.max(.01, Math.min(kx, ky));
    const origin = { x: w / 2 + camera.x, y: h / 2 + camera.y };
    const sx = Math.min(kx, k * (normal ? (reference ? 2.5 : 1.6) : layout === 'circle' ? 1.7 : 1));
    const sy = Math.min(ky, k * (normal ? 1.2 : layout === 'circle' ? 1.25 : 1));
    const out = new Map<string, Marker>();
    for (const node of nodes) {
      const p = positions.get(node.id)!;
      const d = adjustments.get(node.id);
      out.set(node.id, {
        x: origin.x + ((p.x - (normal ? (x1 + x2) / 2 : 0)) * sx + (d?.x ?? 0)) * camera.k,
        y: origin.y + ((p.y - (normal ? (y1 + y2) / 2 : 0)) * sy + (d?.y ?? 0)) * camera.k,
        r: radius(node, nodes.length) * Math.min(1.6, Math.sqrt(camera.k)), node,
      });
    }
    const orbits = normal ? [] : Array.from(new Set(distances.map(Math.round))).filter(r => r > 0)
      .map(r => ({ rx: r * sx * camera.k, ry: r * sy * camera.k }));
    return { origin, out, orbits };
  }, [positions, nodes, reference, layout, w, h, camera, adjustments]);
  const hovered = hover && geometry.out.has(hover) ? hover : undefined;
  const focusEdge = overEdge && edges.includes(overEdge) ? overEdge : (hovered || speaker ? undefined : edge);
  const focusNode = hovered ?? speaker ?? (focusEdge ? undefined : selected);
  const neighbors = new Set<string>();
  for (const e of edges) {
    if (focusEdge === e || (focusNode && incident(e, focusNode))) {
      neighbors.add(e.source);
      neighbors.add(e.target);
    }
  }
  const active = focusEdge != null || focusNode != null;
  const { out, origin } = geometry;
  const chord = layout === 'chord';
  const focused = new Set(focusEdge ? [focusEdge.source, focusEdge.target] : focusNode ? [focusNode] : []);
  const compact = nodes.length > 14 && camera.k < 1.35;
  const labels = placeLabels(out, focused, w, h, compact, display.names, chord ? origin : undefined);
  // Keep selected connections above incidental crossings, including their pointer hit areas.
  // Hover changes color only, never the hit order.
  const ordered = useMemo(() => {
    const rank = (e: SnaEdge) => e === edge ? 2 : (selected && incident(e, selected)) ? 1 : 0;
    return edges.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e));
  }, [edges, edge, selected]);
  return (
    <div className="atlas-canvas">
      <svg ref={svg} className="field-map" viewBox={`0 0 ${w} ${h}`}
        aria-label="社交关系图，拖动节点或画布，滚轮或双指缩放，点击空白回到全图"
        {...handlers} onPointerLeave={() => { setHover(undefined); setOverEdge(undefined); }}>
        {display.ambience && <Sky w={w} h={h} />}
        <defs>
          {[lavender, rose, peach].map((color, i) => (
            <marker id={`atlas-tip-${i}`} key={color} viewBox="0 0 8 8" refX="7" refY="4"
              markerWidth="7" markerHeight="7" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0 0 8 4 0 8 2 4Z" fill={color} />
            </marker>
          ))}
        </defs>
        {geometry.orbits.map(({ rx, ry }) =>
          <ellipse key={rx} cx={origin.x} cy={origin.y} rx={rx} ry={ry} fill="none" stroke="#bba3cc" strokeOpacity=".35" strokeDasharray="2 4" />)}
        {ordered.map(({ e, i }) => {
          const a = out.get(e.source)!, b = out.get(e.target)!;
          const picked = focusEdge === e;
          const related = picked || !!(focusNode && incident(e, focusNode));
          const d = edgePath(a, b, a.r, b.r, origin, chord,
            e.kind === 'mention' && parallels.has(e.source + ':' + e.target));
          const warm = e.count != null ? e.kind === 'mention' : picked;
          const color = warm ? peach : tense(e) ? rose : lavender;
          const name = `${a.node.label} → ${b.node.label} · ${kinds[e.kind]}`;
          return (
            <g key={i} data-edge={i} className="field-edge" tabIndex={0} role="button" aria-label={name}
              aria-pressed={edge === e} onKeyDown={ev => enter(ev, () => onPick(undefined, e))}
              onPointerEnter={() => setOverEdge(e)} onPointerLeave={() => setOverEdge(undefined)}
              opacity={active && !related ? .26 : picked ? 1 : related ? .88 : .62}>
              <title>{e.count != null ? `${name} · ${e.count} 次` : `${name} · 权重 ${e.weight.toFixed(2)}`}</title>
              <path d={d} fill="none" stroke="transparent" strokeWidth="11" data-hit="" />
              <path d={d} fill="none" stroke={color} strokeLinecap="round"
                strokeWidth={(picked ? 2 : .65) + e.weight * 1.5}
                strokeDasharray={e.kind === 'gaze' ? '3 5' : undefined}
                markerEnd={display.arrows ? `url(#atlas-tip-${warm ? 2 : tense(e) ? 1 : 0})` : undefined} />
            </g>
          );
        })}
        {nodes.map(node => {
          const { x, y, r } = out.get(node.id)!;
          const picked = node.id === focusNode || !!(focusEdge && incident(focusEdge, node.id));
          const dim = active && !picked && !neighbors.has(node.id);
          const color = nodeColor(node);
          const label = labels.get(node.id);
          return (
            <g key={node.id} data-node={node.id} className="field-node" role="button" tabIndex={0}
              aria-label={node.label} aria-pressed={node.id === selected} opacity={dim ? .53 : 1}
              transform={`translate(${x} ${y})`} onKeyDown={ev => enter(ev, () => onPick(node.id))}
              onPointerEnter={() => setHover(node.id)} onPointerLeave={() => setHover(undefined)}>
              <title>{`${node.label} · ${node.turnCount} ${node.peer ? '次' : '轮'}`}</title>
              <circle r={Math.max(17, r + 6)} fill="transparent" data-hit="" />
              {display.ambience && <circle r={r * 1.9} fill={color} opacity={picked ? .09 : .038} />}
              {picked && <circle r={r + 6} stroke={color} fill="none" strokeOpacity=".72" strokeDasharray="1 3" />}
              <circle r={r} fill="#1f1b2c" stroke={color} strokeWidth={picked ? 1.8 : 1} strokeOpacity={picked ? 1 : .74} />
              {node.role === 'ai_agent' ?
                <path d={`M0 ${-r * .68} L${r * .47} 0 0 ${r * .68} ${-r * .47} 0Z`} fill={color} /> :
                <circle r={r * .49} fill={color} />}
              {label &&
                <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central"
                  fill={picked ? color : '#f4ecf4'} fontSize={label.size}
                  stroke="#191723" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke"
                  fontFamily="Segoe UI, Microsoft YaHei, sans-serif" fontWeight={picked ? 650 : 500}>
                  {label.text}
                </text>}
            </g>
          );
        })}
      </svg>
      {!nodes.length && <div className="atlas-empty">没有符合条件的连线</div>}
      <div className="map-tools">
        <div>
          <button title="放大" onClick={() => zoom(1.25)}><Icon name="plus" size={16} /></button>
          <button title="恢复原始缩放" onClick={() => zoom(1 / camera.k)}>{Math.round(camera.k * 100)}%</button>
          <button title="缩小" onClick={() => zoom(.8)}><Icon name="minus" size={16} /></button>
          <button title="复位画布和节点" onClick={reset}><Icon name="refresh" size={15} /></button>
        </div>
        <button title="导出当前视图 SVG，包含可见姓名" disabled={!nodes.length} onClick={() => svg.current && download(svg.current)}>
          <Icon name="download" size={16} /> SVG
        </button>
      </div>
    </div>
  );
}
