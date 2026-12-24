import { describe, expect, it } from 'vitest';
import type { FlowDefinition, FlowEdge, FlowNode } from '../types';
import { NODE_HEIGHT, NODE_WIDTH, autoLayout, ensurePositions, tidy } from './autoLayout';
import { moveNode } from './definition';
import { geometryOf, roundedPath, routeAll, type Point } from './edgeRoute';
import { cardWidth, inferPorts } from './ports';
import { HEADER, effectiveLanes, laneBands } from './LaneBand';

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

/** The order-fulfilment shape: three lanes, a loop, a branch with a wait, error edges to one handler. */
function bigFlow(): FlowDefinition {
  const lane = (id: string, l?: string) => node(id, l ? { lane: l } : {});
  return {
    schema: 1,
    nodes: [lane('trigger'), lane('has_lines', 'System'), lane('each_line', 'System'), lane('add_line', 'System'), lane('over_limit', 'System'), lane('review', 'Finance'), lane('escalate', 'Finance'),
      lane('pack', 'Warehouse'), lane('tell', 'System'), lane('rejected', 'Finance'), lane('alert', 'System'), lane('shipped'), lane('refused'), lane('abandoned'), lane('failed')],
    edges: [edge('trigger', 'has_lines'), edge('has_lines', 'each_line'), edge('has_lines', 'alert', 'error'), edge('each_line', 'add_line', 'each'), edge('each_line', 'over_limit', 'done'), edge('add_line', 'each_line'),
      edge('over_limit', 'review', 'case:true'), edge('over_limit', 'pack', 'default'), edge('review', 'pack', 'approve'), edge('review', 'rejected', 'reject'), edge('review', 'escalate', 'timeout'),
      edge('escalate', 'pack', 'approve'), edge('escalate', 'rejected', 'reject'), edge('escalate', 'abandoned', 'timeout'), edge('pack', 'tell'), edge('pack', 'alert', 'error'), edge('tell', 'shipped'),
      edge('tell', 'alert', 'error'), edge('rejected', 'refused'), edge('alert', 'failed')],
  };
}

describe('lanes', () => {
  const laned = (): FlowDefinition => ({
    schema: 1,
    nodes: [node('trigger'), node('a', { lane: 'Sales' }), node('b', { lane: 'Finance' }), node('c', { lane: 'Sales' }), node('d', { lane: 'Finance' })],
    edges: [edge('trigger', 'a'), edge('trigger', 'b'), edge('a', 'c'), edge('b', 'd')],
  });

  const big = bigFlow;

  it('keeps a layout without lanes free of bands', () => {
    expect(laneBands(tidy(def(['trigger', 'a', 'b'], [edge('trigger', 'a'), edge('trigger', 'b')])))).toEqual([]);
  });

  it('Tidy up gives each lane its own columns: the bands of two lanes do not overlap', () => {
    const tidied = tidy(laned());
    const bands = laneBands(tidied);
    expect(bands.map(b => b.lane).sort()).toEqual(['Finance', 'Sales']);
    const [one, two] = bands;
    expect(one.x + one.width <= two.x || two.x + two.width <= one.x).toBe(true);
    expect(overlaps(Object.fromEntries(tidied.nodes.map(n => [n.id, n.position!])))).toEqual([]);
  });

  it('orders the lanes by their first appearance', () => {
    const bands = laneBands(tidy(big()));
    expect(bands.map(b => b.lane)).toEqual(['System', 'Finance', 'Warehouse']);
  });

  it('draws bands that never overlap, every card inside its band, none overlapping another', () => {
    for (const d of [tidy(big()), tidy(laned())]) {
      const bands = laneBands(d);
      for (let i = 0; i < bands.length; i++) for (let j = i + 1; j < bands.length; j++) expect(bands[i].x + bands[i].width <= bands[j].x || bands[j].x + bands[j].width <= bands[i].x, `${bands[i].lane}/${bands[j].lane}`).toBe(true);
      const lanes = effectiveLanes(d);
      for (const n of d.nodes) {
        const band = bands.find(b => b.lane === lanes.get(n.id))!;
        expect(band, n.id).toBeDefined();
        expect(n.position!.x, n.id).toBeGreaterThanOrEqual(band.x);
        expect(n.position!.x + NODE_WIDTH, n.id).toBeLessThanOrEqual(band.x + band.width);
        expect(n.position!.y, n.id).toBeGreaterThanOrEqual(band.y + HEADER);
        expect(n.position!.y + NODE_HEIGHT, n.id).toBeLessThanOrEqual(band.y + band.height);
      }
      expect(overlaps(Object.fromEntries(d.nodes.map(n => [n.id, n.position!])))).toEqual([]);
    }
  });

  it('keeps a card with a lane in that lane column, and the others with the card that leads to them', () => {
    const d = tidy(big());
    const lanes = effectiveLanes(d);
    expect(lanes.get('pack')).toBe('Warehouse');
    expect(lanes.get('shipped')).toBe('System');
    expect(lanes.get('abandoned')).toBe('Finance');
    expect(lanes.get('trigger')).toBe('System');
  });

  it('is deterministic and puts every edge forward except the loop back', () => {
    expect(tidy(big())).toEqual(tidy(big()));
    const d = tidy(big());
    const y = Object.fromEntries(d.nodes.map(n => [n.id, n.position!.y]));
    for (const e of d.edges) if (!(e.from === 'add_line' && e.to === 'each_line')) expect(y[e.to], `${e.from}->${e.to}`).toBeGreaterThan(y[e.from]);
  });

  it('a card dropped in another lane\'s band takes that lane', () => {
    const d = tidy(laned());
    const finance = laneBands(d).find(b => b.lane === 'Finance')!;
    const moved = moveNode(d, 'a', { x: finance.x + 30, y: 400 });
    expect(moved.nodes.find(n => n.id === 'a')!.lane).toBe('Finance');
    const same = moveNode(d, 'a', { x: d.nodes.find(n => n.id === 'a')!.position!.x + 5, y: 400 });
    expect(same.nodes.find(n => n.id === 'a')!.lane).toBe('Sales');
  });

  it('a band wraps the positions the steps have now', () => {
    const d = { ...laned(), nodes: laned().nodes.map(n => ({ ...n, position: { x: n.lane === 'Finance' ? 900 : n.id === 'c' ? 400 : 100, y: n.id === 'c' ? 300 : 0 } })) };
    const sales = laneBands(d).find(b => b.lane === 'Sales')!;
    expect(sales.x).toBeLessThan(100);
    expect(sales.x + sales.width).toBeGreaterThan(400 + NODE_WIDTH);
    expect(sales.y + sales.height).toBeGreaterThan(300 + NODE_HEIGHT);
  });
});

