import type { FlowDefinition } from '../types';
import { NODE_HEIGHT } from './autoLayout';
import { NODE_WIDTH, portFractions } from './ports';

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

/** The distance a line keeps from the cards it passes. */
const MARGIN = 14;
/** The distance between two lines that run side by side, and the room a run keeps from the card it leaves or enters. */
export const TRACK = 7;
const PAD = 14;
const RADIUS = 8;
const TRACKS = 5;

/** What the router needs of a card: where it is and which ports it has (in the order they are drawn). */
export interface RouteGeometry {
  rects: ReadonlyMap<string, Rect>;
  ports: (id: string) => string[];
}

export function geometryOf(def: FlowDefinition, ports: (id: string) => string[], widths?: ReadonlyMap<string, number>): RouteGeometry {
  const rects = new Map<string, Rect>();
  for (const n of def.nodes) if (n.position) rects.set(n.id, { x: n.position.x, y: n.position.y, width: widths?.get(n.id) ?? NODE_WIDTH, height: NODE_HEIGHT });
  return { rects, ports };
}

/** The point where an edge leaves its card: the port's place on the card's bottom edge. */
export function portPoint(rect: Rect, ports: readonly string[], port: string): Point {
  const i = ports.indexOf(port);
  const fractions = portFractions(ports);
  return { x: Math.round(rect.x + (i < 0 ? 0.5 : fractions[i]) * rect.width), y: rect.y + rect.height };
}

interface HSeg { y: number; x1: number; x2: number; groups: string[] }
interface VSeg { x: number; y1: number; y2: number; groups: string[] }

const shares = (a: string[], b: string[]) => a.some(g => b.includes(g));

/**
 * Every edge's route, as the corners of an orthogonal line from its port (leaving downwards) to the top centre of its
 * target. Lines never share a stretch of a corridor: each takes its own track (7 px apart) in the gap below its source,
 * the gap above its target and the column between cards; only edges of one port (the first stretch) or into one target
 * (the last) may run together, which makes the bus into a shared handler. Forward edges use the free column nearest to
 * the straight line, the return of a loop goes round the right of the cards, error edges go along the outer side of the
 * graph (the one nearer to the handler). Edges are routed shortest first, so the short ones keep the straight way.
 */
