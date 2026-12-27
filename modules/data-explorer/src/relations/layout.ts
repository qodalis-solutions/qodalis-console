/**
 * The automatic layout of the relations diagram: a layered (Sugiyama style) layout computed in the page, with no library.
 * Pure: the same input always gives the same output.
 *
 * Referenced objects go to the left of the ones that reference them (a column per layer). Cycles are broken by reversing the
 * edges that close them; layers are tightened so an object sits next to the objects it is related to; an edge that spans
 * several layers goes through a small virtual node in each layer it crosses, so its line passes between the boxes, never
 * under one; crossings are reduced by barycenter sweeps. When the columns would make the drawing much wider than the room it
 * is shown in (`aspect`), the layers are folded into bands one under the other, and the fold with the best use of the room is
 * kept. Lines that run in the same gap get a track each, evenly spaced. Groups that do not touch, and objects with no
 * relation, are packed into the free corners. With `region` on the nodes, the objects of one region are laid out together,
 * in a frame of their own.
 */
import { boundsOf, simplify, type Point, type Rect, type RoutedEdge } from './geometry';
import { routeBetween } from './route';

export type { Point, Rect, RoutedEdge, Side } from './geometry';
export { simplify } from './geometry';

export interface LayoutNode {
  id: string;
  width: number;
  height: number;
  /** The frame the object is drawn in (the schema); objects of one region are laid out together. */
  region?: string;
}

/** A foreign key: `from` is the referencing object (the many end), `to` the referenced one (the one end). */
export interface LayoutEdge {
  id: string;
  from: string;
  to: string;
  /** Where the line joins `from`, as a distance from the top of its box (default: the middle). */
  fromY?: number;
  /** Where the line joins `to`, as a distance from the top of its box (default: the middle). */
  toY?: number;
}

export interface LayoutRegion {
  /** The region's name, as the nodes give it. */
  id: string;
  members: string[];
}

export interface LayoutResult {
  nodes: Record<string, Rect>;
  edges: RoutedEdge[];
  regions: LayoutRegion[];
  width: number;
  height: number;
}

export interface LayoutOptions {
  /** Space between two boxes of a column. */
  rowGap?: number;
  /** The least space between two columns (it grows with the lines that run in it). */
  columnGap?: number;
  /** Space between the lines that run side by side between two columns. */
  laneSpacing?: number;
  /** Space between groups of boxes. */
  groupGap?: number;
  /** The width over height of the room the drawing is shown in; the layout folds and packs to use it (default 1.6). */
  aspect?: number;
}

const DEFAULTS: Required<LayoutOptions> = { rowGap: 14, columnGap: 34, laneSpacing: 10, groupGap: 32, aspect: 1.6 };
/** The height of the virtual node a line passes through, and the least space around it. */
const DUMMY_HEIGHT = 10;
const DUMMY_GAP = 7;
/** The room between a box and the first line of the gap next to it (the crow's foot and bar live there). */
const LANE_MARGIN = 20;
const LOOP_WIDTH = 24;
/** Where a fold's lines run: the distance from the band, and the space between them. */
const FOLD_MARGIN = 20;
const TRACK = 12;
/** The room a region's frame takes around its boxes, and for its title. */
export const REGION_PADDING = 20;
export const REGION_TITLE = 30;
/** How far a box that fills a free corner stays from the lines and boxes around it. */
const CORNER_MARGIN = 18;

const compare = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};

interface Vertex {
  /** The object's id, or '' for a virtual node. */
  id: string;
  /** Its edge for a virtual node. */
  edge?: number;
  layer: number;
  height: number;
  width: number;
}

/** A segment of a chain between two adjacent layers. */
interface Hop {
  id: number;
  tail: number;
  head: number;
  /** Where it leaves `tail` / enters `head` (distance from the top). */
  tailY: number;
  headY: number;
  /** The chain it belongs to, and whether it is the chain's first hop. */
  chain: number;
  first: boolean;
}

interface Chain {
  edge: number;
  /** Vertex indices from the tail (left) to the head (right). */
  path: number[];
  /** The edge's `from` is the head of the chain (the usual case: the referencing object is to the right). */
  fromIsHead: boolean;
}

/** What a group of connected objects (or one object with a loop) lays out to; coordinates start at 0, 0. */
interface Unit {
  ids: string[];
  rects: Record<string, Rect>;
  /** Routes by the index of their edge. */
  routes: Map<number, RoutedEdge>;
  width: number;
  height: number;
}

