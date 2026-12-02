import type { PluginDependencyGraph, PluginGraphEdge, PluginGraphNode } from '../../types';

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 46;
const COLUMN_GAP = 64;
const ROW_GAP = 14;
const PAD = 8;

export interface PlacedNode {
  node: PluginGraphNode;
  /** 0: needs nothing (leftmost); each dependent one column right of its rightmost dependency. */
  layer: number;
  row: number;
  x: number;
  y: number;
}

export interface PlacedEdge {
  edge: PluginGraphEdge;
  /** An SVG path from the dependent's left side to the dependency's right side. */
  path: string;
}

export interface GraphLayout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
  /** Plugins without dependencies or dependents (not drawn). */
  unrelated: number;
}

/**
 * The layered drawing of the plugins that take part in a dependency: dependencies on the left, the plugins that need
 * them on the right (a plugin's column is one past its rightmost dependency; cycles are cut where they close). Rows
 * follow the dependencies' rows (barycenter), then the id, so the same graph always draws the same.
 */
export function layoutGraph(graph: PluginDependencyGraph): GraphLayout {
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const edges = graph.edges.filter(e => e.from !== e.to && byId.has(e.from) && byId.has(e.to));
  const involved = new Set(edges.flatMap(e => [e.from, e.to]));
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);

  const layer = new Map<string, number>();
  const visiting = new Set<string>();
  const layerOf = (id: string): number => {
    const known = layer.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // a cycle: the edge that closes it does not push the column
    visiting.add(id);
    const deps = out.get(id) ?? [];
    const value = deps.length === 0 ? 0 : 1 + Math.max(...deps.map(layerOf));
    visiting.delete(id);
    layer.set(id, value);
    return value;
  };
  const ids = [...involved].sort();
  ids.forEach(layerOf);

  const columns: string[][] = [];
  for (const id of ids) (columns[layer.get(id)!] ??= []).push(id);
  const rowOf = new Map<string, number>();
  columns.forEach((column, index) => {
    if (index > 0) {
      const center = (id: string) => {
        const rows = (out.get(id) ?? []).map(d => rowOf.get(d)).filter((r): r is number => r !== undefined);
        return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.MAX_SAFE_INTEGER;
      };
      column.sort((a, b) => center(a) - center(b) || a.localeCompare(b));
    }
    column.forEach((id, row) => rowOf.set(id, row));
  });

  const tallest = Math.max(0, ...columns.map(c => c?.length ?? 0));
  const step = NODE_HEIGHT + ROW_GAP;
  const nodes: PlacedNode[] = [];
  columns.forEach((column, index) => {
    const offset = ((tallest - column.length) * step) / 2;
    column.forEach((id, row) => nodes.push({
      node: byId.get(id)!, layer: index, row, x: PAD + index * (NODE_WIDTH + COLUMN_GAP), y: PAD + offset + row * step,
    }));
  });
  const at = new Map(nodes.map(n => [n.node.id, n]));
  const placed: PlacedEdge[] = edges.map(edge => {
    const from = at.get(edge.from)!;
    const to = at.get(edge.to)!;
    const x1 = from.x;
    const y1 = from.y + NODE_HEIGHT / 2;
    const x2 = to.x + NODE_WIDTH;
    const y2 = to.y + NODE_HEIGHT / 2;
    const bend = Math.max(24, Math.abs(x1 - x2) / 2);
    return { edge, path: `M ${x1} ${y1} C ${x1 - bend} ${y1}, ${x2 + bend} ${y2}, ${x2} ${y2}` };
  });

  return {
    nodes,
    edges: placed,
    width: columns.length ? PAD * 2 + columns.length * NODE_WIDTH + (columns.length - 1) * COLUMN_GAP : 0,
    height: tallest ? PAD * 2 + tallest * step - ROW_GAP : 0,
    unrelated: graph.nodes.filter(n => !involved.has(n.id)).length,
  };
}
