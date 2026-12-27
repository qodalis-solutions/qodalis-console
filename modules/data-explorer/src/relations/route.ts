/** The route of a line when the layout's own does not apply (a box was moved): an orthogonal path that keeps out of the other boxes where it can. */
import { simplify, type Point, type Rect, type RoutedEdge, type Side } from './geometry';

const STUB = 22;
const MARGIN = 9;

function hits(a: Point, b: Point, rect: Rect): boolean {
  const lowX = Math.min(a.x, b.x);
  const highX = Math.max(a.x, b.x);
  const lowY = Math.min(a.y, b.y);
  const highY = Math.max(a.y, b.y);
  return highX > rect.x - MARGIN && lowX < rect.x + rect.width + MARGIN && highY > rect.y - MARGIN && lowY < rect.y + rect.height + MARGIN;
}

function clear(points: Point[], obstacles: readonly Rect[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) for (const rect of obstacles) if (hits(points[i], points[i + 1], rect)) return false;
  return true;
}

/**
 * A line between two boxes, from the row at `fromY` of `from` to the row at `toY` of `to`. The sides facing each other are
 * used when the boxes are apart; otherwise both lines leave by the right. The vertical run is moved sideways until the
 * path is clear of `others`; with no clear path the middle one is kept.
 */
export function routeBetween(id: string, from: Rect, to: Rect, fromY: number, toY: number, others: readonly Rect[]): RoutedEdge {
  const ay = from.y + fromY;
  const by = to.y + toY;
  let fromSide: Side;
  let toSide: Side;
  if (from.x >= to.x + to.width + STUB) {
    fromSide = 'left';
    toSide = 'right';
  } else if (to.x >= from.x + from.width + STUB) {
    fromSide = 'right';
    toSide = 'left';
  } else {
    fromSide = 'right';
    toSide = 'right';
  }
  const ax = fromSide === 'left' ? from.x : from.x + from.width;
  const bx = toSide === 'left' ? to.x : to.x + to.width;
  const candidates: number[] = [];
  if (fromSide === toSide) {
    const base = fromSide === 'right' ? Math.max(ax, bx) + STUB : Math.min(ax, bx) - STUB;
    const step = fromSide === 'right' ? 14 : -14;
    for (let i = 0; i < 12; i++) candidates.push(base + i * step);
  } else {
    const low = Math.min(ax, bx) + STUB * 0.6;
    const high = Math.max(ax, bx) - STUB * 0.6;
    const mid = (ax + bx) / 2;
    candidates.push(mid);
    for (let d = 14; mid - d >= low || mid + d <= high; d += 14) {
      if (mid - d >= low) candidates.push(mid - d);
      if (mid + d <= high) candidates.push(mid + d);
    }
  }
  let chosen = candidates[0];
  for (const x of candidates) {
    if (clear([{ x: ax, y: ay }, { x, y: ay }, { x, y: by }, { x: bx, y: by }], others)) {
      chosen = x;
      break;
    }
  }
  const points = simplify([{ x: ax, y: ay }, { x: chosen, y: ay }, { x: chosen, y: by }, { x: bx, y: by }]);
  return { id, points, fromSide, toSide, self: false };
}

/** A route moved by (dx, dy): a loop follows its box. */
export function shiftRoute(route: RoutedEdge, dx: number, dy: number): RoutedEdge {
  return dx === 0 && dy === 0 ? route : { ...route, points: route.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
}

/** The SVG path of a route, its corners rounded by `radius`. */
export function pathOf(points: readonly Point[], radius = 9): string {
  if (points.length === 0) return '';
  let d = `M${round(points[0].x)} ${round(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    const next = points[i + 1];
    if (!next) {
      d += `L${round(p.x)} ${round(p.y)}`;
      continue;
    }
    const inLen = Math.hypot(p.x - prev.x, p.y - prev.y);
    const outLen = Math.hypot(next.x - p.x, next.y - p.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 1) {
      d += `L${round(p.x)} ${round(p.y)}`;
      continue;
    }
    const a = { x: p.x - ((p.x - prev.x) / inLen) * r, y: p.y - ((p.y - prev.y) / inLen) * r };
    const b = { x: p.x + ((next.x - p.x) / outLen) * r, y: p.y + ((next.y - p.y) / outLen) * r };
    d += `L${round(a.x)} ${round(a.y)}Q${round(p.x)} ${round(p.y)} ${round(b.x)} ${round(b.y)}`;
  }
  return d;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The crow's foot (the many end) and the bar (the one end) at a point on a side of a box, as one path each. */
export function endMarks(point: Point, side: Side): { foot: string; bar: string } {
  const n = side === 'left' ? -1 : 1;
  const x = point.x;
  const y = point.y;
  const foot = `M${round(x + n * 13)} ${round(y)}L${round(x)} ${round(y - 6)}M${round(x + n * 13)} ${round(y)}L${round(x)} ${round(y)}M${round(x + n * 13)} ${round(y)}L${round(x)} ${round(y + 6)}`;
  const bar = `M${round(x + n * 9)} ${round(y - 5)}L${round(x + n * 9)} ${round(y + 5)}`;
  return { foot, bar };
}
