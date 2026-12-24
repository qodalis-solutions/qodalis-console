import type { FlowDefinition, FlowPosition } from '../types';

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 96;
const GAP_X = 60;
const GAP_Y = 80;

/**
 * A layered layout, top to bottom, for the whole definition: a node sits one layer below the deepest node that leads to
 * it (edges that close a cycle are ignored), the branches of a node side by side in the order of its edges.
 */
export function autoLayout(def: FlowDefinition): Record<string, FlowPosition> {
  const ids = def.nodes.map(n => n.id);
  const known = new Set(ids);
  const out = new Map<string, string[]>(ids.map(id => [id, []]));
  const incoming = new Map<string, number>(ids.map(id => [id, 0]));
  for (const e of def.edges) {
    if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue;
    out.get(e.from)!.push(e.to);
  }

  // Depth-first from the trigger, then from every node nothing reaches yet: the edge that returns to a node still being
  // visited closes a cycle and is dropped, the others make a DAG.
  const state = new Map<string, 0 | 1 | 2>();
  const order: string[] = [];
  const dag = new Map<string, string[]>(ids.map(id => [id, []]));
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
      dag.get(top.id)!.push(child);
      incoming.set(child, (incoming.get(child) ?? 0) + 1);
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

  const layers: string[][] = [];
  const discovered = new Map(order.map((id, i) => [id, i]));
  for (const id of [...ids].sort((a, b) => discovered.get(a)! - discovered.get(b)!)) (layers[layer.get(id)!] ??= []).push(id);

  // A few sweeps pull each node under the average position of its parents (fewer crossings, branches stay together)
  const rank = new Map<string, number>();
  layers.forEach(l => l.forEach((id, i) => rank.set(id, i)));
  const parents = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const [from, children] of dag) for (const child of children) parents.get(child)!.push(from);
  for (let sweep = 0; sweep < 3; sweep++) {
    for (let l = 1; l < layers.length; l++) {
      const mean = (id: string) => {
        const p = parents.get(id)!.filter(x => layer.get(x)! < l);
        return p.length === 0 ? rank.get(id)! : p.reduce((s, x) => s + rank.get(x)!, 0) / p.length;
      };
      layers[l] = layers[l].map((id, i) => ({ id, key: mean(id), i })).sort((a, b) => a.key - b.key || a.i - b.i).map(x => x.id);
      layers[l].forEach((id, i) => rank.set(id, i));
    }
  }

  const widest = Math.max(0, ...layers.map(l => l?.length ?? 0));
  const span = widest * NODE_WIDTH + Math.max(0, widest - 1) * GAP_X;
  const positions: Record<string, FlowPosition> = {};
  layers.forEach((members, depth) => {
    if (!members) return;
    const width = members.length * NODE_WIDTH + (members.length - 1) * GAP_X;
    members.forEach((id, i) => {
      positions[id] = { x: Math.round((span - width) / 2 + i * (NODE_WIDTH + GAP_X)), y: depth * (NODE_HEIGHT + GAP_Y) };
    });
  });
  return positions;
}

/**
 * Positions for the nodes that have none: the whole definition is laid out when none has one, otherwise the new nodes
 * go below the lowest node that has a position. Positions that exist are never changed.
 */
export function ensurePositions(def: FlowDefinition): FlowDefinition {
  const missing = def.nodes.filter(n => !n.position);
  if (missing.length === 0) return def;
  const layout = autoLayout(def);
  const placed = def.nodes.filter(n => n.position);
  const below = placed.length === 0 ? 0 : Math.max(...placed.map(n => n.position!.y)) + NODE_HEIGHT + GAP_Y - Math.min(...missing.map(n => layout[n.id].y));
  return { ...def, nodes: def.nodes.map(n => (n.position ? n : { ...n, position: { x: layout[n.id].x, y: layout[n.id].y + below } })) };
}

/** Every node laid out again ("Tidy up"). */
export function tidy(def: FlowDefinition): FlowDefinition {
  const layout = groupByLane(def, autoLayout(def));
  return { ...def, nodes: def.nodes.map(n => ({ ...n, position: layout[n.id] })) };
}

/**
 * With lanes, each lane gets its own columns (in the order the lanes first appear): within a layer the steps of a lane
 * stay together, so a band around them does not cross another lane's steps. Without lanes the layout is unchanged.
 */
export function groupByLane(def: FlowDefinition, layout: Record<string, FlowPosition>): Record<string, FlowPosition> {
  const lanes = [...new Set(def.nodes.map(n => n.lane ?? ''))];
  if (!def.nodes.some(n => n.lane)) return layout;
  // The trigger and steps without a lane form a lane of their own, first
  const order = lanes.includes('') ? ['', ...lanes.filter(l => l !== '')] : lanes;
  const laneOf = new Map(def.nodes.map(n => [n.id, n.lane ?? '']));
  const rows = new Map<number, Map<string, string[]>>();
  for (const n of def.nodes) {
    const row = layout[n.id].y;
    const byLane = rows.get(row) ?? new Map<string, string[]>();
    byLane.set(laneOf.get(n.id)!, [...(byLane.get(laneOf.get(n.id)!) ?? []), n.id]);
    rows.set(row, byLane);
  }
  const widthOf = (lane: string) => Math.max(1, ...[...rows.values()].map(r => r.get(lane)?.length ?? 0));
  const start = new Map<string, number>();
  let x = 0;
  for (const lane of order) {
    start.set(lane, x);
    x += widthOf(lane) * (NODE_WIDTH + GAP_X) + GAP_X;
  }
  const out: Record<string, FlowPosition> = {};
  for (const byLane of rows.values()) {
    for (const [lane, ids] of byLane) {
      ids.sort((a, b) => layout[a].x - layout[b].x).forEach((id, i) => { out[id] = { x: start.get(lane)! + i * (NODE_WIDTH + GAP_X), y: layout[id].y }; });
    }
  }
  return out;
}
