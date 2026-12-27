/** Shapes shared by the layout, the router and the canvas. */
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The side of a box a line leaves or enters by. */
export type Side = 'left' | 'right';

export interface RoutedEdge {
  id: string;
  /** From the `from` end to the `to` end; axis-parallel segments. */
  points: Point[];
  fromSide: Side;
  toSide: Side;
  self: boolean;
}

/** Drops repeated points and the middle point of three on a line. */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push({ x: p.x, y: p.y });
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      const flatX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01;
      const flatY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01;
      if (!flatX && !flatY) break;
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

/** The bounds of rectangles and of the points of routes. */
export function boundsOf(rects: Iterable<Rect>, routes: Iterable<{ points: readonly Point[] }> = []): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  for (const route of routes) for (const p of route.points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return x0 === Infinity ? { x: 0, y: 0, width: 0, height: 0 } : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The view (translate x, y and scale k) that puts `bounds` in the middle of a `width` x `height` area, `padding` away from its edges, at most `maxScale`. */
export function fitView(bounds: Rect, width: number, height: number, padding = 24, maxScale = 1, minScale = 0.02): { x: number; y: number; k: number } {
  if (bounds.width <= 0 || bounds.height <= 0) return { x: width / 2, y: height / 2, k: 1 };
  const raw = Math.min((width - padding * 2) / bounds.width, (height - padding * 2) / bounds.height);
  const k = Math.max(minScale, Math.min(maxScale, raw));
  return { k, x: (width - bounds.width * k) / 2 - bounds.x * k, y: (height - bounds.height * k) / 2 - bounds.y * k };
}