/** Weighted isotonic regression: the closest values to `want` that keep `at least min[i]` between neighbours. */
function separate(want: number[], weight: number[], minStep: number[]): number[] {
  const n = want.length;
  const offset = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) offset[i] = offset[i - 1] + minStep[i - 1];
  const blocks: { sum: number; weight: number; count: number }[] = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ sum: (want[i] - offset[i]) * weight[i], weight: weight[i], count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const before = blocks[blocks.length - 2];
      if (before.sum / before.weight <= last.sum / last.weight) break;
      blocks.pop();
      before.sum += last.sum;
      before.weight += last.weight;
      before.count += last.count;
    }
  }
  const out: number[] = [];
  for (const block of blocks) {
    const value = block.sum / block.weight;
    for (let k = 0; k < block.count; k++) out.push(value + offset[out.length]);
  }
  return out;
}

/** The number of crossings between two adjacent layers given the order in each (inversions, counted with a Fenwick tree). */
function crossings(hops: Hop[], position: number[], size: number): number {
  const sorted = [...hops].sort((a, b) => position[a.tail] - position[b.tail] || position[a.head] - position[b.head]);
  const tree = new Array<number>(size + 2).fill(0);
  let count = 0;
  let seen = 0;
  for (const hop of sorted) {
    const at = position[hop.head] + 1;
    let below = 0;
    for (let i = at; i > 0; i -= i & -i) below += tree[i];
    count += seen - below;
    seen++;
    for (let i = at; i <= size + 1; i += i & -i) tree[i]++;
  }
  return count;
}

/** The room used by a drawing of `width` x `height` in a room of the given aspect: the scale it fits at, for a room 1000 high. */
export function fitScore(width: number, height: number, aspect: number): number {
  if (width <= 0 || height <= 0) return 0;
  return Math.min((aspect * 1000) / width, 1000 / height);
}

