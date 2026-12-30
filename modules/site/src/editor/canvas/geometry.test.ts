// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  ancestorChain, clickTarget, freeAbove, placeTag, placeToolbar, collectRects, deepestAt, gapNear, insertionAt, isVisible, levelsAt, movedPast, nearestSlot, pathTo, placeBar, scaleRect, sideBySide, slotsOf,
  type Rect,
} from './geometry';
import { scrollStep } from './useCanvasDrag';
import { box, docOf, leaf } from '../testing';

const r = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });

/** hero, section(columns(a, b), t), tail; the columns' children sit side by side. */
const doc = () => docOf(leaf('h', 'hero'), box('s', 'section', [box('c', 'columns', [leaf('a'), leaf('b')]), leaf('t')]), leaf('z'));
const rects = () =>
  new Map<string, Rect>([
    ['h', r(0, 0, 800, 100)],
    ['s', r(0, 100, 800, 400)],
    ['c', r(0, 100, 800, 200)],
    ['a', r(0, 100, 400, 200)],
    ['b', r(400, 100, 400, 200)],
    ['t', r(0, 300, 800, 200)],
    ['z', r(0, 500, 800, 100)],
  ]);
const containers = new Set(['section', 'columns']);

describe('rectangles from the frame document', () => {
  it('reads every block element and applies the scale', () => {
    const d = document.implementation.createHTMLDocument('p');
    d.body.innerHTML = '<div data-block-id="x"><p data-block-id="y"></p></div>';
    const x = d.querySelector('[data-block-id="x"]') as HTMLElement;
    x.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 50 }) as DOMRect;
    const map = collectRects(d, 0.5);
    expect(map.get('x')).toEqual(r(5, 10, 50, 25));
    expect(map.get('y')).toEqual(r(0, 0, 0, 0));
    expect(scaleRect(r(1, 2, 3, 4), 2)).toEqual(r(2, 4, 6, 8));
  });

  it('gives the ancestor chain of an element, outermost first', () => {
    const d = document.implementation.createHTMLDocument('p');
    d.body.innerHTML = '<section data-block-id="o"><div data-block-id="m"><b id="w">x</b></div></section><i id="out"></i>';
    expect(ancestorChain(d.getElementById('w'))).toEqual(['o', 'm']);
    expect(ancestorChain(d.querySelector('[data-block-id="o"]'))).toEqual(['o']);
    expect(ancestorChain(d.getElementById('out'))).toEqual([]);
    expect(ancestorChain(null)).toEqual([]);
  });

  it('finds the path to a block in the document', () => {
    expect(pathTo(doc(), 'a').map(b => b.id)).toEqual(['s', 'c', 'a']);
    expect(pathTo(doc(), 'nope')).toEqual([]);
  });
});

describe('the block under a point', () => {
  it('is the deepest one', () => {
    expect(deepestAt(doc(), rects(), 100, 150)).toBe('a');
    expect(deepestAt(doc(), rects(), 500, 150)).toBe('b');
    expect(deepestAt(doc(), rects(), 100, 400)).toBe('t');
    expect(deepestAt(doc(), rects(), 100, 50)).toBe('h');
    expect(deepestAt(doc(), rects(), 100, 700)).toBeNull();
  });
});

