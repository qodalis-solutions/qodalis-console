import type { FlowDefinition, FlowNode, FlowPosition } from '../types';
import { NODE_WIDTH, cardWidth, inferPorts, portFractions } from './ports';

export { NODE_WIDTH };
export const NODE_HEIGHT = 104;
const GAP_X = 60;
/** Between two rows of cards: room for the horizontal runs of the edges. */
export const GAP_Y = 96;
/** Between two lane columns (the bands' padding comes out of it). */
const LANE_GAP = 72;

/** `ports`: the ports a card really has (from the step catalog); without it they are inferred from the definition. */
export interface LayoutOptions { ports?: (node: FlowNode) => string[] }

/**
 * A layered layout, top to bottom, for the whole definition. Layers are longest paths from the trigger (edges that close a
 * cycle are ignored); a few barycentre sweeps order the cards of a layer to reduce crossings; a card sits under the mean
 * of the cards that lead to it, so the main path runs straight and branches sit beside it.
 *
 * With lanes (`node.lane`) every lane is a column of its own, in the order the lanes first appear, and a card never leaves
 * its column, so the bands drawn around the lanes ({@link laneBands}) never overlap. A card without a lane takes the column
 * of the card that leads to it (the trigger: of the first card it leads to).
 */
export function autoLayout(def: FlowDefinition, opts: LayoutOptions = {}): Record<string, FlowPosition> {
  const ids = def.nodes.map(n => n.id);
  const nodeById = new Map(def.nodes.map(n => [n.id, n]));
  const portCache = new Map<string, string[]>();
  const ports = (id: string) => {
    let list = portCache.get(id);
    if (!list) { const node = nodeById.get(id)!; list = (opts.ports ?? ((n: FlowNode) => inferPorts(n, def.edges)))(node); portCache.set(id, list); }
    return list;
  };
  const width = (id: string) => cardWidth(ports(id).length);
  const known = new Set(ids);
  const out = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const e of def.edges) {
    if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue;
    out.get(e.from)!.push(e.to);
  }

  // Depth-first from the trigger, then from every card nothing reaches yet: the edge back to a card still being visited
  // closes a cycle and is dropped, the others make a DAG.
  const state = new Map<string, 0 | 1 | 2>();
  const order: string[] = [];
  const dag = new Map<string, string[]>(ids.map(id => [id, []]));
  const incoming = new Map<string, number>(ids.map(id => [id, 0]));
  const visit = (start: string) => {
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }];
    state.set(start, 1);
    order.push(start);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const children = out.get(top.id)!;
      if (top.next >= children.length) {
        state.set(top.id, 2);
        stack.pop();
        continue;
      }
      const child = children[top.next++];
      if (state.get(child) === 1) continue;
      if (!dag.get(top.id)!.includes(child)) {
        dag.get(top.id)!.push(child);
        incoming.set(child, (incoming.get(child) ?? 0) + 1);
      }
      if (!state.has(child)) {
        state.set(child, 1);
        order.push(child);
        stack.push({ id: child, next: 0 });
      }
    }
  };
  const first = ids.find(id => id === 'trigger') ?? ids[0];
  if (first !== undefined) visit(first);
  for (const id of ids) if (!state.has(id)) visit(id);

  // Layer = longest path from a root, over the DAG in topological order
  const layer = new Map<string, number>(ids.map(id => [id, 0]));
  const pending = new Map(incoming);
  const queue = ids.filter(id => (pending.get(id) ?? 0) === 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const child of dag.get(id)!) {
      layer.set(child, Math.max(layer.get(child)!, layer.get(id)! + 1));
      pending.set(child, pending.get(child)! - 1);
      if (pending.get(child) === 0) queue.push(child);
    }
  }
  const parents = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const [from, children] of dag) for (const child of children) parents.get(child)!.push(from);

  // Lanes: columns in the order of first appearance
  const discovered = new Map(order.map((id, i) => [id, i]));
  const byDiscovery = [...ids].sort((a, b) => discovered.get(a)! - discovered.get(b)!);
  const lanes = [...new Set(def.nodes.map(n => n.lane).filter((l): l is string => !!l))];
  const laneOf = new Map<string, string>();
  if (lanes.length === 0) {
    lanes.push('');
    for (const id of ids) laneOf.set(id, '');
  } else {
    for (const n of def.nodes) if (n.lane) laneOf.set(n.id, n.lane);
    const byLayer = [...byDiscovery].sort((a, b) => layer.get(a)! - layer.get(b)! || discovered.get(a)! - discovered.get(b)!);
    for (const id of byLayer) {
      if (laneOf.has(id)) continue;
      const from = parents.get(id)!.map(p => laneOf.get(p)).find(Boolean);
      if (from) laneOf.set(id, from);
    }
    for (const id of [...byLayer].reverse()) {
      if (laneOf.has(id)) continue;
      const to = dag.get(id)!.map(c => laneOf.get(c)).find(Boolean);
      laneOf.set(id, to ?? lanes[0]);
    }
  }

  // Cards of a lane in a layer, in the order they are drawn
  const cells = new Map<string, string[]>();
  const cellKey = (lane: string, l: number) => `${lane}\u0000${l}`;
  let depth = 0;
  for (const id of byDiscovery) {
    const key = cellKey(laneOf.get(id)!, layer.get(id)!);
    cells.set(key, [...(cells.get(key) ?? []), id]);
    depth = Math.max(depth, layer.get(id)!);
  }
  const span = (members: string[]) => members.reduce((s, id) => s + width(id), 0) + (members.length - 1) * GAP_X;
  const slots = new Map<string, number>(lanes.map(lane => [lane, NODE_WIDTH]));
  for (const [key, members] of cells) {
    const lane = key.split('\u0000')[0];
    slots.set(lane, Math.max(slots.get(lane) ?? NODE_WIDTH, span(members)));
  }
  const laneX = new Map<string, number>();
  const laneW = new Map<string, number>();
  let cursor = 0;
  for (const lane of lanes) {
    laneX.set(lane, cursor);
    laneW.set(lane, slots.get(lane)!);
    cursor += slots.get(lane)! + LANE_GAP;
  }

  const x = new Map<string, number>();
  const place = (lane: string, members: string[]) => {
    let at = laneX.get(lane)! + (laneW.get(lane)! - span(members)) / 2;
    for (const id of members) { x.set(id, at); at += width(id) + GAP_X; }
  };
  for (const [key, members] of cells) place(key.split('\u0000')[0], members);

  // The edge a card is reached by, to know under which port of its parent it wants to sit
  const portOf = new Map<string, string>();
  for (const e of def.edges) if (known.has(e.from) && known.has(e.to) && e.from !== e.to && !portOf.has(`${e.from}>${e.to}`)) portOf.set(`${e.from}>${e.to}`, e.port);
  const fraction = (from: string, to: string) => {
    const list = ports(from);
    const i = list.indexOf(portOf.get(`${from}>${to}`) ?? '');
    return i < 0 ? 0.5 : portFractions(list)[i];
  };
  /** Where a card wants its left edge so that its input (centre) is under the port of the parent it is reached by. */
  const underParent = (id: string, parent: string) => x.get(parent)! + fraction(parent, id) * width(parent) - width(id) / 2;
  /** … and so that the port that leads to a child is over the child's input. */
  const overChild = (id: string, child: string) => x.get(child)! + width(child) / 2 - fraction(id, child) * width(id);

  const children = dag;
  const sweep = (down: boolean) => {
    for (let step = 0; step <= depth; step++) {
      const l = down ? step : depth - step;
      for (const lane of lanes) {
        const key = cellKey(lane, l);
        const members = cells.get(key);
        if (!members || members.length < 2) continue;
        const neighbours = (id: string) => (down ? parents.get(id)! : children.get(id)!).filter(n => layer.get(n)! !== l && (layer.get(n)! < l) === down);
        const keyed = members.map((id, i) => {
          const near = neighbours(id);
          const want = near.length === 0 ? x.get(id)! : near.reduce((s, n) => s + (down ? underParent(id, n) : overChild(id, n)), 0) / near.length;
          return { id, i, key: want };
        });
        const sorted = keyed.sort((a, b) => a.key - b.key || a.i - b.i).map(k => k.id);
        cells.set(key, sorted);
        place(lane, sorted);
      }
    }
  };
  for (let i = 0; i < 3; i++) { sweep(true); sweep(false); }
  sweep(true);

  // Straighten: a card goes under the port of its parents (or over its children), then the cells are resolved left to right
  const straighten = (down: boolean) => {
    for (let step = 0; step <= depth; step++) {
      const l = down ? step : depth - step;
      for (const lane of lanes) {
        const members = cells.get(cellKey(lane, l));
        if (!members) continue;
        const wanted = members.map(id => {
          const near = (down ? parents.get(id)! : children.get(id)!).filter(n => layer.get(n)! !== l);
          const same = near.filter(n => laneOf.get(n) === lane);
          const use = same.length > 0 ? same : near;
          return use.length === 0 ? x.get(id)! : use.reduce((s, n) => s + (down ? underParent(id, n) : overChild(id, n)), 0) / use.length;
        });
        const left = laneX.get(lane)!;
        const right = left + laneW.get(lane)!;
        const n = members.length;
        // Inside the lane, with room left for the cards on either side, then pushed apart left to right
        const before = (i: number) => members.slice(0, i).reduce((s, id) => s + width(id) + GAP_X, 0);
        const after = (i: number) => members.slice(i).reduce((s, id) => s + width(id), 0) + (n - 1 - i) * GAP_X;
        const placed = wanted.map((w, i) => Math.min(Math.max(w, left + before(i)), right - after(i)));
        for (let i = 1; i < n; i++) placed[i] = Math.max(placed[i], placed[i - 1] + width(members[i - 1]) + GAP_X);
        for (let i = 0; i < n; i++) x.set(members[i], placed[i]);
      }
    }
  };
  straighten(true);
  straighten(false);
  straighten(true);

  const positions: Record<string, FlowPosition> = {};
  for (const id of ids) positions[id] = { x: Math.round(x.get(id)!), y: layer.get(id)! * (NODE_HEIGHT + GAP_Y) };
  return positions;
}

/**
 * Positions for the nodes that have none: the whole definition is laid out when none has one, otherwise the new nodes
 * go below the lowest node that has a position. Positions that exist are never changed.
 */
export function ensurePositions(def: FlowDefinition, opts: LayoutOptions = {}): FlowDefinition {
  const missing = def.nodes.filter(n => !n.position);
  if (missing.length === 0) return def;
  const layout = autoLayout(def, opts);
  const placed = def.nodes.filter(n => n.position);
  const below = placed.length === 0 ? 0 : Math.max(...placed.map(n => n.position!.y)) + NODE_HEIGHT + GAP_Y - Math.min(...missing.map(n => layout[n.id].y));
  return { ...def, nodes: def.nodes.map(n => (n.position ? n : { ...n, position: { x: layout[n.id].x, y: layout[n.id].y + below } })) };
}

/** Every node laid out again ("Tidy up"). */
export function tidy(def: FlowDefinition, opts: LayoutOptions = {}): FlowDefinition {
  const layout = autoLayout(def, opts);
  return { ...def, nodes: def.nodes.map(n => ({ ...n, position: layout[n.id] })) };
}
