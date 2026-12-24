import { describe, expect, it } from 'vitest';
import type { FlowDefinition, FlowEdge, FlowNode } from '../types';
import { NODE_HEIGHT, NODE_WIDTH, autoLayout, ensurePositions, groupByLane, tidy } from './autoLayout';
import { laneBands } from './LaneBand';

const node = (id: string, extra: Partial<FlowNode> = {}): FlowNode => ({ id, type: id === 'trigger' ? 'trigger.manual' : 'action.command', config: {}, ...extra });
const edge = (from: string, to: string, port = 'out', id = `${from}-${to}-${port}`): FlowEdge => ({ id, from, to, port });
const def = (ids: string[], edges: FlowEdge[]): FlowDefinition => ({ schema: 1, nodes: ids.map(id => node(id)), edges });

function overlaps(pos: Record<string, { x: number; y: number }>) {
  const ids = Object.keys(pos);
  const hits: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = pos[ids[i]];
      const b = pos[ids[j]];
      if (a.x < b.x + NODE_WIDTH && b.x < a.x + NODE_WIDTH && a.y < b.y + NODE_HEIGHT && b.y < a.y + NODE_HEIGHT) hits.push(`${ids[i]}/${ids[j]}`);
    }
  }
  return hits;
}

describe('autoLayout', () => {
  it('lays a chain out top to bottom', () => {
    const p = autoLayout(def(['trigger', 'a', 'b'], [edge('trigger', 'a'), edge('a', 'b')]));
    expect(p.trigger.y).toBeLessThan(p.a.y);
    expect(p.a.y).toBeLessThan(p.b.y);
    expect(p.a.x).toBe(p.trigger.x);
  });

  it('puts the branches of a node side by side, in the order of its edges', () => {
    const p = autoLayout(def(['trigger', 'check', 'yes', 'no'], [edge('trigger', 'check'), edge('check', 'yes', 'true'), edge('check', 'no', 'false')]));
    expect(p.yes.y).toBe(p.no.y);
    expect(p.yes.x).toBeLessThan(p.no.x);
    expect(p.yes.y).toBeGreaterThan(p.check.y);
    expect(overlaps(p)).toEqual([]);
  });

  it('puts a node below every node that leads to it', () => {
    const p = autoLayout(def(['trigger', 'a', 'b', 'join'], [edge('trigger', 'a'), edge('trigger', 'b'), edge('a', 'join'), edge('b', 'join'), edge('trigger', 'join', 'x')]));
    expect(p.join.y).toBeGreaterThan(p.a.y);
    expect(p.join.y).toBeGreaterThan(p.b.y);
    const long = autoLayout(def(['trigger', 'a', 'b', 'c'], [edge('trigger', 'a'), edge('a', 'b'), edge('b', 'c'), edge('trigger', 'c', 'x')]));
    expect(long.c.y).toBeGreaterThan(long.b.y);
  });

  it('copes with a cycle and with edges to unknown nodes and to itself', () => {
    const p = autoLayout(def(['trigger', 'a', 'b'], [edge('trigger', 'a'), edge('a', 'b'), edge('b', 'a', 'out'), edge('a', 'a', 'x'), edge('a', 'ghost', 'y'), edge('ghost', 'a', 'z')]));
    expect(p.a.y).toBeGreaterThan(p.trigger.y);
    expect(p.b.y).toBeGreaterThan(p.a.y);
    expect(overlaps(p)).toEqual([]);
  });

  it('gives nodes nothing leads to a position too', () => {
    const p = autoLayout(def(['trigger', 'a', 'lonely'], [edge('trigger', 'a')]));
    expect(Object.keys(p).sort()).toEqual(['a', 'lonely', 'trigger']);
    expect(overlaps(p)).toEqual([]);
  });

  it('handles an empty definition', () => {
    expect(autoLayout({ schema: 1, nodes: [], edges: [] })).toEqual({});
  });

  it('is stable: the same definition gives the same layout', () => {
    const d = def(['trigger', 'a', 'b', 'c'], [edge('trigger', 'a'), edge('a', 'b', 'true'), edge('a', 'c', 'false')]);
    expect(autoLayout(d)).toEqual(autoLayout(d));
  });

  it('lays out 200 nodes without overlaps in under 200 ms', () => {
    // a trigger, then 66 branching steps (each splits in two and the branches join again) = 1 + 66 * 3 = 199, plus an end
    const ids = ['trigger'];
    const edges: FlowEdge[] = [];
    let last = 'trigger';
    for (let i = 0; i < 66; i++) {
      const [c, l, r] = [`c${i}`, `l${i}`, `r${i}`];
      ids.push(c, l, r);
      edges.push(edge(last, c), edge(c, l, 'true'), edge(c, r, 'false'));
      last = i === 65 ? last : r;
      if (i < 65) edges.push(edge(l, `c${i + 1}`, 'out'), edge(r, `c${i + 1}`, 'out'));
    }
    ids.push('end');
    edges.push(edge('r65', 'end'));
    expect(ids).toHaveLength(200);
    const d = def(ids, edges);
    const started = performance.now();
    const p = autoLayout(d);
    const took = performance.now() - started;
    expect(took).toBeLessThan(200);
    expect(Object.keys(p)).toHaveLength(200);
    expect(overlaps(p)).toEqual([]);
    for (const e of d.edges) expect(p[e.to].y, `${e.from}->${e.to}`).toBeGreaterThan(p[e.from].y);
  });
});