/** The layout of one connected group (or one object with a loop). */
function layoutGroup(
  ids: string[],
  size: Map<string, { width: number; height: number }>,
  edges: LayoutEdge[],
  members: number[],
  options: Required<LayoutOptions>,
): Unit {
  const index = new Map(ids.map((id, i) => [id, i]));
  const own = members.filter(e => edges[e].from !== edges[e].to);
  const loops = members.filter(e => edges[e].from === edges[e].to);

  // Cycles: a depth first walk along "references"; an edge to a box on the walk's stack closes a cycle and is reversed
  const outgoing: number[][] = ids.map(() => []);
  for (const e of own) outgoing[index.get(edges[e].from)!].push(e);
  for (const list of outgoing) list.sort((a, b) => compare(edges[a].to, edges[b].to) || compare(edges[a].id, edges[b].id));
  const state = new Array<number>(ids.length).fill(0);
  const reversed = new Set<number>();
  const walk = (v: number) => {
    state[v] = 1;
    for (const e of outgoing[v]) {
      const w = index.get(edges[e].to)!;
      if (state[w] === 1) reversed.add(e);
      else if (state[w] === 0) walk(w);
    }
    state[v] = 2;
  };
  for (let v = 0; v < ids.length; v++) if (state[v] === 0) walk(v);

  // Layers: the longest path, the referenced object left of the referencing one
  const tailOf = (e: number) => index.get(reversed.has(e) ? edges[e].from : edges[e].to)!;
  const headOf = (e: number) => index.get(reversed.has(e) ? edges[e].to : edges[e].from)!;
  const dagOut: number[][] = ids.map(() => []);
  const dagIn: number[][] = ids.map(() => []);
  const indegree = new Array<number>(ids.length).fill(0);
  for (const e of own) {
    dagOut[tailOf(e)].push(e);
    dagIn[headOf(e)].push(e);
    indegree[headOf(e)]++;
  }
  const layerOf = new Array<number>(ids.length).fill(0);
  const ready = ids.map((_, v) => v).filter(v => indegree[v] === 0);
  const remaining = [...indegree];
  for (let at = 0; at < ready.length; at++) {
    const v = ready[at];
    for (const e of dagOut[v]) {
      const h = headOf(e);
      layerOf[h] = Math.max(layerOf[h], layerOf[v] + 1);
      if (--remaining[h] === 0) ready.push(h);
    }
  }
  // Tightening: an object with room to move goes toward the side it has more relations on, so its lines are short
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let v = 0; v < ids.length; v++) {
      const low = dagIn[v].reduce((m, e) => Math.max(m, layerOf[tailOf(e)] + 1), 0);
      const high = dagOut[v].reduce((m, e) => Math.min(m, layerOf[headOf(e)] - 1), Infinity);
      if (high === Infinity || high <= low) continue;
      const target = dagOut[v].length > dagIn[v].length ? high : dagOut[v].length < dagIn[v].length ? low : layerOf[v];
      const next = Math.min(high, Math.max(low, target));
      if (next !== layerOf[v]) {
        layerOf[v] = next;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const floorLayer = Math.min(...layerOf);
  for (let v = 0; v < ids.length; v++) layerOf[v] -= floorLayer;

  // Vertices: the objects, then a virtual one per layer an edge crosses
  const vertices: Vertex[] = ids.map((id, v) => ({ id, layer: layerOf[v], height: size.get(id)!.height, width: size.get(id)!.width }));
  const chains: Chain[] = [];
  const hops: Hop[] = [];
  for (const e of [...own].sort((a, b) => compare(edges[a].id, edges[b].id))) {
    const tail = tailOf(e);
    const head = headOf(e);
    const fromIsHead = !reversed.has(e);
    const tailEnd = fromIsHead ? edges[e].toY : edges[e].fromY;
    const headEnd = fromIsHead ? edges[e].fromY : edges[e].toY;
    const path = [tail];
    for (let l = layerOf[tail] + 1; l < layerOf[head]; l++) {
      vertices.push({ id: '', edge: e, layer: l, height: DUMMY_HEIGHT, width: 0 });
      path.push(vertices.length - 1);
    }
    path.push(head);
    const chain = chains.length;
    chains.push({ edge: e, path, fromIsHead });
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      hops.push({
        id: hops.length, tail: a, head: b, chain, first: i === 0,
        tailY: i === 0 ? tailEnd ?? vertices[a].height / 2 : DUMMY_HEIGHT / 2,
        headY: i + 2 === path.length ? headEnd ?? vertices[b].height / 2 : DUMMY_HEIGHT / 2,
      });
    }
  }

  const layerCount = Math.max(...vertices.map(v => v.layer)) + 1;
  const layers: number[][] = Array.from({ length: layerCount }, () => []);
  vertices.forEach((v, i) => layers[v.layer].push(i));
  for (const layer of layers) layer.sort((a, b) => (vertices[a].id === '' ? 1 : 0) - (vertices[b].id === '' ? 1 : 0) || compare(vertices[a].id, vertices[b].id) || (vertices[a].edge ?? 0) - (vertices[b].edge ?? 0));
  const into: number[][] = vertices.map(() => []);
  const outof: number[][] = vertices.map(() => []);
  for (const hop of hops) {
    outof[hop.tail].push(hop.head);
    into[hop.head].push(hop.tail);
  }
  const position = new Array<number>(vertices.length).fill(0);
  const place = () => layers.forEach(layer => layer.forEach((v, i) => { position[v] = i; }));
  place();

  // Crossings: barycenter sweeps down and up, the best order kept
  const hopsBetween: Hop[][] = Array.from({ length: Math.max(0, layerCount - 1) }, () => []);
  for (const hop of hops) hopsBetween[vertices[hop.tail].layer].push(hop);
  const count = () => hopsBetween.reduce((sum, list, l) => sum + crossings(list, position, Math.max(layers[l].length, layers[l + 1].length)), 0);
  let best = count();
  let bestOrder = layers.map(layer => [...layer]);
  const sweep = (layer: number[], neighbours: number[][]) => {
    const key = new Map<number, number>();
    for (const v of layer) {
      const list = neighbours[v];
      key.set(v, list.length ? list.reduce((sum, w) => sum + position[w], 0) / list.length : position[v]);
    }
    layer.sort((a, b) => key.get(a)! - key.get(b)! || position[a] - position[b]);
    layer.forEach((v, i) => { position[v] = i; });
  };
  const sweeps = vertices.length > 1500 ? 3 : 6;
  for (let round = 0; round < sweeps && best > 0; round++) {
    for (let l = 1; l < layerCount; l++) sweep(layers[l], into);
    for (let l = layerCount - 2; l >= 0; l--) sweep(layers[l], outof);
    const now = count();
    if (now < best) {
      best = now;
      bestOrder = layers.map(layer => [...layer]);
    }
  }
  bestOrder.forEach((layer, l) => { layers[l] = layer; });
  place();

  const incident: Hop[][] = vertices.map(() => []);
  for (const hop of hops) {
    incident[hop.tail].push(hop);
    incident[hop.head].push(hop);
  }
  const columnWidth = layers.map(layer => Math.max(0, ...layer.map(v => vertices[v].width)));

  /** The whole layout with the layers folded into bands that start at the layers in `starts` (the first is 0). */
  const arrange = (starts: number[]): Unit => {
    const bandOf = new Array<number>(layerCount).fill(0);
    starts.forEach((s, b) => { for (let l = s; l < layerCount; l++) bandOf[l] = b; });
    const bandCount = starts.length;
    const top = new Array<number>(vertices.length).fill(0);

    // Rows: the boxes of a layer close to the rows their lines join, as far as the space between boxes allows
    const steps = (layer: number[]) => layer.slice(0, -1).map((v, i) => vertices[v].height + (vertices[v].id === '' || vertices[layer[i + 1]].id === '' ? DUMMY_GAP : options.rowGap));
    for (const layer of layers) {
      let y = 0;
      for (const v of layer) {
        top[v] = y;
        y += vertices[v].height + (vertices[v].id === '' ? DUMMY_GAP : options.rowGap);
      }
    }
    const settle = (layer: number[]) => {
      const want: number[] = [];
      const weight: number[] = [];
      for (const v of layer) {
        let sum = 0;
        let total = 0;
        for (const hop of incident[v]) {
          const mine = hop.tail === v;
          const otherV = mine ? hop.head : hop.tail;
          if (bandOf[vertices[otherV].layer] !== bandOf[vertices[v].layer]) continue;
          const myY = mine ? hop.tailY : hop.headY;
          const otherY = mine ? hop.headY : hop.tailY;
          const w = vertices[v].id === '' && vertices[otherV].id === '' ? 4 : 1;
          sum += (top[otherV] + otherY - myY) * w;
          total += w;
        }
        want.push(total ? sum / total : top[v]);
        weight.push(total || 0.01);
      }
      const tops = separate(want, weight, steps(layer));
      layer.forEach((v, i) => { top[v] = tops[i]; });
    };
    const rounds = vertices.length > 1500 ? 2 : 6;
    for (let round = 0; round < rounds; round++) {
      for (let l = 0; l < layerCount; l++) settle(layers[l]);
      for (let l = layerCount - 1; l >= 0; l--) settle(layers[l]);
    }
    const bandHeight = new Array<number>(bandCount).fill(0);
    const bandFloor = new Array<number>(bandCount).fill(Infinity);
    vertices.forEach((v, i) => { bandFloor[bandOf[v.layer]] = Math.min(bandFloor[bandOf[v.layer]], top[i]); });
    vertices.forEach((v, i) => {
      top[i] -= bandFloor[bandOf[v.layer]];
      bandHeight[bandOf[v.layer]] = Math.max(bandHeight[bandOf[v.layer]], top[i] + v.height);
    });

    // Bands: one under the other, with room between them for the lines that go from one to the next
    const foldGap = (b: number) => (b + 1 < bandCount ? starts[b + 1] - 1 : -1);
    const bandTop = new Array<number>(bandCount).fill(0);
    const channel = new Array<number>(bandCount).fill(0);
    for (let b = 0; b + 1 < bandCount; b++) {
      channel[b] = 34 + hopsBetween[foldGap(b)].length * TRACK;
      bandTop[b + 1] = bandTop[b] + bandHeight[b] + channel[b];
    }
    vertices.forEach((v, i) => { top[i] += bandTop[bandOf[v.layer]]; });

    // Lanes: between two layers of a band the vertical runs of the lines get a lane each (lines that leave the same row share one)
    const laneOf = new Map<Hop, number>();
    const lanes = new Array<number>(Math.max(0, layerCount - 1)).fill(0);
    for (let g = 0; g + 1 < layerCount; g++) {
      if (bandOf[g] !== bandOf[g + 1]) continue;
      type Item = { hops: Hop[]; low: number; high: number };
      const items = new Map<string, Item>();
      for (const hop of hopsBetween[g]) {
        const a = top[hop.tail] + hop.tailY;
        const b = top[hop.head] + hop.headY;
        if (Math.abs(a - b) < 0.5) continue;
        const key = hop.first && vertices[hop.tail].id !== '' ? `${hop.tail}|${a.toFixed(1)}` : `h${hop.id}`;
        const item = items.get(key);
        const low = Math.min(a, b);
        const high = Math.max(a, b);
        if (item) {
          item.hops.push(hop);
          item.low = Math.min(item.low, low);
          item.high = Math.max(item.high, high);
        } else items.set(key, { hops: [hop], low, high });
      }
      const ordered = [...items.values()].sort((x, y) => x.low - y.low || x.high - y.high);
      const ends: number[] = [];
      for (const item of ordered) {
        let lane = ends.findIndex(end => end < item.low - 6);
        if (lane < 0) lane = ends.length;
        ends[lane] = item.high;
        for (const hop of item.hops) laneOf.set(hop, lane);
      }
      lanes[g] = ends.length;
    }

    // Columns, restarting at each band
    const gapWidth = lanes.map(n => Math.max(options.columnGap, LANE_MARGIN * 2 + Math.max(0, n - 1) * options.laneSpacing));
    const columnX: number[] = [];
    const bandRight = new Array<number>(bandCount).fill(0);
    let x = 0;
    for (let l = 0; l < layerCount; l++) {
      if (l > 0 && bandOf[l] !== bandOf[l - 1]) x = 0;
      columnX.push(x);
      bandRight[bandOf[l]] = Math.max(bandRight[bandOf[l]], x + columnWidth[l]);
      x += columnWidth[l] + (bandOf[l + 1] === bandOf[l] ? gapWidth[l] ?? 0 : 0);
    }
    const rects: Record<string, Rect> = {};
    ids.forEach((id, v) => {
      rects[id] = { x: columnX[vertices[v].layer], y: top[v], width: vertices[v].width, height: vertices[v].height };
    });

    // The lines that go from one band to the next: out by the right, along a track of the channel, in by the left. Lines
    // that start lower take the inner lane and the higher track, so they do not cross each other where it can be avoided.
    const fold = new Map<Hop, { out: number; track: number; back: number }>();
    for (let b = 0; b + 1 < bandCount; b++) {
      const list = hopsBetween[foldGap(b)];
      const startY = (h: Hop) => top[h.tail] + h.tailY;
      const endY = (h: Hop) => top[h.head] + h.headY;
      const byStart = [...list].sort((p, q) => startY(q) - startY(p) || p.id - q.id);
      const byEnd = [...list].sort((p, q) => endY(p) - endY(q) || p.id - q.id);
      const channelTop = bandTop[b] + bandHeight[b] + 17;
      list.forEach(h => {
        const rank = byStart.indexOf(h);
        fold.set(h, {
          out: bandRight[b] + FOLD_MARGIN + rank * options.laneSpacing,
          track: channelTop + rank * TRACK,
          back: -(FOLD_MARGIN + byEnd.indexOf(h) * options.laneSpacing),
        });
      });
    }

    // Routes: along the chain, a vertical run in the lane of each gap
    const routes = new Map<number, RoutedEdge>();
    const hopsOf: Hop[][] = chains.map(() => []);
    for (const hop of hops) hopsOf[hop.chain].push(hop);
    const laneX = (hop: Hop) => {
      const g = vertices[hop.tail].layer;
      return columnX[g] + columnWidth[g] + LANE_MARGIN + (laneOf.get(hop) ?? 0) * options.laneSpacing;
    };
    for (const [ci, chain] of chains.entries()) {
      const points: Point[] = [];
      const first = vertices[chain.path[0]];
      const last = vertices[chain.path[chain.path.length - 1]];
      const run = hopsOf[ci];
      points.push({ x: rects[first.id].x + first.width, y: top[chain.path[0]] + run[0].tailY });
      for (const hop of run) {
        const a = top[hop.tail] + hop.tailY;
        const b = top[hop.head] + hop.headY;
        const f = fold.get(hop);
        if (f) points.push({ x: f.out, y: a }, { x: f.out, y: f.track }, { x: f.back, y: f.track }, { x: f.back, y: b });
        else if (Math.abs(a - b) >= 0.5) {
          const lx = laneX(hop);
          points.push({ x: lx, y: a }, { x: lx, y: b });
        }
      }
      points.push({ x: rects[last.id].x, y: top[chain.path[chain.path.length - 1]] + run[run.length - 1].headY });
      const tidy = simplify(points);
      routes.set(chain.edge, {
        id: edges[chain.edge].id,
        points: chain.fromIsHead ? tidy.reverse() : tidy,
        fromSide: chain.fromIsHead ? 'left' : 'right',
        toSide: chain.fromIsHead ? 'right' : 'left',
        self: false,
      });
    }

    // Loops (a reference to its own object) leave and enter by the right side
    const loopCount = new Map<string, number>();
    for (const e of [...loops].sort((a, b) => compare(edges[a].id, edges[b].id))) {
      const id = edges[e].from;
      const rect = rects[id];
      const n = loopCount.get(id) ?? 0;
      loopCount.set(id, n + 1);
      let a = rect.y + (edges[e].fromY ?? rect.height / 2);
      let b = rect.y + (edges[e].toY ?? rect.height / 2);
      if (Math.abs(a - b) < 4) {
        a -= 7;
        b += 7;
      }
      const out = rect.x + rect.width + LOOP_WIDTH + n * 12;
      routes.set(e, {
        id: edges[e].id,
        points: [{ x: rect.x + rect.width, y: a }, { x: out, y: a }, { x: out, y: b }, { x: rect.x + rect.width, y: b }],
        fromSide: 'right', toSide: 'right', self: true,
      });
    }

    // Everything starts at 0, 0 (the lines of a fold run left of the first column)
    const bounds = boundsOf(Object.values(rects), routes.values());
    for (const id of ids) rects[id] = { ...rects[id], x: rects[id].x - bounds.x, y: rects[id].y - bounds.y };
    for (const [e, route] of routes) routes.set(e, { ...route, points: route.points.map(p => ({ x: p.x - bounds.x, y: p.y - bounds.y })) });
    return { ids, rects, routes, width: bounds.width, height: bounds.height };
  };

  // Folds worth trying: the layers cut into bands of about the same width. The one that fills the room best is kept.
  const candidates: number[][] = [[0]];
  if (layerCount >= 4 && vertices.length <= 450) {
    const widths = columnWidth.map(w => w + 70);
    const total = widths.reduce((a, b) => a + b, 0);
    for (let k = 2; k <= Math.min(4, Math.floor(layerCount / 2)); k++) {
      const starts = [0];
      let sum = 0;
      for (let l = 0; l < layerCount - 1; l++) {
        sum += widths[l];
        if (starts.length < k && sum >= (total * starts.length) / k && l + 1 - starts[starts.length - 1] >= 2 && layerCount - (l + 1) >= 2) starts.push(l + 1);
      }
      if (starts.length === k) candidates.push(starts);
    }
  }
  let chosen = arrange(candidates[0]);
  let chosenScore = fitScore(chosen.width, chosen.height, options.aspect);
  for (const starts of candidates.slice(1)) {
    const unit = arrange(starts);
    const score = fitScore(unit.width, unit.height, options.aspect);
    if (score > chosenScore * 1.04) {
      chosen = unit;
      chosenScore = score;
    }
  }
  return chosen;
}

