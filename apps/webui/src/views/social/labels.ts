import type { SnaNode } from '../../types/protocol';
import type { Point } from './graph';

export type Marker = Point & { r: number; node: SnaNode };
type Label = Point & { text: string; size: number };
type Box = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function fit(value: string, size: number, limit: number) {
  const chars = Array.from(value);
  let width = 0;
  for (let i = 0; i < chars.length; i++) {
    const next = width + (/^[A-Za-z0-9 ._-]$/.test(chars[i]) ? .68 : 1.05) * size;
    if (next + (i + 1 < chars.length ? size : 0) > limit) {
      return { text: chars.slice(0, i).join('') + '…', width: width + size };
    }
    width = next;
  }
  return { text: value, width };
}

// Lay labels out in screen pixels. A full name remains available in the inspector.
// Keep clear of node hit areas, starting with the selected member or endpoints.
export function placeLabels(points: ReadonlyMap<string, Marker>, focused: ReadonlySet<string>,
  w: number, h: number, compact: boolean, showNames: boolean, ringCenter?: Point) {
  const labels = new Map<string, Label>();
  const occupied: Box[] = [];
  const visible = [...points.values()].filter(({ x, y }) => x >= 0 && x <= w && y >= 0 && y <= h);
  for (const { x, y, r } of visible) {
    const d = Math.max(12, r + 3);
    occupied.push({ left: x - d, right: x + d, top: y - d, bottom: y + d });
  }
  const priority = ({ node }: Marker) => focused.has(node.id) ? 3 : node.role === 'ai_agent' ? 2 : node.weight;
  visible.sort((a, b) => priority(b) - priority(a));
  for (const { node, x, y, r } of visible) {
    const prominent = focused.has(node.id);
    if (!showNames && !prominent) continue;
    if (!prominent && labels.size > w * h / 850) break;
    const size = prominent ? 15 : compact ? 11 : 13;
    const { text, width } = fit(node.label || node.id, size, compact ? 56 : w < 440 ? 68 : 114);
    const hw = width / 2 + 4, hh = size / 2 + 3;
    const gap = Math.max(r + 7, 15);
    const dir = x >= (ringCenter?.x ?? w / 2) ? 1 : -1;
    const top = ringCenter && y < ringCenter.y;
    const vertical = [[0, (top ? -1 : 1) * (gap + hh)], [0, (top ? 1 : -1) * (gap + hh)]];
    const lateral = [[dir * (gap + hw), 0], [-dir * (gap + hw), 0]];
    const side = ringCenter && Math.abs(x - ringCenter.x) > Math.abs(y - ringCenter.y) * .62;
    const candidates = side ? [...lateral, ...vertical] : [...vertical, ...lateral];
    for (const [dx, dy] of candidates) {
      const cx = dx ? x + dx : Math.max(hw + 1, Math.min(w - hw - 1, x));
      const cy = y + dy;
      const box = { left: cx - hw, right: cx + hw, top: cy - hh, bottom: cy + hh };
      if (box.left < 0 || box.right > w || box.top < 0 || box.bottom > h) continue;
      if (occupied.some(other => overlaps(box, other))) continue;
      occupied.push(box);
      labels.set(node.id, { text, size, x: cx - x, y: cy - y });
      break;
    }
  }
  return labels;
}
