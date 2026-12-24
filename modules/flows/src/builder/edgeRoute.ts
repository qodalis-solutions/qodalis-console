import type { FlowDefinition } from '../types';
import { NODE_HEIGHT, NODE_WIDTH } from './autoLayout';

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

/** The distance a line keeps from the cards it passes, and where it turns. */
const MARGIN = 14;
const STEP = 7;
const RADIUS = 8;

/** The cards of a definition as rectangles (those with a position). */
export const cardRects = (def: FlowDefinition): Rect[] =>
  def.nodes.filter(n => n.position).map(n => ({ x: n.position!.x, y: n.position!.y, width: NODE_WIDTH, height: NODE_HEIGHT }));

const hitsVertical = (x: number, y1: number, y2: number, rects: readonly Rect[], skip: (r: Rect) => boolean) => {
  const [a, b] = y1 < y2 ? [y1, y2] : [y2, y1];
  return rects.some(r => !skip(r) && x > r.x - MARGIN && x < r.x + r.width + MARGIN && b > r.y - 2 && a < r.y + r.height + 2);
};

/**
 * The corners of an orthogonal route from a source port (leaving downwards) to a target's top (entering downwards).
 * The horizontal runs sit in the gaps between rows of cards, the vertical run in a free column between cards (the one
 * nearest the straight line), so a line never passes under a card. An edge that goes up (the return of a loop) is taken
 * round the right of everything in its way; `lane` (0, 1, 2, ...) staggers the horizontal runs of edges that share a gap.
 */
export function routeEdge(source: Point, target: Point, rects: readonly Rect[], opts: { lane?: number; backSide?: 'left' | 'right' } = {}): Point[] {
  const lane = (opts.lane ?? 0) % 5;
  const sx = source.x;
  const tx = target.x;
  const own = (r: Rect) => (sx >= r.x && sx <= r.x + r.width && Math.abs(source.y - (r.y + r.height)) < 2) || (tx >= r.x && tx <= r.x + r.width && Math.abs(target.y - r.y) < 2);
  const y1 = source.y + 18 + lane * STEP;
  const y2 = target.y - 18 - lane * STEP;

  if (target.y - source.y >= 2 * 18 + 8 && y1 < y2) {
    if (Math.abs(sx - tx) < 1 && !hitsVertical(sx, source.y, target.y, rects, own)) return [source, target];
    // Candidate columns: the two ports, then the middle of every gap between the cards in the rows between
    const lo = source.y;
    const hi = target.y;
    const between = rects.filter(r => !own(r) && r.y + r.height > lo && r.y < hi);
    const edges = new Set<number>([sx, tx]);
    const sorted = between.map(r => [r.x - MARGIN - 4, r.x + r.width + MARGIN + 4] as const);
    for (const [l, r] of sorted) { edges.add(l); edges.add(r); }
    const want = (sx + tx) / 2;
    const candidates = [...edges].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
    const free = candidates.find(x => !hitsVertical(x, y1, y2, between, () => false));
    const xc = free ?? Math.max(...between.map(r => r.x + r.width), sx, tx) + MARGIN + 4;
    return simplify([source, { x: sx, y: y1 }, { x: xc, y: y1 }, { x: xc, y: y2 }, { x: tx, y: y2 }, target]);
  }

  // Back (or sideways) edge: down out of the source, round the side, in from above the target
  const top = Math.min(target.y, source.y) - 18;
  const span = rects.filter(r => !own(r) && r.y + r.height > top && r.y < source.y + 18 + STEP * 9);
  const right = opts.backSide !== 'left';
  const side = right
    ? Math.max(sx, tx + 0, ...span.map(r => r.x + r.width), ...rects.filter(r => own(r)).map(r => r.x + r.width)) + MARGIN + 6 + lane * STEP
    : Math.min(sx, tx, ...span.map(r => r.x), ...rects.filter(r => own(r)).map(r => r.x)) - MARGIN - 6 - lane * STEP;
  return simplify([source, { x: sx, y: y1 }, { x: side, y: y1 }, { x: side, y: top - lane * STEP }, { x: tx, y: top - lane * STEP }, target]);
}

/** Drops repeated points and the middle of three on a line. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    out.push(p);
  }
  return out.filter((p, i) => {
    if (i === 0 || i === out.length - 1) return true;
    const a = out[i - 1];
    const b = out[i + 1];
    return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

/** An SVG path through the corners, each rounded with a quadratic curve. */
export function roundedPath(points: readonly Point[], radius = RADIUS): string {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const p = points[i];
    const next = points[i + 1];
    const r = Math.min(radius, Math.hypot(p.x - prev.x, p.y - prev.y) / 2, Math.hypot(next.x - p.x, next.y - p.y) / 2);
    const from = { x: p.x + Math.sign(prev.x - p.x) * r, y: p.y + Math.sign(prev.y - p.y) * r };
    const to = { x: p.x + Math.sign(next.x - p.x) * r, y: p.y + Math.sign(next.y - p.y) * r };
    d += ` L ${from.x} ${from.y} Q ${p.x} ${p.y} ${to.x} ${to.y}`;
  }
  const last = points[points.length - 1];
  if (points.length > 1) d += ` L ${last.x} ${last.y}`;
  return d;
}
