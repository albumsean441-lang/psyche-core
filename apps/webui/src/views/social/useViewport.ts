import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import type { Point } from './graph';

const identity = { x: 0, y: 0, k: 1 };
type Camera = typeof identity;
type Gesture = { origin: Point; node?: string; edge?: number; moved: boolean };
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function scaleAt(old: Camera, factor: number, anchor: Point, target = anchor) {
  const k = Math.max(.35, Math.min(5, old.k * factor));
  return { k, x: target.x - (anchor.x - old.x) * k / old.k, y: target.y - (anchor.y - old.y) * k / old.k };
}

// Coordinates are in CSS pixels relative to the viewport center. Zooming keeps the
// point under the pointer in place, including when a two-finger gesture also pans.
export function useViewport(activate: (node?: string, edge?: number) => void) {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 680, h: 420 });
  const [camera, setCamera] = useState(identity);
  const [adjustments, setAdjustments] = useState(new Map<string, Point>());
  const fingers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | undefined>(undefined);

  useEffect(() => {
    const el = svg.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ w: width, h: height });
    });
    observer.observe(el);
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const p = { x: e.clientX - r.x - r.width / 2, y: e.clientY - r.y - r.height / 2 };
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      setCamera(old => scaleAt(old, Math.exp(-Math.max(-250, Math.min(delta, 250)) * .0016), p));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { observer.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, []);

  const zoom = (factor: number) => setCamera(old => scaleAt(old, factor, { x: 0, y: 0 }));
  const reset = () => { setCamera(identity); setAdjustments(new Map()); };
  const locate = (event: ReactPointer<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.x - box.width / 2, y: event.clientY - box.y - box.height / 2 };
  };
  const down = (event: ReactPointer<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const origin = locate(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, origin);
    const target = (event.target as Element).closest<SVGElement>('[data-node], [data-edge]');
    gesture.current = fingers.current.size > 1 ? { origin, moved: true } : {
      origin, moved: false, node: target?.dataset.node,
      edge: target?.dataset.edge == null ? undefined : Number(target.dataset.edge),
    };
  };
  const move = (event: ReactPointer<SVGSVGElement>) => {
    const drag = gesture.current;
    const points = fingers.current;
    const last = points.get(event.pointerId);
    if (!last || !drag) return;
    const p = locate(event);
    if (!drag.moved && distance(p, drag.origin) < 4) return;
    drag.moved = true;
    points.set(event.pointerId, p);
    if (points.size > 1) {
      const other = [...points.entries()].find(([id]) => id !== event.pointerId)![1];
      const ratio = distance(p, other) / Math.max(1, distance(last, other));
      setCamera(old => scaleAt(old, ratio, mid(last, other), mid(p, other)));
    } else if (drag.node) {
      const id = drag.node;
      setAdjustments(old => {
        const prev = old.get(id) ?? { x: 0, y: 0 };
        return new Map(old).set(id, { x: prev.x + (p.x - last.x) / camera.k, y: prev.y + (p.y - last.y) / camera.k });
      });
    } else {
      setCamera(old => ({ ...old, x: old.x + p.x - last.x, y: old.y + p.y - last.y }));
    }
  };
  const end = (event: ReactPointer<SVGSVGElement>) => {
    if (!fingers.current.delete(event.pointerId) || fingers.current.size > 0) return;
    const drag = gesture.current;
    gesture.current = undefined;
    if (event.type === 'pointerup' && drag && !drag.moved) activate(drag.node, drag.edge);
  };
  return {
    svg, size, camera, adjustments, zoom, reset,
    handlers: { onPointerDown: down, onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end },
  };
}