interface Placed {
  rects: Record<string, Rect>;
  routes: RoutedEdge[];
}

const touches = (a: Rect, b: Rect, margin: number) => a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;

function segmentsOf(routes: readonly RoutedEdge[]): Rect[] {
  const out: Rect[] = [];
  for (const route of routes) for (let i = 0; i + 1 < route.points.length; i++) {
    const a = route.points[i];
    const b = route.points[i + 1];
    out.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  }
  return out;
}

/**
 * Places units (groups, single objects) so the drawing fills the room: the biggest first at 0, 0, each next one where it
 * grows the drawing least (inside it, in a free corner, when there is room) and does not touch a box or a line.
 */
/**
 * Rectangles in a coarse grid, so asking "does anything touch this probe" looks at the few cells the probe covers
 * and not at every rectangle placed so far (packing probes hundreds of places against hundreds of boxes and segments).
 */
class RectGrid {
  private readonly cells = new Map<string, Rect[]>();
  private static readonly CELL = 160;

  private static span(from: number, size: number): [number, number] {
    return [Math.floor(from / RectGrid.CELL), Math.floor((from + size) / RectGrid.CELL)];
  }

  add(rect: Rect): void {
    const [x0, x1] = RectGrid.span(rect.x, rect.width);
    const [y0, y1] = RectGrid.span(rect.y, rect.height);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = `${cx},${cy}`;
        const cell = this.cells.get(key);
        if (cell) cell.push(rect);
        else this.cells.set(key, [rect]);
      }
    }
  }

  /** Whether some rectangle touches `probe` within `margin` (as {@link touches}). */
  touching(probe: Rect, margin: number): boolean {
    const [x0, x1] = RectGrid.span(probe.x - margin, probe.width + 2 * margin);
    const [y0, y1] = RectGrid.span(probe.y - margin, probe.height + 2 * margin);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const cell = this.cells.get(`${cx},${cy}`);
        if (cell && cell.some(r => touches(probe, r, margin))) return true;
      }
    }
    return false;
  }
}

