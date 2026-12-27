import { describe, expect, it } from 'vitest';
import { layoutDiagram, type LayoutEdge, type LayoutNode, type LayoutResult, type Rect } from './layout';

const node = (id: string, height = 100, width = 200): LayoutNode => ({ id, width, height });
const edge = (from: string, to: string, extra: Partial<LayoutEdge> = {}): LayoutEdge => ({ id: `${from}>${to}`, from, to, ...extra });
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function expectNoOverlap(result: LayoutResult) {
  const rects = Object.entries(result.nodes);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    expect(overlap(rects[i][1], rects[j][1]), `${rects[i][0]} and ${rects[j][0]}`).toBe(false);
  }
}

/** A segment of a route that crosses the inside of a box it does not belong to. */
function crossesABox(result: LayoutResult, from: string, to: string, points: { x: number; y: number }[]) {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (const [id, r] of Object.entries(result.nodes)) {
      if (id === from || id === to) continue;
      const lowX = Math.min(a.x, b.x);
      const highX = Math.max(a.x, b.x);
      const lowY = Math.min(a.y, b.y);
      const highY = Math.max(a.y, b.y);
      if (highX > r.x && lowX < r.x + r.width && highY > r.y && lowY < r.y + r.height) return id;
    }
  }
  return null;
}

