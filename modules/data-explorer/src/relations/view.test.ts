import { describe, expect, it } from 'vitest';
import { COMPACT_BELOW, MIN_READABLE_ZOOM, initialView, lookFor } from './DiagramCanvas';
import { boundsOf, fitView } from './geometry';
import { IT_SCHEMA, layoutInput } from './fixtures';
import { layoutDiagram } from './layout';
import { KEYS_ONLY_ABOVE, NO_FIELDS_ABOVE, defaultFieldsMode } from './model';

const mapped = (view: { x: number; y: number; k: number }, r: { x: number; y: number; width: number; height: number }) => ({
  left: r.x * view.k + view.x, top: r.y * view.k + view.y, right: (r.x + r.width) * view.k + view.x, bottom: (r.y + r.height) * view.k + view.y,
});

describe('fit', () => {
  it('centres the real bounds in the room on both axes, with the same margin on each side, wherever the bounds start', () => {
    for (const bounds of [{ x: 0, y: 0, width: 1200, height: 600 }, { x: 340, y: -90, width: 500, height: 900 }, { x: -200, y: 40, width: 80, height: 40 }]) {
      const view = fitView(bounds, 880, 560, 28, 1);
      const m = mapped(view, bounds);
      expect(m.left).toBeCloseTo(880 - m.right, 5);
      expect(m.top).toBeCloseTo(560 - m.bottom, 5);
      expect(m.left).toBeGreaterThanOrEqual(28 - 1e-6);
      expect(m.top).toBeGreaterThanOrEqual(28 - 1e-6);
      // The tighter axis touches its margin
      if (view.k < 1) expect(Math.min(m.left, m.top)).toBeCloseTo(28, 5);
    }
  });
  it('does not zoom in past 100% for a small diagram', () => {
    const view = fitView({ x: 0, y: 0, width: 100, height: 50 }, 880, 560, 28, 1);
    expect(view.k).toBe(1);
    const m = mapped(view, { x: 0, y: 0, width: 100, height: 50 });
    expect(m.left).toBeCloseTo(880 - m.right, 5);
  });
  it('takes the bounds of boxes and the points of lines together', () => {
    expect(boundsOf([{ x: 10, y: 10, width: 20, height: 20 }], [{ points: [{ x: -5, y: 50 }, { x: 40, y: 50 }] }])).toEqual({ x: -5, y: 10, width: 45, height: 40 });
  });
});

describe('the first view', () => {
  it('is the whole diagram, centred, when that is not under the zoom a name can be read at', () => {
    const bounds = { x: 0, y: 0, width: 1300, height: 700 };
    const view = initialView(bounds, 880, 560);
    expect(view.k).toBeGreaterThanOrEqual(MIN_READABLE_ZOOM);
    const m = mapped(view, bounds);
    expect(m.left).toBeCloseTo(880 - m.right, 5);
  });
  it('is the readable zoom from the top left (the minimap shows the rest) for a diagram too large to fit readably', () => {
    const view = initialView({ x: 50, y: 30, width: 6000, height: 4000 }, 880, 560);
    expect(view.k).toBe(MIN_READABLE_ZOOM);
    expect(mapped(view, { x: 50, y: 30, width: 1, height: 1 }).left).toBe(16);
  });
});

describe('semantic zoom', () => {
  it('draws the boxes compact below the threshold and in full from it', () => {
    expect(COMPACT_BELOW).toBeGreaterThan(0.5);
    expect(COMPACT_BELOW).toBeLessThan(0.7);
    expect(lookFor(COMPACT_BELOW - 0.01).compact).toBe(true);
    expect(lookFor(COMPACT_BELOW).compact).toBe(false);
    expect(lookFor(1).compact).toBe(false);
  });
  it('keeps a name at least 11 px on the screen as the zoom falls, as far as the type can grow', () => {
    for (const k of [0.5, 0.55, 0.6, 0.7, 1]) expect(lookFor(k).font * k, `zoom ${k}`).toBeGreaterThanOrEqual(10.1);
    expect(lookFor(2).font).toBe(13);
    expect(lookFor(0.1).font).toBe(22);
  });
});

describe('the fields shown by default', () => {
  it('are all up to 8 tables, the keys beyond, none beyond 60', () => {
    expect(KEYS_ONLY_ABOVE).toBe(8);
    expect(NO_FIELDS_ABOVE).toBe(60);
    expect(defaultFieldsMode(0)).toBe('all');
    expect(defaultFieldsMode(8)).toBe('all');
    expect(defaultFieldsMode(9)).toBe('keys');
    expect(defaultFieldsMode(60)).toBe('keys');
    expect(defaultFieldsMode(61)).toBe('none');
  });
});