function packUnits(units: { rects: Record<string, Rect>; routes: RoutedEdge[]; width: number; height: number; single: boolean }[], aspect: number, gap: number): { offsets: Point[]; width: number; height: number } {
  const offsets: Point[] = units.map(() => ({ x: 0, y: 0 }));
  if (units.length === 0) return { offsets, width: 0, height: 0 };
  const order = units.map((_, i) => i).sort((a, b) => units[b].width * units[b].height - units[a].width * units[a].height || a - b);
  const boxes = new RectGrid();
  const lines = new RectGrid();
  const placedBounds: Rect[] = [];
  let width = 0;
  let height = 0;
  const target = Math.max(units[order[0]].width, Math.sqrt(units.reduce((s, u) => s + (u.width + gap) * (u.height + gap), 0) * aspect) * 1.05);
  order.forEach((u, n) => {
    const unit = units[u];
    if (n === 0) {
      offsets[u] = { x: 0, y: 0 };
    } else if (n > 30) {
      // Very many units: a row after row
      offsets[u] = { x: 0, y: height + gap };
    } else {
      const maxX = Math.max(width, target) + gap;
      const maxY = height + unit.height + gap;
      // At most about five hundred places are tried, however large the drawing is
      const step = Math.max(24, Math.sqrt((maxX * maxY) / 500));
      let best: { x: number; y: number; score: number } | null = null;
      for (let y = 0; y <= maxY; y += step) for (let x = 0; x <= maxX; x += step) {
        const probe: Rect = { x, y, width: unit.width, height: unit.height };
        if (unit.single) {
          if (boxes.touching(probe, CORNER_MARGIN) || lines.touching(probe, CORNER_MARGIN)) continue;
        } else if (placedBounds.some(r => touches(probe, r, gap))) continue;
        const w = Math.max(width, x + unit.width);
        const h = Math.max(height, y + unit.height);
        const score = fitScore(w, h, aspect);
        if (!best || score > best.score * 1.0001) best = { x, y, score };
      }
      offsets[u] = best ?? { x: 0, y: height + gap };
    }
    const o = offsets[u];
    for (const r of Object.values(unit.rects)) boxes.add({ ...r, x: r.x + o.x, y: r.y + o.y });
    for (const segment of segmentsOf(unit.routes.map(route => ({ ...route, points: route.points.map(p => ({ x: p.x + o.x, y: p.y + o.y })) })))) lines.add(segment);
    placedBounds.push({ x: o.x, y: o.y, width: unit.width, height: unit.height });
    width = Math.max(width, o.x + unit.width);
    height = Math.max(height, o.y + unit.height);
  });
  return { offsets, width, height };
}