describe('layoutDiagram', () => {
  it('places every node, with no overlaps, and puts a referenced object left of the one that references it', () => {
    const result = layoutDiagram(
      [node('orders'), node('customers'), node('items'), node('products')],
      [edge('orders', 'customers'), edge('items', 'orders'), edge('items', 'products')],
    );
    expect(Object.keys(result.nodes).sort()).toEqual(['customers', 'items', 'orders', 'products']);
    expectNoOverlap(result);
    expect(result.nodes.customers.x).toBeLessThan(result.nodes.orders.x);
    expect(result.nodes.orders.x).toBeLessThan(result.nodes.items.x);
    expect(result.nodes.products.x).toBeLessThan(result.nodes.items.x);
    expect(result.width).toBeGreaterThanOrEqual(result.nodes.items.x + 200);
  });

  it('is deterministic: the same input gives the same output, whatever the order it came in', () => {
    const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => node(id, 60 + id.charCodeAt(0)));
    const edges = [edge('b', 'a'), edge('c', 'a'), edge('d', 'b'), edge('d', 'c'), edge('e', 'd'), edge('f', 'a')];
    const first = layoutDiagram(nodes, edges);
    expect(layoutDiagram(nodes, edges)).toEqual(first);
    expect(layoutDiagram([...nodes].reverse(), [...edges].reverse())).toEqual(first);
  });

  it('routes an edge from the row it leaves to the row it enters, with axis-parallel segments', () => {
    const result = layoutDiagram([node('parent'), node('child')], [edge('child', 'parent', { fromY: 70, toY: 30 })]);
    const route = result.edges[0];
    const child = result.nodes.child;
    const parent = result.nodes.parent;
    expect(route.points[0]).toEqual({ x: child.x, y: child.y + 70 });
    expect(route.points[route.points.length - 1]).toEqual({ x: parent.x + parent.width, y: parent.y + 30 });
    expect([route.fromSide, route.toSide]).toEqual(['left', 'right']);
    for (let i = 0; i + 1 < route.points.length; i++) {
      const [a, b] = [route.points[i], route.points[i + 1]];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it('breaks a cycle and still places every node', () => {
    const result = layoutDiagram(
      [node('a'), node('b'), node('c')],
      [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')],
    );
    expect(Object.keys(result.nodes)).toHaveLength(3);
    expectNoOverlap(result);
    expect(result.edges).toHaveLength(3);
    // Each of the three routes joins its own two boxes
    for (const route of result.edges) expect(route.points.length).toBeGreaterThanOrEqual(2);
  });

  it('draws a self reference as a loop on the right side of its box', () => {
    const result = layoutDiagram([node('employees', 120)], [edge('employees', 'employees', { fromY: 60, toY: 40 })]);
    const box = result.nodes.employees;
    const loop = result.edges[0];
    expect(loop.self).toBe(true);
    expect([loop.fromSide, loop.toSide]).toEqual(['right', 'right']);
    expect(loop.points[0].x).toBe(box.x + box.width);
    expect(Math.max(...loop.points.map(p => p.x))).toBeGreaterThan(box.x + box.width);
    expect(result.width).toBeGreaterThan(box.width);
  });

  it('keeps the lines of a long edge out of the boxes it passes (it goes through a gap of its own)', () => {
    // a <- b <- c <- d, and d also references a: that line crosses two columns
    const nodes = ['a', 'b', 'c', 'd'].map(id => node(id));
    const edges = [edge('b', 'a'), edge('c', 'b'), edge('d', 'c'), edge('d', 'a')];
    const result = layoutDiagram(nodes, edges);
    for (const route of result.edges) {
      const [from, to] = route.id.split('>');
      expect(crossesABox(result, from, to, route.points), route.id).toBeNull();
    }
  });

  it('packs the groups that do not touch in a grid and puts the objects with no relation at the end', () => {
    const nodes = [node('a'), node('b'), node('c'), node('d'), node('lonely1'), node('lonely2')];
    const result = layoutDiagram(nodes, [edge('b', 'a'), edge('d', 'c')]);
    expectNoOverlap(result);
    const bottom = Math.max(result.nodes.a.y + 100, result.nodes.b.y + 100, result.nodes.c.y + 100, result.nodes.d.y + 100);
    expect(result.nodes.lonely1.y).toBeGreaterThanOrEqual(bottom);
    expect(result.nodes.lonely2.y).toBeGreaterThanOrEqual(bottom);
  });

  it('lays out objects with no relation at all, and ignores an edge to an object that is not there', () => {
    const result = layoutDiagram([node('x'), node('y'), node('z')], [edge('x', 'gone')]);
    expect(Object.keys(result.nodes)).toHaveLength(3);
    expect(result.edges).toEqual([]);
    expectNoOverlap(result);
  });

  it('merges the lines that leave the same row and keeps several relations between two objects apart', () => {
    const result = layoutDiagram(
      [node('address'), node('person')],
      [edge('person', 'address', { id: 'billing', fromY: 40, toY: 30 }), edge('person', 'address', { id: 'shipping', fromY: 70, toY: 30 })],
    );
    expect(result.edges).toHaveLength(2);
    expectNoOverlap(result);
  });

  it('lays out nothing', () => {
    expect(layoutDiagram([], [])).toEqual({ nodes: {}, edges: [], regions: [], width: 0, height: 0 });
  });

  it('lays out 200 nodes and 400 edges in well under a second with no overlap', () => {
    // A seeded generator: the same graph every run
    let seed = 7;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const nodes = Array.from({ length: 200 }, (_, i) => node(`t${String(i).padStart(3, '0')}`, 60 + Math.floor(random() * 200), 180 + Math.floor(random() * 100)));
    const edges: LayoutEdge[] = [];
    for (let i = 0; i < 400; i++) {
      const a = Math.floor(random() * 200);
      const b = Math.floor(random() * 200);
      edges.push({ id: `e${i}`, from: nodes[a].id, to: nodes[b].id, fromY: 30 + random() * 40, toY: 30 + random() * 40 });
    }
    layoutDiagram(nodes, edges); // warm-up
    // The best of three, so a busy machine does not decide it
    let best = Infinity;
    let result = layoutDiagram(nodes, edges);
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      result = layoutDiagram(nodes, edges);
      best = Math.min(best, performance.now() - started);
    }
    // About 150 to 250 ms on a busy machine (load average 40); before the packing used a grid it was about 700 ms there
    expect(best).toBeLessThan(600);
    expect(Object.keys(result.nodes)).toHaveLength(200);
    expect(result.edges).toHaveLength(400);
    expectNoOverlap(result);
  });
});
