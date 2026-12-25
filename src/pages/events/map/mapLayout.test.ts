import { describe, expect, it } from 'vitest';
import { curve, HEAD, layoutMap, NODE_HEIGHT, place, ROW_GAP } from './mapLayout';
import { buildMap, EVERY_ID } from './mapModel';
import { CATALOG, SUBSCRIBERS } from './fixtures';

const model = buildMap(CATALOG, SUBSCRIBERS, { q: '', source: '', kind: '', live: false });
const overlap = (a: { y: number; height: number }, b: { y: number; height: number }) => a.y < b.y + b.height && b.y < a.y + a.height;

describe('place', () => {
  it('keeps what fits and pushes down what would overlap', () => {
    const step = NODE_HEIGHT + ROW_GAP;
    expect(place([HEAD, HEAD + 200])).toEqual([HEAD, HEAD + 200]);
    expect(place([HEAD, HEAD, HEAD + 10])).toEqual([HEAD, HEAD + step, HEAD + 2 * step]);
  });
  it('never puts a box above the title row', () => {
    expect(place([0, 5])[0]).toBe(HEAD);
  });
});

describe('curve', () => {
  it('leaves the right edge of the first box and enters the left edge of the second, level with their middles', () => {
    expect(curve({ x: 0, y: 0, width: 100, height: 40 }, { x: 300, y: 100, width: 100, height: 40 })).toBe('M100 20C200 20 200 120 300 120');
  });
});

describe('layoutMap', () => {
  const layout = layoutMap(model, 960);

  it('puts the three columns left to right with room for the lines between them', () => {
    const [a, b, c] = layout.columns;
    expect(a.x).toBe(0);
    expect(b.x).toBeGreaterThan(a.x + a.width + 30);
    expect(c.x).toBeGreaterThan(b.x + b.width + 30);
    expect(c.x + c.width).toBe(layout.width);
    expect(layout.width).toBeLessThanOrEqual(960);
  });

  it('gives every node a box and no two boxes of a column overlap', () => {
    const expected = [...model.publishers, ...model.types, ...model.subscribers].map(n => n.id).concat(EVERY_ID);
    for (const id of expected) expect(layout.rects.has(id)).toBe(true);
    for (let col = 0; col < 3; col++) {
      const rects = [...layout.rects.values()].filter(r => r.x === layout.columns[col].x).sort((a, b) => a.y - b.y);
      for (let i = 1; i < rects.length; i++) expect(overlap(rects[i - 1], rects[i])).toBe(false);
    }
  });

  it('lists types top to bottom in order, the "every event" mark after the last', () => {
    const ys = model.types.map(x => layout.rects.get(x.id)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(layout.rects.get(EVERY_ID)!.y).toBeGreaterThan(ys[ys.length - 1]);
  });

  it('puts a publisher level with its types, and a subscriber near the types it joins', () => {
    const jobs = layout.rects.get('p:jobs')!;
    const a = layout.rects.get('t:job:completed')!;
    const b = layout.rects.get('t:job:started')!;
    expect(jobs.y + NODE_HEIGHT / 2).toBeCloseTo((a.y + b.y) / 2 + NODE_HEIGHT / 2, 0);
  });

  it('has one path per edge, and the box is tall enough for every node', () => {
    expect(layout.paths.size).toBe(model.edges.length);
    for (const r of layout.rects.values()) expect(r.y + r.height).toBeLessThanOrEqual(layout.height);
  });

  it('stays inside a narrow width', () => {
    const narrow = layoutMap(model, 640);
    expect(narrow.width).toBeLessThanOrEqual(640);
    for (const r of narrow.rects.values()) expect(r.x + r.width).toBeLessThanOrEqual(640);
  });

  it('is empty-safe', () => {
    const empty = layoutMap(buildMap([], [], { q: '', source: '', kind: '', live: false }), 800);
    expect(empty.rects.size).toBe(0);
    expect(empty.height).toBeGreaterThanOrEqual(HEAD);
  });
});