/** The layout of a set of objects with no regions. */
function layoutFlat(nodes: readonly LayoutNode[], edgesIn: readonly LayoutEdge[], options: Required<LayoutOptions>): Placed & { width: number; height: number } {
  const sorted = [...nodes].sort((a, b) => compare(a.id, b.id));
  const size = new Map(sorted.map(n => [n.id, { width: n.width, height: n.height }]));
  const edges = edgesIn.filter(e => size.has(e.from) && size.has(e.to)).sort((a, b) => compare(a.id, b.id));

  // Connected groups (union-find over the relations)
  const parent = new Map(sorted.map(n => [n.id, n.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let at = id;
    while (parent.get(at) !== root) {
      const next = parent.get(at)!;
      parent.set(at, root);
      at = next;
    }
    return root;
  };
  for (const e of edges) {
    const a = find(e.from);
    const b = find(e.to);
    if (a !== b) parent.set(compare(a, b) < 0 ? b : a, compare(a, b) < 0 ? a : b);
  }
  const memberIds = new Map<string, string[]>();
  for (const n of sorted) {
    const root = find(n.id);
    memberIds.set(root, [...(memberIds.get(root) ?? []), n.id]);
  }
  const touched = new Set<string>();
  for (const e of edges) {
    touched.add(e.from);
    touched.add(e.to);
  }
  const groupEdges = new Map<string, number[]>();
  edges.forEach((e, i) => groupEdges.set(find(e.from), [...(groupEdges.get(find(e.from)) ?? []), i]));

  const groups: Unit[] = [];
  const loose: string[] = [];
  for (const [root, ids] of memberIds) {
    if (!touched.has(ids[0]) && ids.length === 1) loose.push(ids[0]);
    else groups.push(layoutGroup(ids, size, edges, groupEdges.get(root) ?? [], options));
  }
  groups.sort((a, b) => b.ids.length - a.ids.length || compare(a.ids[0], b.ids[0]));
  loose.sort(compare);

  const units = [
    ...groups.map(g => ({ rects: g.rects, routes: [...g.routes.values()], width: g.width, height: g.height, single: false })),
    ...loose.map(id => ({ rects: { [id]: { x: 0, y: 0, width: size.get(id)!.width, height: size.get(id)!.height } }, routes: [] as RoutedEdge[], width: size.get(id)!.width, height: size.get(id)!.height, single: true })),
  ];
  const packed = packUnits(units, options.aspect, options.groupGap);
  const rects: Record<string, Rect> = {};
  const byEdge = new Map<number, RoutedEdge>();
  groups.forEach((g, i) => {
    const o = packed.offsets[i];
    for (const id of g.ids) rects[id] = { ...g.rects[id], x: g.rects[id].x + o.x, y: g.rects[id].y + o.y };
    for (const [e, route] of g.routes) byEdge.set(e, { ...route, points: route.points.map(p => ({ x: p.x + o.x, y: p.y + o.y })) });
  });
  loose.forEach((id, i) => {
    const o = packed.offsets[groups.length + i];
    rects[id] = { x: o.x, y: o.y, width: size.get(id)!.width, height: size.get(id)!.height };
  });
  const routes: RoutedEdge[] = [];
  edges.forEach((e, i) => {
    const route = byEdge.get(i);
    if (route) routes.push({ ...route, id: e.id });
  });
  return { rects, routes, width: packed.width, height: packed.height };
}

/**
 * Lays out boxes and the lines between them. Every node of `nodes` is placed; an edge whose end is not a node is left out.
 * The result is the same for the same input, whatever the order it came in.
 */
export function layoutDiagram(nodes: readonly LayoutNode[], edgesIn: readonly LayoutEdge[], optionsIn: LayoutOptions = {}): LayoutResult {
  const options = { ...DEFAULTS, ...optionsIn };
  const regionNames = [...new Set(nodes.map(n => n.region).filter((r): r is string => r !== undefined && r !== ''))].sort(compare);
  const regionOf = new Map(nodes.map(n => [n.id, n.region ?? '']));
  const known = new Set(nodes.map(n => n.id));
  const edges = edgesIn.filter(e => known.has(e.from) && known.has(e.to));
  if (regionNames.length < 2) {
    const flat = layoutFlat(nodes, edges, options);
    return { nodes: flat.rects, edges: flat.routes, regions: [], width: flat.width, height: flat.height };
  }

  // One frame per region, each laid out on its own; the frames are packed, then the lines between regions are routed
  const names = [...regionNames, ...(nodes.some(n => !n.region) ? [''] : [])];
  const inner = names.map(name => {
    const members = nodes.filter(n => (n.region ?? '') === name);
    const ids = new Set(members.map(n => n.id));
    return { name, members, flat: layoutFlat(members, edges.filter(e => ids.has(e.from) && ids.has(e.to)), options) };
  });
  const inset = { x: REGION_PADDING, y: REGION_PADDING + REGION_TITLE };
  const packed = packUnits(inner.map(r => ({
    rects: Object.fromEntries(Object.entries(r.flat.rects).map(([id, rect]) => [id, { ...rect, x: rect.x + inset.x, y: rect.y + inset.y }])),
    routes: r.flat.routes.map(route => ({ ...route, points: route.points.map(p => ({ x: p.x + inset.x, y: p.y + inset.y })) })),
    width: r.flat.width + REGION_PADDING * 2,
    height: r.flat.height + REGION_PADDING * 2 + REGION_TITLE,
    single: false,
  })), options.aspect, options.groupGap);
  const rects: Record<string, Rect> = {};
  const routes: RoutedEdge[] = [];
  inner.forEach((r, i) => {
    const o = packed.offsets[i];
    for (const [id, rect] of Object.entries(r.flat.rects)) rects[id] = { ...rect, x: rect.x + inset.x + o.x, y: rect.y + inset.y + o.y };
    for (const route of r.flat.routes) routes.push({ ...route, points: route.points.map(p => ({ x: p.x + inset.x + o.x, y: p.y + inset.y + o.y })) });
  });
  const all = Object.values(rects);
  for (const e of [...edges].sort((a, b) => compare(a.id, b.id))) {
    if (regionOf.get(e.from) === regionOf.get(e.to)) continue;
    const a = rects[e.from];
    const b = rects[e.to];
    routes.push(routeBetween(e.id, a, b, e.fromY ?? a.height / 2, e.toY ?? b.height / 2, all.filter(r => r !== a && r !== b)));
  }
  const order = new Map([...edges].sort((a, b) => compare(a.id, b.id)).map((e, i) => [e.id, i]));
  routes.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return {
    nodes: rects, edges: routes, width: packed.width, height: packed.height,
    regions: inner.filter(r => r.name !== '').map(r => ({ id: r.name, members: r.members.map(n => n.id).sort(compare) })),
  };
}