describe('slots', () => {
  it('lists the places among the page blocks, with a line between neighbours', () => {
    const slots = slotsOf(doc(), rects(), null);
    expect(slots.map(s => [s.index, s.axis, s.overId, s.zone])).toEqual([[0, 'y', 'h', 'before'], [1, 'y', 's', 'before'], [2, 'y', 'z', 'before'], [3, 'y', 'z', 'after']]);
    expect(slots.map(s => s.line.top + s.line.height / 2)).toEqual([0, 100, 500, 600]);
    expect(slots[1].line.width).toBe(800);
  });

  it('works along x for blocks side by side', () => {
    expect(sideBySide(r(0, 0, 400, 100), r(400, 0, 400, 100))).toBe(true);
    expect(sideBySide(r(0, 0, 400, 100), r(0, 100, 400, 100))).toBe(false);
    const slots = slotsOf(doc(), rects(), 'c');
    expect(slots.map(s => s.axis)).toEqual(['x', 'x', 'x']);
    expect(slots.map(s => s.line.left + s.line.width / 2)).toEqual([0, 400, 800]);
    expect(slots[0].line.height).toBe(200);
  });

  it('offers the whole container for an empty one, and the page area for an empty page', () => {
    const empty = docOf(box('s', 'section'));
    const slots = slotsOf(empty, new Map([['s', r(0, 0, 800, 120)]]), 's');
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ empty: true, index: 0, parentId: 's', overId: 's', zone: 'inside' });
    expect(slotsOf(docOf(), new Map(), null, r(0, 0, 800, 600))[0]).toMatchObject({ empty: true, parentId: null });
    expect(slotsOf(docOf(), new Map(), null)).toEqual([]);
  });

  it('skips blocks that are not on the page but keeps the model indexes', () => {
    const partial = rects();
    partial.delete('s');
    const slots = slotsOf(doc(), partial, null);
    expect(slots.map(s => s.index)).toEqual([0, 2, 3]);
  });

  it('picks the nearest slot by the distance along the axis', () => {
    const slots = slotsOf(doc(), rects(), null);
    expect(nearestSlot(slots, 10, 40)?.slot.index).toBe(0);
    expect(nearestSlot(slots, 10, 70)?.slot.index).toBe(1);
    expect(nearestSlot(slots, 10, 590)?.slot.index).toBe(3);
    expect(nearestSlot([], 0, 0)).toBeNull();
    const inEmpty = slotsOf(docOf(box('s', 'section')), new Map([['s', r(0, 0, 100, 100)]]), 's');
    expect(nearestSlot(inEmpty, 50, 50)?.distance).toBe(0);
  });
});

describe('the insertion point of a drop', () => {
  it('lists the lists the point can mean, innermost first', () => {
    expect(levelsAt(doc(), rects(), containers, 100, 150)).toEqual(['c', 's', null]);
    // over a container's own area (not a child): into it
    const noChildren = rects();
    noChildren.delete('a');
    noChildren.delete('b');
    expect(levelsAt(doc(), noChildren, containers, 100, 150)).toEqual(['c', 's', null]);
    expect(levelsAt(doc(), rects(), containers, 100, 400)).toEqual(['s', null]);
    expect(levelsAt(doc(), rects(), containers, 100, 50)).toEqual([null]);
  });

  it('is before or after the neighbour nearest to the pointer', () => {
    const top = insertionAt(doc(), rects(), containers, 100, 20, () => true);
    expect(top).toMatchObject({ valid: true, slot: { parentId: null, index: 0, zone: 'before', overId: 'h' } });
    const bottom = insertionAt(doc(), rects(), containers, 100, 90, () => true);
    expect(bottom?.slot).toMatchObject({ parentId: null, index: 1, overId: 's' });
    const end = insertionAt(doc(), rects(), containers, 100, 580, () => true);
    expect(end?.slot).toMatchObject({ parentId: null, index: 3, zone: 'after', overId: 'z' });
    const inColumn = insertionAt(doc(), rects(), containers, 390, 150, () => true);
    expect(inColumn?.slot).toMatchObject({ parentId: 'c', index: 1 });
  });

  it('falls back to the enclosing list when the inner one does not accept the block', () => {
    const accept = (p: string | null) => p !== 'c';
    expect(insertionAt(doc(), rects(), containers, 100, 150, accept)).toMatchObject({ valid: true, slot: { parentId: 's', index: 0 } });
    expect(insertionAt(doc(), rects(), containers, 100, 150, p => p === null)).toMatchObject({ valid: true, slot: { parentId: null, index: 1 } });
  });

  it('is invalid at the innermost list when nothing accepts the block, and null without any place', () => {
    const none = insertionAt(doc(), rects(), containers, 100, 150, () => false);
    expect(none).toMatchObject({ valid: false, slot: { parentId: 'c' } });
    expect(insertionAt(docOf(), new Map(), containers, 0, 0, () => true)).toBeNull();
    expect(insertionAt(docOf(), new Map(), containers, 10, 10, () => true, r(0, 0, 800, 600))?.slot).toMatchObject({ parentId: null, empty: true });
  });

  it('goes into an empty container under the pointer', () => {
    const d = docOf(box('s', 'section'));
    expect(insertionAt(d, new Map([['s', r(0, 0, 800, 100)]]), containers, 100, 50, () => true)?.slot).toMatchObject({ parentId: 's', empty: true });
  });

  it('finds the gap near a point (the "+" handle), innermost list first', () => {
    expect(gapNear(doc(), rects(), containers, 100, 103, 14)).toMatchObject({ parentId: 's', index: 0 });
    expect(gapNear(doc(), rects(), containers, 100, 200, 14)).toBeNull();
    expect(gapNear(doc(), rects(), containers, 100, 596, 14)).toMatchObject({ parentId: null, index: 3 });
  });
});