export function routeAll(def: FlowDefinition, geo: RouteGeometry): Map<string, Point[]> {
  const result = new Map<string, Point[]>();
  const all = [...geo.rects.values()];
  if (all.length === 0) return result;
  const minX = Math.min(...all.map(r => r.x));
  const maxX = Math.max(...all.map(r => r.x + r.width));
  const hs: HSeg[] = [];
  const vs: VSeg[] = [];

  const hFree = (y: number, a: number, b: number, groups: string[]) => {
    const [x1, x2] = a < b ? [a, b] : [b, a];
    return !hs.some(s => Math.abs(s.y - y) < TRACK / 2 && s.x1 < x2 - 1 && x1 < s.x2 - 1 && !shares(s.groups, groups));
  };
  const vFree = (x: number, a: number, b: number, groups: string[]) => {
    const [y1, y2] = a < b ? [a, b] : [b, a];
    return !vs.some(s => Math.abs(s.x - x) < TRACK / 2 && s.y1 < y2 - 1 && y1 < s.y2 - 1 && !shares(s.groups, groups));
  };
  const addH = (y: number, a: number, b: number, groups: string[]) => { if (Math.abs(a - b) > 0.5) hs.push({ y, x1: Math.min(a, b), x2: Math.max(a, b), groups }); };
  const addV = (x: number, a: number, b: number, groups: string[]) => { if (Math.abs(a - b) > 0.5) vs.push({ x, y1: Math.min(a, b), y2: Math.max(a, b), groups }); };

  const edges = def.edges
    .filter(e => e.from !== e.to && geo.rects.has(e.from) && geo.rects.has(e.to))
    .map(e => {
      const from = geo.rects.get(e.from)!;
      const to = geo.rects.get(e.to)!;
      const s = portPoint(from, geo.ports(e.from), e.port);
      const t = { x: Math.round(to.x + to.width / 2), y: to.y };
      return { e, s, t, from, to, length: Math.abs(t.y - s.y) + Math.abs(t.x - s.x) };
    })
    .sort((a, b) => a.length - b.length || a.e.id.localeCompare(b.e.id));

  for (const { e, s, t, from, to } of edges) {
    const src = [`s:${e.from}:${e.port}`];
    const tgt = [`t:${e.to}`];
    const own = (r: Rect) => r === from || r === to;
    const gap = t.y - s.y;
    const outer = e.port === 'error' ? (t.x - minX <= maxX - t.x ? 'left' : 'right') : null;
    const outerX = (k: number) => (outer === 'left' ? minX - PAD - 6 - k * TRACK : maxX + PAD + 6 + k * TRACK);
    let points: Point[] | null = null;

    if (gap >= 2 * PAD + 8 && !outer) {
      if (Math.abs(s.x - t.x) < 1 && !all.some(r => !own(r) && s.x > r.x - MARGIN && s.x < r.x + r.width + MARGIN && r.y + r.height > s.y && r.y < t.y) && vFree(s.x, s.y, t.y, [...src, ...tgt])) {
        addV(s.x, s.y, t.y, [...src, ...tgt]);
        result.set(e.id, [s, t]);
        continue;
      }
      if (gap <= NODE_HEIGHT + 4) {
        // The next row: one run in the gap between the two cards
        for (let k = 0; k < TRACKS && !points; k++) {
          const y = s.y + PAD + k * TRACK;
          if (y > t.y - PAD) break;
          if (hFree(y, s.x, t.x, [...src, ...tgt]) && vFree(s.x, s.y, y, src) && vFree(t.x, y, t.y, tgt)) {
            addV(s.x, s.y, y, src); addH(y, s.x, t.x, [...src, ...tgt]); addV(t.x, y, t.y, tgt);
            points = [s, { x: s.x, y }, { x: t.x, y }, t];
          }
        }
      }
    }

    if (!points && (gap >= 2 * PAD + 8 || outer)) {
      // A row or more between them: leave into the gap below, take a free column, enter from the gap above
      const top = s.y + PAD;
      const bottom = t.y - PAD;
      const between = all.filter(r => !own(r) && r.y + r.height > top - 2 && r.y < bottom + 2);
      const blocked = between.map(r => [r.x - MARGIN, r.x + r.width + MARGIN] as const).sort((a, b) => a[0] - b[0]);
      const free: [number, number][] = [];
      let at = -Infinity;
      for (const [a, b] of blocked) { if (a > at) free.push([at, a]); at = Math.max(at, b); }
      free.push([at, Infinity]);
      const candidates = new Set<number>();
      const want = (s.x + t.x) / 2;
      for (const x of [s.x, t.x]) if (free.some(([a, b]) => x > a + 2 && x < b - 2)) candidates.add(x);
      for (const [a, b] of free) {
        if (b - a < 2 * TRACK) continue;
        const centre = Math.min(Math.max(want, a + 4), b - 4);
        for (let k = 0; k < 8; k++) for (const x of [centre + k * TRACK, centre - k * TRACK]) if (x > a + 2 && x < b - 2) candidates.add(Math.round(x));
      }
      if (outer) for (let k = 0; k < 8; k++) candidates.add(Math.round(outerX(k)));
      const cost = (x: number) => (outer ? Math.abs(x - outerX(0)) : Math.abs(x - s.x) + Math.abs(x - t.x));
      const ordered = [...candidates].sort((a, b) => cost(a) - cost(b) || a - b);
      search: for (const x of ordered) {
        for (let k1 = 0; k1 < TRACKS; k1++) {
          const y1 = s.y + PAD + k1 * TRACK;
          if (!hFree(y1, s.x, x, src) || !vFree(s.x, s.y, y1, src)) continue;
          for (let k2 = 0; k2 < TRACKS; k2++) {
            const y2 = t.y - PAD - k2 * TRACK;
            if (y2 <= y1 + TRACK || !hFree(y2, x, t.x, tgt) || !vFree(x, y1, y2, []) || !vFree(t.x, y2, t.y, tgt)) continue;
            addV(s.x, s.y, y1, src); addH(y1, s.x, x, src); addV(x, y1, y2, []); addH(y2, x, t.x, tgt); addV(t.x, y2, t.y, tgt);
            points = [s, { x: s.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: t.x, y: y2 }, t];
            break search;
          }
        }
      }
    }

    if (!points) {
      // Back (or sideways) edge: down out of the source, round the side, in from the gap above the target
      const span = all.filter(r => r.y + r.height > t.y - PAD - TRACKS * TRACK && r.y < s.y + PAD + TRACKS * TRACK);
      const base = outer ? outerX(0) : Math.max(s.x, t.x, ...span.map(r => r.x + r.width)) + PAD + 6;
      for (let k = 0; k < 12 && !points; k++) {
        const x = outer ? outerX(k) : base + k * TRACK;
        for (let k1 = 0; k1 < TRACKS && !points; k1++) {
          const y1 = s.y + PAD + k1 * TRACK;
          if (!hFree(y1, s.x, x, src) || !vFree(s.x, s.y, y1, src)) continue;
          for (let k2 = 0; k2 < TRACKS && !points; k2++) {
            const y2 = t.y - PAD - k2 * TRACK;
            if (!hFree(y2, x, t.x, tgt) || !vFree(x, Math.min(y1, y2), Math.max(y1, y2), []) || !vFree(t.x, y2, t.y, tgt)) continue;
            addV(s.x, s.y, y1, src); addH(y1, s.x, x, src); addV(x, y1, y2, []); addH(y2, x, t.x, tgt); addV(t.x, y2, t.y, tgt);
            points = [s, { x: s.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: t.x, y: y2 }, t];
          }
        }
      }
    }
    result.set(e.id, simplify(points ?? [s, { x: s.x, y: s.y + PAD }, { x: t.x, y: s.y + PAD }, t]));
  }
  return result;
}

/** Drops repeated points and the middle of three on a line. */
export function simplify(points: Point[]): Point[] {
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