describe('routeAll', () => {
  const ports = (n: FlowDefinition['nodes'][number], d: FlowDefinition) => inferPorts(n, d.edges);
  const route = (d: FlowDefinition) => routeAll(d, geometryOf(d, id => ports(d.nodes.find(n => n.id === id)!, d), new Map(d.nodes.map(n => [n.id, cardWidth(ports(n, d).length)] as const))));
  const segments = (pts: Point[]) => pts.slice(1).map((p, i) => ({ a: pts[i], b: p }));

  it('draws a chain of single successors with no bend', () => {
    const d = tidy(def(['trigger', 'a', 'b', 'c'], [edge('trigger', 'a'), edge('a', 'b'), edge('b', 'c')]));
    for (const pts of route(d).values()) expect(pts, JSON.stringify(pts)).toHaveLength(2);
    for (const pts of route(d).values()) expect(pts[0].x).toBe(pts[1].x);
  });

  it('routes every edge orthogonally from its port to the top of its target', () => {
    const d = tidy(bigFlow());
    const routes = route(d);
    expect(routes.size).toBe(d.edges.length);
    for (const e of d.edges) {
      const pts = routes.get(e.id)!;
      for (const s of segments(pts)) expect(s.a.x === s.b.x || s.a.y === s.b.y, `${e.id} ${JSON.stringify(pts)}`).toBe(true);
      const to = d.nodes.find(n => n.id === e.to)!.position!;
      expect(pts[pts.length - 1]).toEqual({ x: to.x + cardWidth(ports(d.nodes.find(n => n.id === e.to)!, d).length) / 2, y: to.y });
    }
  });

  it('gives every edge its own track: no two edges share a stretch, except the first (one port) and the last (one target)', () => {
    const d = tidy(bigFlow());
    const routes = route(d);
    const list = d.edges.map(e => ({ e, segs: segments(routes.get(e.id)!) }));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = list[i]; const B = list[j];
      A.segs.forEach((s, si) => B.segs.forEach((u, ui) => {
        const sameDir = s.a.x === s.b.x && u.a.x === u.b.x ? 'v' : s.a.y === s.b.y && u.a.y === u.b.y ? 'h' : '';
        if (!sameDir) return;
        const pos = sameDir === 'v' ? Math.abs(s.a.x - u.a.x) : Math.abs(s.a.y - u.a.y);
        const [s1, s2] = sameDir === 'v' ? [Math.min(s.a.y, s.b.y), Math.max(s.a.y, s.b.y)] : [Math.min(s.a.x, s.b.x), Math.max(s.a.x, s.b.x)];
        const [u1, u2] = sameDir === 'v' ? [Math.min(u.a.y, u.b.y), Math.max(u.a.y, u.b.y)] : [Math.min(u.a.x, u.b.x), Math.max(u.a.x, u.b.x)];
        const overlap = Math.min(s2, u2) - Math.max(s1, u1);
        if (pos < 3 && overlap > 1) {
          const sameSource = A.e.from === B.e.from && A.e.port === B.e.port && (si === 0 || si <= 1 && ui <= 1);
          const sameTarget = A.e.to === B.e.to && (si >= A.segs.length - 2 && ui >= B.segs.length - 2);
          expect(sameSource || sameTarget, `${A.e.id} and ${B.e.id} share a stretch`).toBe(true);
        }
      }));
    }
  });

  it('is deterministic', () => {
    const d = tidy(bigFlow());
    expect([...route(d)]).toEqual([...route(d)]);
  });

  it('rounds the corners', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 40, y: 50 }, { x: 40, y: 100 }])).toContain('Q');
  });
});