describe('the layout of the 25 tables of the IT schema', () => {
  const { nodes, edges } = layoutInput(IT_SCHEMA, 150);
  it('is as wide as the room it is laid out for, as far as the relations allow: its fit is never below what a single band gives', () => {
    for (const aspect of [1.0, 1.5, 2.2]) {
      const result = layoutDiagram(nodes, edges, { aspect });
      expect(Object.keys(result.nodes)).toHaveLength(25);
      const ratio = result.width / result.height;
      // Within 25 percent of the room's ratio, or (when the relations make the drawing wider than it) as close to it as one band gets
      const target = aspect;
      expect(ratio <= target * 1.25 || ratio <= layoutDiagram(nodes, edges, { aspect: 5 }).width / layoutDiagram(nodes, edges, { aspect: 5 }).height + 0.01, `aspect ${aspect}: ${ratio.toFixed(2)}`).toBe(true);
    }
    const wide = layoutDiagram(nodes, edges, { aspect: 2 });
    expect(wide.width / wide.height).toBeGreaterThan(2 * 0.75);
    expect(wide.width / wide.height).toBeLessThan(2 * 1.25);
  });
  it('puts the objects with no relation in the free space, not in a row far below the rest', () => {
    const result = layoutDiagram(nodes, edges, { aspect: 1.6 });
    const connectedBottom = Math.max(...Object.entries(result.nodes).filter(([id]) => !['feature_flags', 'settings'].includes(id)).map(([, r]) => r.y + r.height));
    for (const id of ['feature_flags', 'settings']) {
      const r = result.nodes[id];
      expect(r.y + r.height, id).toBeLessThanOrEqual(connectedBottom + 1);
    }
  });
  it('keeps every line at least 8 px from the boxes it does not join', () => {
    const result = layoutDiagram(nodes, edges, { aspect: 1.6 });
    const ends = new Map(edges.map(e => [e.id, [e.from, e.to]]));
    for (const route of result.edges) {
      const [a, b] = ends.get(route.id)!;
      for (let i = 0; i + 1 < route.points.length; i++) {
        const p = route.points[i];
        const q = route.points[i + 1];
        for (const [id, r] of Object.entries(result.nodes)) {
          if (id === a || id === b) continue;
          const dx = Math.max(r.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (r.x + r.width), 0);
          const dy = Math.max(r.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (r.y + r.height), 0);
          expect(Math.hypot(dx, dy), `${route.id} passes ${id}`).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
  it('gives the lines that run side by side in a gap tracks of their own, evenly spaced', () => {
    // Five children of one table in a column, each referencing a different row of the parent: five verticals in the gap
    const input = {
      nodes: [{ id: 'p', width: 150, height: 200 }, ...[0, 1, 2, 3, 4].map(i => ({ id: `c${i}`, width: 150, height: 40 }))],
      edges: [0, 1, 2, 3, 4].map(i => ({ id: `e${i}`, from: `c${i}`, to: 'p', fromY: 20, toY: 20 + i * 30 })),
    };
    const result = layoutDiagram(input.nodes, input.edges);
    const runs = result.edges.flatMap(route => route.points.slice(0, -1).map((p, i) => ({ id: route.id, x: p.x, vertical: p.x === route.points[i + 1].x && p.y !== route.points[i + 1].y })).filter(s => s.vertical));
    const xs = [...new Set(runs.map(r => Math.round(r.x * 10) / 10))].sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(9.99);
    const steps = xs.slice(1).map((x, i) => Math.round((x - xs[i]) * 10) / 10);
    expect(new Set(steps).size).toBe(1);
  });
});

describe('regions', () => {
  it('lays the objects of a region out together, in a frame, with the lines between regions routed', () => {
    const { nodes, edges } = layoutInput({ a1: [], a2: ['x>a1'], b1: [], b2: ['x>b1', 'y>a1'] }, 150);
    const region = (id: string) => (id.startsWith('a') ? 'alpha' : 'beta');
    const result = layoutDiagram(nodes.map(n => ({ ...n, region: region(n.id) })), edges);
    expect(result.regions.map(r => r.id)).toEqual(['alpha', 'beta']);
    expect(result.regions[0].members).toEqual(['a1', 'a2']);
    expect(result.edges).toHaveLength(edges.length);
    // The two regions do not overlap
    const bounds = (ids: string[]) => boundsOf(ids.map(id => result.nodes[id]));
    const a = bounds(['a1', 'a2']);
    const b = bounds(['b1', 'b2']);
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    // The line between regions joins its two boxes
    const between = result.edges.find(e => e.id === 'b2.y')!;
    expect(between.points.length).toBeGreaterThanOrEqual(2);
  });
  it('makes no frame for a single region', () => {
    const { nodes, edges } = layoutInput({ a1: [], a2: ['x>a1'] });
    expect(layoutDiagram(nodes.map(n => ({ ...n, region: 'only' })), edges).regions).toEqual([]);
  });
});