describe('the block toolbar placement', () => {
  const stage = { width: 800, height: 600 };
  const H = 34;
  const W = 218;
  const tree = () => docOf(box('a', 'section', [leaf('a1')]), box('b', 'section'), box('c', 'section'));
  const map = (entries: Record<string, Rect>) => new Map(Object.entries(entries));

  it('measures the free space to the nearest unrelated block above, to the stage top when there is none', () => {
    const all = map({ a: r(0, 0, 800, 200), a1: r(0, 50, 800, 100), b: r(0, 300, 800, 100), c: r(0, 450, 800, 100) });
    expect(freeAbove(tree(), all, 'b', stage)).toBe(100);
    expect(freeAbove(tree(), all, 'a', stage)).toBe(0);
    // a descendant of the selected block does not count; neither does an ancestor
    expect(freeAbove(tree(), all, 'a1', stage)).toBe(50);
    expect(freeAbove(tree(), map({ a: r(0, 120, 800, 100), b: r(0, 300, 800, 100) }), 'a', stage)).toBe(120);
    // a block that does not overlap horizontally, or is out of view, does not count
    expect(freeAbove(tree(), map({ b: r(0, 300, 100, 100), c: r(300, 280, 100, 10) }), 'b', stage)).toBe(300);
    expect(freeAbove(tree(), map({ b: r(0, 300, 100, 100), a: r(0, -400, 100, 100) }), 'b', stage)).toBe(300);
  });

  it('goes above the block, right aligned, when the free space holds the bar and a 4 px gap', () => {
    expect(placeToolbar(r(100, 200, 300, 100), stage, H, W, H + 4)).toEqual({ right: 400, top: 200 - H - 4, placement: 'above' });
  });

  it('goes inside the top edge with a 4 px inset when the space above is too small', () => {
    expect(placeToolbar(r(100, 200, 300, 100), stage, H, W, H + 3)).toEqual({ right: 404, top: 204, placement: 'inside' });
    // a block scrolled partly out at the top: the bar stays in view
    expect(placeToolbar(r(0, -300, 1000, 500), stage, H, W, 0)).toEqual({ right: 4, top: 4, placement: 'inside' });
  });

  it('goes below a block shorter than 56 px', () => {
    expect(placeToolbar(r(100, 200, 300, 55), stage, H, W, 500)).toEqual({ right: 400, top: 259, placement: 'below' });
    // 56 px is tall enough to carry it
    expect(placeToolbar(r(100, 200, 300, 56), stage, H, W, 500).placement).toBe('above');
  });

  it('never leaves the stage: the last block of the stage keeps its bar inside, a bar wider than the room slides in', () => {
    const low = placeToolbar(r(100, 570, 300, 30), stage, H, W, 500);
    expect(low.placement).toBe('inside');
    expect(low.top).toBeLessThanOrEqual(stage.height - H);
    expect(low.top).toBeGreaterThanOrEqual(0);
    expect(placeToolbar(r(0, 300, 100, 100), stage, H, W, 500)).toEqual({ right: 800 - W, top: 262, placement: 'above' });
    const wide = placeToolbar(r(-200, 300, 1300, 100), stage, H, W, 0);
    expect(wide.right).toBe(4);
    expect(wide.top).toBe(304);
  });
});

describe('placing the toolbar and the chip', () => {
  const stage = { width: 800, height: 600 };
  it('goes above the block at its right edge', () => {
    expect(placeBar(r(100, 200, 300, 100), stage, 30, 'right')).toEqual({ right: 400, top: 170, placement: 'above' });
  });
  it('flips inside the block near the top edge', () => {
    expect(placeBar(r(0, 10, 300, 100), stage, 30, 'right')).toEqual({ right: 500, top: 14, placement: 'inside' });
  });
  it('stays in view for a block scrolled partly out at the top, and clamps to the stage width', () => {
    expect(placeBar(r(0, -300, 1000, 500), stage, 30, 'right')).toEqual({ right: 0, top: 4, placement: 'inside' });
  });
  it('anchors a chip at the left', () => {
    expect(placeBar(r(50, 100, 100, 50), stage, 20, 'left')).toEqual({ left: 50, top: 80, placement: 'above' });
  });
  it('keeps a bar of known width inside the stage on both sides', () => {
    // a block whose right edge is 100 px from the left: a 230 px bar would leave the stage on the left
    expect(placeBar(r(0, 200, 100, 100), stage, 34, 'right', { barWidth: 230 })).toEqual({ right: 570, top: 166, placement: 'above' });
    // a left-anchored tag at the far right of the stage
    expect(placeBar(r(780, 200, 100, 100), stage, 20, 'left', { barWidth: 60 })).toEqual({ left: 740, top: 180, placement: 'above' });
  });
  it('knows whether a block is in view', () => {
    expect(isVisible(r(0, 10, 10, 10), stage)).toBe(true);
    expect(isVisible(r(0, -50, 10, 10), stage)).toBe(false);
    expect(isVisible(r(0, 700, 10, 10), stage)).toBe(false);
  });
});