describe('ensurePositions', () => {
  it('lays everything out when no node has a position', () => {
    const d = ensurePositions(def(['trigger', 'a'], [edge('trigger', 'a')]));
    expect(d.nodes.every(n => n.position)).toBe(true);
  });

  it('keeps positions that exist untouched and puts new nodes below them', () => {
    const d: FlowDefinition = {
      schema: 1,
      nodes: [node('trigger', { position: { x: 500, y: 40 } }), node('a', { position: { x: 100, y: 900 } }), node('fresh')],
      edges: [edge('trigger', 'a'), edge('a', 'fresh')],
    };
    const next = ensurePositions(d);
    expect(next.nodes[0].position).toEqual({ x: 500, y: 40 });
    expect(next.nodes[1].position).toEqual({ x: 100, y: 900 });
    expect(next.nodes[2].position!.y).toBeGreaterThanOrEqual(900 + NODE_HEIGHT);
  });

  it('returns the same object when every node has a position', () => {
    const d: FlowDefinition = { schema: 1, nodes: [node('trigger', { position: { x: 0, y: 0 } })], edges: [] };
    expect(ensurePositions(d)).toBe(d);
  });
});

describe('tidy', () => {
  it('moves every node, including those that had a position', () => {
    const d: FlowDefinition = { schema: 1, nodes: [node('trigger', { position: { x: 9, y: 9 } }), node('a', { position: { x: 9, y: 9 } })], edges: [edge('trigger', 'a')] };
    const next = tidy(d);
    expect(next.nodes[0].position).not.toEqual(next.nodes[1].position);
    expect(next.nodes[1].position!.y).toBeGreaterThan(next.nodes[0].position!.y);
  });
});

describe('lanes', () => {
  const laned = (): FlowDefinition => ({
    schema: 1,
    nodes: [node('trigger'), node('a', { lane: 'Sales' }), node('b', { lane: 'Finance' }), node('c', { lane: 'Sales' }), node('d', { lane: 'Finance' })],
    edges: [edge('trigger', 'a'), edge('trigger', 'b'), edge('a', 'c'), edge('b', 'd')],
  });

  it('leaves a layout without lanes alone', () => {
    const plain = def(['trigger', 'a', 'b'], [edge('trigger', 'a'), edge('trigger', 'b')]);
    const layout = autoLayout(plain);
    expect(groupByLane(plain, layout)).toBe(layout);
  });

  it('Tidy up gives each lane its own columns: the bands of two lanes do not overlap', () => {
    const tidied = tidy(laned());
    const bands = laneBands(tidied);
    expect(bands.map(b => b.lane).sort()).toEqual(['Finance', 'Sales']);
    const [one, two] = bands;
    const apart = one.x + one.width <= two.x || two.x + two.width <= one.x;
    expect(apart).toBe(true);
    expect(overlaps(Object.fromEntries(tidied.nodes.map(n => [n.id, n.position!])))).toEqual([]);
  });

  it('a band wraps the positions the steps have now', () => {
    const d = { ...laned(), nodes: laned().nodes.map(n => ({ ...n, position: { x: n.id === 'a' ? 100 : 400, y: n.id === 'c' ? 300 : 0 } })) };
    const sales = laneBands(d).find(b => b.lane === 'Sales')!;
    expect(sales.x).toBeLessThan(100);
    expect(sales.x + sales.width).toBeGreaterThan(400 + NODE_WIDTH);
    expect(sales.y + sales.height).toBeGreaterThan(300 + NODE_HEIGHT);
  });
});
