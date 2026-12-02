import { describe, expect, it } from 'vitest';
import { layoutGraph, NODE_WIDTH } from './dependencyGraphLayout';
import type { PluginGraphEdge } from '../../types';

const node = (id: string, status = 'loaded') => ({ id, status });
const edge = (from: string, to: string, kind: PluginGraphEdge['kind'] = 'requires'): PluginGraphEdge => ({ from, to, kind, status: 'ok' });

describe('layoutGraph', () => {
  it('puts dependencies left and each dependent one column past its rightmost dependency', () => {
    const layout = layoutGraph({
      nodes: ['site', 'store', 'contacts', 'users', 'lonely'].map(id => node(id)),
      edges: [edge('store', 'contacts'), edge('contacts', 'users'), edge('site', 'store'), edge('site', 'users', 'optional')],
    });
    const layer = Object.fromEntries(layout.nodes.map(n => [n.node.id, n.layer]));
    expect(layer).toEqual({ users: 0, contacts: 1, store: 2, site: 3 });
    expect(layout.unrelated).toBe(1);
    expect(layout.edges).toHaveLength(4);
    expect(layout.width).toBeGreaterThan(4 * NODE_WIDTH);
    // An edge runs from the dependent's left side to the dependency's right side
    const store = layout.nodes.find(n => n.node.id === 'store')!;
    expect(layout.edges[0].path.startsWith(`M ${store.x} `)).toBe(true);
  });

  it('orders a column by its dependencies (barycenter), then by id', () => {
    const layout = layoutGraph({
      nodes: ['a', 'b', 'x', 'y'].map(id => node(id)),
      edges: [edge('y', 'a'), edge('x', 'b')],
    });
    const column = (n: number) => layout.nodes.filter(p => p.layer === n).sort((p, q) => p.row - q.row).map(p => p.node.id);
    expect(column(0)).toEqual(['a', 'b']);
    expect(column(1)).toEqual(['y', 'x']);
  });

  it('cuts a cycle where it closes instead of looping', () => {
    const layout = layoutGraph({ nodes: [node('a'), node('b')], edges: [edge('a', 'b'), edge('b', 'a')] });
    expect(layout.nodes).toHaveLength(2);
    expect(new Set(layout.nodes.map(n => n.layer)).size).toBe(2);
  });

  it('draws nothing without edges, and ignores self and dangling edges', () => {
    expect(layoutGraph({ nodes: [node('a')], edges: [] })).toMatchObject({ nodes: [], edges: [], width: 0, height: 0, unrelated: 1 });
    expect(layoutGraph({ nodes: [node('a')], edges: [edge('a', 'a'), edge('a', 'ghost')] }).edges).toHaveLength(0);
  });
});