describe('what a click selects', () => {
  const chain = ['s', 'c', 'a'];
  it('is the innermost block first', () => {
    expect(clickTarget(chain, null, null, 0, 10, 10).id).toBe('a');
    expect(clickTarget(chain, 'h', null, 0, 10, 10).id).toBe('a');
  });
  it('is the parent when the clicked block is already selected', () => {
    expect(clickTarget(chain, 'a', null, 5000, 10, 10).id).toBe('c');
    // a top-level block has no parent block: it stays selected
    expect(clickTarget(['s'], 's', null, 5000, 10, 10).id).toBe('s');
  });
  it('keeps walking up with clicks at the same spot within 600 ms', () => {
    const first = clickTarget(chain, null, null, 0, 10, 10);
    const second = clickTarget(chain, first.id, first.walk, 200, 11, 10);
    expect(second.id).toBe('c');
    const third = clickTarget(chain, second.id, second.walk, 400, 10, 10);
    expect(third.id).toBe('s');
    const fourth = clickTarget(chain, third.id, third.walk, 600, 10, 10);
    expect(fourth.id).toBe('s');
  });
  it('selects the innermost block again for a click elsewhere or later, and nothing outside any block', () => {
    const first = clickTarget(chain, null, null, 0, 10, 10);
    const second = clickTarget(chain, 'c', { ...first.walk!, origin: 'a' }, 2000, 10, 10);
    expect(second.id).toBe('a');
    expect(clickTarget(chain, 'c', first.walk, 100, 200, 10).id).toBe('a');
    expect(clickTarget([], 'c', null, 0, 0, 0)).toEqual({ id: null, walk: null });
  });
});

describe('drag thresholds', () => {
  it('starts after 4 px of movement', () => {
    expect(movedPast(2, 2)).toBe(false);
    expect(movedPast(3, 3)).toBe(true);
    expect(movedPast(0, 3.9)).toBe(false);
  });
  it('scrolls near the top and bottom edges, faster at the very edge', () => {
    expect(scrollStep(300, 600)).toBe(0);
    expect(scrollStep(0, 600)).toBe(-18);
    expect(scrollStep(30, 600)).toBeLessThan(0);
    expect(scrollStep(30, 600)).toBeGreaterThan(-18);
    expect(scrollStep(600, 600)).toBe(18);
    expect(scrollStep(5, 0)).toBe(0);
  });
});

describe('placeTag', () => {
  const stage = { width: 800, height: 600 };
  const rect = { left: 0, top: 100, width: 400, height: 200 };
  it('goes above the block when the free room holds it', () => {
    expect(placeTag(rect, stage, 20, 80, 50, null).placement).toBe('above');
  });
  it('goes inside the top edge when there is no room above (it never covers the block above)', () => {
    const p = placeTag(rect, stage, 20, 80, 0, null);
    expect(p.placement).toBe('inside');
    expect(p.top).toBe(102);
  });
  it('keeps clear of the toolbar that sits in the same top band', () => {
    // a narrow block: the toolbar (right 0, 150 wide) reaches the tag
    const narrow = { left: 0, top: 100, width: 200, height: 200 };
    const bar = { placement: 'inside' as const, top: 104, height: 30, right: 600, width: 150 };
    const p = placeTag(narrow, stage, 20, 80, 0, bar);
    expect(p.top).toBe(136);
  });
  it('stays at the top when the toolbar is far away or not inside', () => {
    expect(placeTag(rect, stage, 20, 80, 0, { placement: 'inside', top: 104, height: 30, right: 0, width: 150 }).top).toBe(102);
    expect(placeTag(rect, stage, 20, 80, 0, { placement: 'above', top: 66, height: 30, right: 0, width: 150 }).top).toBe(102);
  });
});
