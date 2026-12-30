import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import { flatten, moveBlock } from '../model';
import { applyDrop } from '../outlineModel';
import { box, docOf, leaf } from '../testing';
import { arrowSelection, isNoop, pickerGroups, planForSlot } from './canvasModel';
import type { Slot } from './geometry';

const doc = () => docOf(leaf('h', 'hero'), box('s', 'section', [box('c', 'columns', [leaf('a'), leaf('b')]), leaf('t')]), leaf('z'));
const slot = (parentId: string | null, index: number, extra: Partial<Slot> = {}): Slot => ({
  parentId, index, line: { left: 0, top: 0, width: 1, height: 1 }, axis: 'y', empty: false, overId: 'x', zone: 'before', ...extra,
});
const words = { title: (_type: string, fallback: string) => fallback, description: (type: string) => `about ${type}` };

describe('arrow keys on the canvas', () => {
  const rows = flatten(doc());
  it('go down and up in document order', () => {
    expect(arrowSelection(rows, 'h', 'ArrowDown')).toBe('s');
    expect(arrowSelection(rows, 's', 'ArrowDown')).toBe('c');
    expect(arrowSelection(rows, 'b', 'ArrowDown')).toBe('t');
    expect(arrowSelection(rows, 'z', 'ArrowDown')).toBeUndefined();
    expect(arrowSelection(rows, 'c', 'ArrowUp')).toBe('s');
    expect(arrowSelection(rows, 'h', 'ArrowUp')).toBeUndefined();
  });
  it('go to the parent on Left and the first child on Right', () => {
    expect(arrowSelection(rows, 'a', 'ArrowLeft')).toBe('c');
    expect(arrowSelection(rows, 'h', 'ArrowLeft')).toBeUndefined();
    expect(arrowSelection(rows, 's', 'ArrowRight')).toBe('c');
    expect(arrowSelection(rows, 'h', 'ArrowRight')).toBeUndefined();
  });
  it('start at the first block when nothing is selected', () => {
    expect(arrowSelection(rows, null, 'ArrowDown')).toBe('h');
    expect(arrowSelection(rows, null, 'ArrowUp')).toBeUndefined();
    expect(arrowSelection([], null, 'ArrowDown')).toBeUndefined();
    expect(arrowSelection(rows, 'h', 'x')).toBeUndefined();
  });
});

describe('the block picker list', () => {
  it('groups the catalogue by category and gives every block a description', () => {
    const groups = pickerGroups(docOf(), catalog, null, 'page', '', words);
    expect(groups.map(g => g.category)).toEqual(['layout', 'content', 'media', 'marketing', 'form']);
    const all = groups.flatMap(g => g.entries);
    expect(all.find(e => e.type === 'hero')).toMatchObject({ title: 'Hero', description: 'about hero', problem: null });
  });

  it('leaves out the blocks of item pages on an ordinary page, and offers them on an item page', () => {
    const types = (kind: 'page' | 'item') => pickerGroups(docOf(), catalog, null, kind, '', words).flatMap(g => g.entries.map(e => e.type));
    expect(types('page')).not.toContain('data-text');
    expect(types('page')).not.toContain('data-image');
    expect(types('item')).toContain('data-text');
    expect(types('item')).toContain('data-image');
  });

  it('filters by title, type and description, case-insensitively', () => {
    const find = (q: string) => pickerGroups(docOf(), catalog, null, 'page', q, words).flatMap(g => g.entries.map(e => e.type));
    expect(find('HERO')).toEqual(['hero']);
    expect(find('rich')).toEqual(['richText']);
    expect(find('about faq')).toEqual(['faq']);
    expect(find('zzz')).toEqual([]);
    expect(find('  ')).toContain('hero');
  });

  it('marks a block that cannot go there, with the reason', () => {
    const entries = (parent: string | null) => pickerGroups(doc(), catalog, parent, 'page', '', words).flatMap(g => g.entries);
    // a section does not go into a section or a columns block
    expect(entries('s').find(e => e.type === 'section')?.problem).toBe('not_allowed');
    expect(entries('c').find(e => e.type === 'section')?.problem).toBe('not_allowed');
    expect(entries(null).find(e => e.type === 'section')?.problem).toBeNull();
    // a leaf does not take children
    expect(entries('h').every(e => e.problem === 'not_allowed')).toBe(true);
    const full = docOf(...Array.from({ length: 300 }, (_, i) => leaf(`b${i}`)));
    expect(pickerGroups(full, catalog, null, 'page', '', words).flatMap(g => g.entries).every(e => e.problem === 'limit')).toBe(true);
  });
});

describe('a canvas drop plan', () => {
  it('counts the index after the block left its list when it moves down in the same list', () => {
    const plan = planForSlot(doc(), catalog, 'h', slot(null, 2))!;
    expect(plan).toMatchObject({ valid: true, target: { parentId: null, index: 1 } });
    expect(applyDrop(doc(), catalog, 'h', plan).blocks.map(b => b.id)).toEqual(['s', 'h', 'z']);
  });

  it('keeps the index when it moves up or to another list', () => {
    expect(planForSlot(doc(), catalog, 'z', slot(null, 0))!.target).toEqual({ parentId: null, index: 0 });
    const plan = planForSlot(doc(), catalog, 'z', slot('s', 1))!;
    expect(plan.target).toEqual({ parentId: 's', index: 1 });
    expect(applyDrop(doc(), catalog, 'z', plan).blocks.map(b => b.id)).toEqual(['h', 's']);
  });

  it('puts it at the end of an empty container', () => {
    const plan = planForSlot(docOf(leaf('x'), box('s', 'section')), catalog, 'x', slot('s', 0, { empty: true, zone: 'inside', overId: 's' }))!;
    expect(plan.target).toEqual({ parentId: 's', index: undefined });
    expect(plan.valid).toBe(true);
  });

  it('is invalid, with the reason, into itself, too deep or where the container refuses', () => {
    expect(planForSlot(doc(), catalog, 's', slot('c', 0))).toMatchObject({ valid: false, reason: 'self' });
    expect(planForSlot(doc(), catalog, 's', slot('s', 0))).toMatchObject({ valid: false, reason: 'self' });
    expect(planForSlot(doc(), catalog, 's', slot('t', 0))).toMatchObject({ valid: false });
    const changed = applyDrop(doc(), catalog, 's', planForSlot(doc(), catalog, 's', slot('c', 0))!);
    expect(JSON.stringify(changed)).toBe(JSON.stringify(doc()));
    expect(planForSlot(doc(), catalog, 'nope', slot(null, 0))).toBeNull();
  });

  it('knows when the plan changes nothing', () => {
    const plan = planForSlot(doc(), catalog, 's', slot(null, 1))!;
    expect(isNoop(doc(), 's', plan)).toBe(true);
    expect(moveBlock(doc(), catalog, 's', plan.target)).toEqual(doc());
    expect(isNoop(doc(), 's', planForSlot(doc(), catalog, 's', slot(null, 3))!)).toBe(false);
  });
});
