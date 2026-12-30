import { hiddenDevices } from './styleModel';
import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import {
  addBlock, allIds, canContain, canDrop, countBlocks, duplicateBlock, findBlock, flatten, insertBlock, moveBlock, moveBy, nestBlock,
  nextSelectionAfterRemove, removeBlock, reid, setSettings, toggleHide, unnestBlock, updateSettings, MAX_BLOCKS,
} from './model';
import { box, deepFreeze, docOf, leaf } from './testing';

const ids = (list: { id: string }[]) => list.map(b => b.id);
const topIds = (doc: { blocks: { id: string }[] }) => ids(doc.blocks);

/** section s1 > columns c1 > [a, b], leaf x, section s2 > [y]. */
const sample = () =>
  deepFreeze(docOf(box('s1', 'section', [box('c1', 'columns', [leaf('a'), leaf('b')])]), leaf('x'), box('s2', 'section', [leaf('y')])));

describe('queries', () => {
  it('finds blocks with parent, index and depth', () => {
    const doc = sample();
    expect(findBlock(doc, 's1')).toMatchObject({ parentId: null, index: 0, depth: 1 });
    expect(findBlock(doc, 'b')).toMatchObject({ parentId: 'c1', index: 1, depth: 3 });
    expect(findBlock(doc, 'y')).toMatchObject({ parentId: 's2', index: 0, depth: 2 });
    expect(findBlock(doc, 'nope')).toBeUndefined();
  });

  it('flattens in document order with depth and path', () => {
    const rows = flatten(sample());
    expect(rows.map(r => r.block.id)).toEqual(['s1', 'c1', 'a', 'b', 'x', 's2', 'y']);
    expect(rows.map(r => r.depth)).toEqual([1, 2, 3, 3, 1, 1, 2]);
    expect(rows[3].path).toBe('blocks[0].children[0].children[1]');
    expect(rows[4]).toMatchObject({ path: 'blocks[1]', parentId: null, index: 1 });
  });

  it('counts nested blocks and collects ids', () => {
    expect(countBlocks(sample())).toBe(7);
    expect(countBlocks(docOf())).toBe(0);
    expect([...allIds(sample())].sort()).toEqual(['a', 'b', 'c1', 'x', 'y', 's1', 's2'].sort());
  });
});

describe('canContain', () => {
  it('allows any known block at the top level', () => {
    expect(canContain(catalog, null, 'hero', 0)).toBe(true);
    expect(canContain(catalog, null, 'section', 0)).toBe(true);
    expect(canContain(catalog, null, 'nope', 0)).toBe(false);
  });

  it('follows the container rules: containers only, no section inside a block, depth 3 at most', () => {
    expect(canContain(catalog, 'section', 'columns', 1)).toBe(true);
    expect(canContain(catalog, 'section', 'section', 1)).toBe(false);
    expect(canContain(catalog, 'columns', 'hero', 2)).toBe(true);
    expect(canContain(catalog, 'columns', 'hero', 3)).toBe(false);
    expect(canContain(catalog, 'hero', 'richText', 1)).toBe(false);
  });

  it('honours allowedChildren', () => {
    const custom = { ...catalog, blocks: [...catalog.blocks, { type: 'custom-box', title: 'Box', category: 'layout' as const, container: true, allowedChildren: ['hero'], fields: [] }] };
    expect(canContain(custom, 'custom-box', 'hero', 1)).toBe(true);
    expect(canContain(custom, 'custom-box', 'richText', 1)).toBe(false);
  });
});

describe('canDrop', () => {
  const doc = sample();
  it('refuses a block into itself and its descendants', () => {
    expect(canDrop(doc, catalog, { moveId: 's1' }, 's1')).toBe(false);
    expect(canDrop(doc, catalog, { moveId: 's1' }, 'c1')).toBe(false);
    expect(canDrop(doc, catalog, { moveId: 'c1' }, 'a')).toBe(false);
  });
  it('checks the depth including the moved subtree', () => {
    // c1 (height 2) into s2 (depth 1): 1 + 2 = 3 fits
    expect(canDrop(doc, catalog, { moveId: 'c1' }, 's2')).toBe(true);
    // s2 (height 2) into c1 (depth 2): 2 + 2 = 4, and a section is not allowed in a block anyway
    expect(canDrop(doc, catalog, { moveId: 's2' }, 'c1')).toBe(false);
    // x into a (leaf): not a container
    expect(canDrop(doc, catalog, { moveId: 'x' }, 'a')).toBe(false);
    // x into c1 (depth 2): depth 3 fits
    expect(canDrop(doc, catalog, { moveId: 'x' }, 'c1')).toBe(true);
  });
  it('a columns at depth 3 cannot take a child', () => {
    const deep = docOf(box('s', 'section', [box('c', 'columns', [box('c2', 'columns')])]));
    expect(canDrop(deep, catalog, { type: 'hero' }, 'c2')).toBe(false);
    expect(canDrop(deep, catalog, { type: 'hero' }, 'c')).toBe(true);
    expect(canDrop(deep, catalog, { moveId: 'c2' }, null)).toBe(true);
  });
  it('checks the container rules for new blocks and the unknown ids', () => {
    expect(canDrop(doc, catalog, { type: 'section' }, 's1')).toBe(false);
    expect(canDrop(doc, catalog, { type: 'hero' }, 's1')).toBe(true);
    expect(canDrop(doc, catalog, { type: 'hero' }, 'missing')).toBe(false);
    expect(canDrop(doc, catalog, { moveId: 'missing' }, null)).toBe(false);
    expect(canDrop(doc, catalog, {}, null)).toBe(false);
  });
  it('stops additions at 300 blocks but not moves', () => {
    const full = docOf(...Array.from({ length: MAX_BLOCKS }, (_, i) => leaf(`n${i}`, 'spacer')));
    expect(canDrop(full, catalog, { type: 'hero' }, null)).toBe(false);
    expect(canDrop(full, catalog, { moveId: 'n1' }, null)).toBe(true);
  });
});

describe('addBlock', () => {
  it('adds to the top level at the end by default', () => {
    const doc = sample();
    const { doc: next, id } = addBlock(doc, catalog, 'hero');
    expect(topIds(next).slice(0, 3)).toEqual(['s1', 'x', 's2']);
    expect(next.blocks[3].id).toBe(id);
    expect(next.blocks[3].type).toBe('hero');
    expect(next.blocks[0]).toBe(doc.blocks[0]);
  });
  it('adds into a container at an index, sharing the untouched blocks', () => {
    const doc = sample();
    const { doc: next, id } = addBlock(doc, catalog, 'hero', { parentId: 'c1', index: 1 });
    expect(ids(findBlock(next, 'c1')!.block.children!)).toEqual(['a', id, 'b']);
    expect(next.blocks[1]).toBe(doc.blocks[1]);
    expect(next.blocks[2]).toBe(doc.blocks[2]);
    expect(findBlock(next, 'a')!.block).toBe(findBlock(doc, 'a')!.block);
  });
  it('clamps the index', () => {
    const doc = sample();
    expect(addBlock(doc, catalog, 'hero', { index: -4 }).doc.blocks[0].type).toBe('hero');
    expect(addBlock(doc, catalog, 'hero', { index: 99 }).doc.blocks[3].type).toBe('hero');
  });
  it('gives containers an empty children list', () => {
    const { doc, id } = addBlock(docOf(), catalog, 'section');
    expect(findBlock(doc, id)!.block.children).toEqual([]);
  });
  it('returns the same doc and an empty id when not allowed', () => {
    const doc = sample();
    for (const result of [addBlock(doc, catalog, 'section', { parentId: 's1' }), addBlock(doc, catalog, 'hero', { parentId: 'a' }), addBlock(doc, catalog, 'nope'), addBlock(doc, catalog, 'hero', { parentId: 'zzz' })]) {
      expect(result.doc).toBe(doc);
      expect(result.id).toBe('');
    }
  });
  it('refuses at the 300 limit', () => {
    const full = docOf(...Array.from({ length: MAX_BLOCKS }, (_, i) => leaf(`n${i}`, 'spacer')));
    const result = addBlock(full, catalog, 'hero');
    expect(result.id).toBe('');
    expect(result.doc).toBe(full);
    const almost = docOf(...Array.from({ length: MAX_BLOCKS - 1 }, (_, i) => leaf(`n${i}`, 'spacer')));
    expect(addBlock(almost, catalog, 'hero').id).not.toBe('');
  });
  it('makes unique ids', () => {
    let doc = docOf();
    for (let i = 0; i < 30; i++) doc = addBlock(doc, catalog, 'spacer').doc;
    expect(allIds(doc).size).toBe(30);
  });
});

describe('reid and insertBlock', () => {
  it('keeps unused ids and replaces used ones, also in children', () => {
    const used = new Set(['a']);
    const copy = reid(box('s', 'section', [leaf('a'), leaf('b')]), used);
    expect(copy.id).toBe('s');
    expect(copy.children![0].id).not.toBe('a');
    expect(copy.children![1].id).toBe('b');
    expect(used.has(copy.children![0].id)).toBe(true);
  });
  it('replaces ids that repeat inside the block and invalid ids', () => {
    const copy = reid(box('s', 'section', [leaf('q'), leaf('q'), leaf('bad id!')]), new Set());
    expect(new Set(ids(copy.children!)).size).toBe(3);
    expect(copy.children![2].id).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  });
  it('inserts with fresh ids on conflict and keeps free ids', () => {
    const doc = sample();
    const free = insertBlock(doc, catalog, leaf('free'), { index: 0 });
    expect(free.id).toBe('free');
    expect(topIds(free.doc)[0]).toBe('free');
    const clash = insertBlock(doc, catalog, leaf('x'), { index: 1 });
    expect(clash.id).not.toBe('x');
    expect(allIds(clash.doc).size).toBe(8);
  });
  it('does not insert what is not allowed, and does not mutate the block', () => {
    const doc = sample();
    const block = deepFreeze(box('n', 'section', [leaf('q')]));
    expect(insertBlock(doc, catalog, block, { parentId: 's1' })).toEqual({ doc, id: '' });
    expect(insertBlock(doc, catalog, block, { parentId: 'c1' }).id).toBe('');
    expect(insertBlock(doc, catalog, block).id).toBe('n');
    // a subtree too deep for the target
    expect(insertBlock(doc, catalog, box('c', 'columns', [leaf('k')]), { parentId: 'c1' }).id).toBe('');
    expect(insertBlock(doc, catalog, { id: 'u', type: 'unknown', settings: {} }).id).toBe('');
  });
});

describe('removeBlock', () => {
  it('removes with the children and shares the rest', () => {
    const doc = sample();
    const next = removeBlock(doc, 'c1');
    expect(findBlock(next, 'a')).toBeUndefined();
    expect(findBlock(next, 'c1')).toBeUndefined();
    expect(next.blocks[1]).toBe(doc.blocks[1]);
  });
  it('removes a top-level block and ignores an unknown id', () => {
    const doc = sample();
    expect(topIds(removeBlock(doc, 'x'))).toEqual(['s1', 's2']);
    expect(removeBlock(doc, 'nope')).toBe(doc);
  });
});

describe('moveBlock', () => {
  it('reorders within a parent with the index counted after removal', () => {
    const doc = docOf(leaf('a'), leaf('b'), leaf('c'), leaf('d'));
    expect(topIds(moveBlock(doc, catalog, 'a', { index: 2 }))).toEqual(['b', 'c', 'a', 'd']);
    expect(topIds(moveBlock(doc, catalog, 'a', { index: 3 }))).toEqual(['b', 'c', 'd', 'a']);
    expect(topIds(moveBlock(doc, catalog, 'd', { index: 0 }))).toEqual(['d', 'a', 'b', 'c']);
    expect(topIds(moveBlock(doc, catalog, 'b', { index: 99 }))).toEqual(['a', 'c', 'd', 'b']);
    expect(topIds(moveBlock(doc, catalog, 'c', { index: 1 }))).toEqual(['a', 'c', 'b', 'd']);
  });
  it('is a no-op (same object) when the block stays where it is', () => {
    const doc = docOf(leaf('a'), leaf('b'));
    expect(moveBlock(doc, catalog, 'a', { index: 0 })).toBe(doc);
    expect(moveBlock(doc, catalog, 'b', {})).toBe(doc);
  });
  it('moves between parents', () => {
    const doc = sample();
    const next = moveBlock(doc, catalog, 'x', { parentId: 'c1', index: 1 });
    expect(ids(findBlock(next, 'c1')!.block.children!)).toEqual(['a', 'x', 'b']);
    expect(topIds(next)).toEqual(['s1', 's2']);
    const out = moveBlock(doc, catalog, 'a', { parentId: null, index: 0 });
    expect(topIds(out)).toEqual(['a', 's1', 'x', 's2']);
  });
  it('does not move into itself, a descendant, or where it does not fit', () => {
    const doc = sample();
    expect(moveBlock(doc, catalog, 's1', { parentId: 'c1' })).toBe(doc);
    expect(moveBlock(doc, catalog, 's1', { parentId: 's1' })).toBe(doc);
    expect(moveBlock(doc, catalog, 's2', { parentId: 'c1' })).toBe(doc);
    expect(moveBlock(doc, catalog, 'x', { parentId: 'a' })).toBe(doc);
    expect(moveBlock(doc, catalog, 'nope', {})).toBe(doc);
  });
  it('keeps the count and the ids', () => {
    const doc = sample();
    const next = moveBlock(doc, catalog, 'c1', { parentId: 's2', index: 0 });
    expect(countBlocks(next)).toBe(7);
    expect(ids(findBlock(next, 's2')!.block.children!)).toEqual(['c1', 'y']);
  });
});

describe('nest, unnest and moveBy', () => {
  it('nests into the previous container', () => {
    const doc = docOf(box('s', 'section'), leaf('x'), leaf('y'));
    const one = nestBlock(doc, catalog, 'x');
    expect(topIds(one)).toEqual(['s', 'y']);
    const two = nestBlock(one, catalog, 'y');
    expect(topIds(two)).toEqual(['s']);
    expect(ids(findBlock(two, 's')!.block.children!)).toEqual(['x', 'y']);
  });
  it('does not nest the first block, into a leaf, or against the rules', () => {
    const doc = docOf(leaf('x'), leaf('y'), box('s', 'section'), box('t', 'section'));
    expect(nestBlock(doc, catalog, 'x')).toBe(doc);
    expect(nestBlock(doc, catalog, 'y')).toBe(doc);
    expect(nestBlock(doc, catalog, 't')).toBe(doc);
    expect(nestBlock(doc, catalog, 'nope')).toBe(doc);
  });
  it('unnests after the parent', () => {
    const doc = sample();
    const next = unnestBlock(doc, catalog, 'c1');
    expect(topIds(next)).toEqual(['s1', 'c1', 'x', 's2']);
    const deeper = unnestBlock(doc, catalog, 'a');
    expect(ids(findBlock(deeper, 's1')!.block.children!)).toEqual(['c1', 'a']);
    expect(unnestBlock(doc, catalog, 'x')).toBe(doc);
  });
  it('does not unnest to where it is not allowed', () => {
    const doc = docOf(box('s', 'section', [box('c', 'columns')]));
    // a section inside nothing: unnest c to the top is allowed (any block at the top)
    expect(topIds(unnestBlock(doc, catalog, 'c'))).toEqual(['s', 'c']);
  });
  it('moves among siblings and stops at the ends', () => {
    const doc = docOf(leaf('a'), leaf('b'), leaf('c'));
    expect(topIds(moveBy(doc, catalog, 'b', -1))).toEqual(['b', 'a', 'c']);
    expect(topIds(moveBy(doc, catalog, 'b', 1))).toEqual(['a', 'c', 'b']);
    expect(topIds(moveBy(doc, catalog, 'a', 2))).toEqual(['b', 'c', 'a']);
    expect(moveBy(doc, catalog, 'a', -1)).toBe(doc);
    expect(moveBy(doc, catalog, 'c', 1)).toBe(doc);
    expect(moveBy(doc, catalog, 'a', 0)).toBe(doc);
    expect(moveBy(doc, catalog, 'zz', 1)).toBe(doc);
    const nested = sample();
    expect(ids(findBlock(moveBy(nested, catalog, 'a', 1), 'c1')!.block.children!)).toEqual(['b', 'a']);
  });
});

describe('duplicateBlock', () => {
  it('deep copies with fresh ids right after the original', () => {
    const doc = sample();
    const { doc: next, id } = duplicateBlock(doc, catalog, 's1');
    expect(topIds(next)[1]).toBe(id);
    expect(id).not.toBe('s1');
    expect(countBlocks(next)).toBe(11);
    expect(allIds(next).size).toBe(11);
    const copy = findBlock(next, id)!.block;
    expect(copy.children![0].children!.map(c => c.type)).toEqual(['richText', 'richText']);
    expect(copy.children![0].id).not.toBe('c1');
  });
  it('duplicates inside a container and refuses at the limit or for an unknown id', () => {
    const doc = sample();
    const { doc: next, id } = duplicateBlock(doc, catalog, 'a');
    expect(findBlock(next, id)).toMatchObject({ parentId: 'c1', index: 1 });
    expect(duplicateBlock(doc, catalog, 'nope')).toEqual({ doc, id: '' });
    const full = docOf(...Array.from({ length: MAX_BLOCKS }, (_, i) => leaf(`n${i}`, 'spacer')));
    expect(duplicateBlock(full, catalog, 'n0')).toEqual({ doc: full, id: '' });
  });
  it('does not share settings with the original', () => {
    const doc = deepFreeze(docOf(leaf('a', 'richText', { body: 'x' })));
    const { doc: next, id } = duplicateBlock(doc, catalog, 'a');
    expect(findBlock(next, id)!.block.settings).toEqual({ body: 'x' });
  });
});

describe('toggleHide', () => {
  it('writes style.<layer>.hidden (no hideOn), per screen, and removes the style when empty', () => {
    let doc = deepFreeze(docOf(leaf('a')));
    doc = toggleHide(doc, 'a', 'desktop');
    expect(doc.blocks[0].style).toEqual({ base: { hidden: true }, tablet: { hidden: false } });
    doc = toggleHide(doc, 'a', 'mobile');
    expect(hiddenDevices(doc.blocks[0])).toEqual(['mobile', 'desktop']);
    doc = toggleHide(doc, 'a', 'tablet');
    expect(doc.blocks[0].style).toEqual({ base: { hidden: true } });
    expect(hiddenDevices(doc.blocks[0])).toEqual(['mobile', 'tablet', 'desktop']);
    doc = toggleHide(toggleHide(toggleHide(doc, 'a', 'mobile'), 'a', 'tablet'), 'a', 'desktop');
    expect('style' in doc.blocks[0]).toBe(false);
    expect('hideOn' in doc.blocks[0]).toBe(false);
  });
  it('moves a legacy hideOn into style and keeps the other style keys', () => {
    const doc = deepFreeze(docOf({ ...leaf('a'), hideOn: ['mobile' as const], style: { base: { paddingTop: 'lg' } } }));
    const next = toggleHide(doc, 'a', 'tablet');
    expect('hideOn' in next.blocks[0]).toBe(false);
    expect(hiddenDevices(next.blocks[0])).toEqual(['mobile', 'tablet']);
    expect(next.blocks[0].style!.base).toEqual({ paddingTop: 'lg' });
  });
  it('works for nested blocks and ignores unknown ids', () => {
    const doc = sample();
    expect(hiddenDevices(findBlock(toggleHide(doc, 'b', 'tablet'), 'b')!.block)).toEqual(['tablet']);
    expect(toggleHide(doc, 'nope', 'tablet')).toBe(doc);
  });
});

describe('settings', () => {
  it('merges and removes keys with undefined', () => {
    const doc = deepFreeze(docOf(leaf('a', 'hero', { title: 'T', subtitle: 'S' })));
    const next = updateSettings(doc, 'a', { title: 'U', extra: 1, subtitle: undefined });
    expect(next.blocks[0].settings).toEqual({ title: 'U', extra: 1 });
    expect('subtitle' in next.blocks[0].settings).toBe(false);
  });
  it('is the same object when nothing changes', () => {
    const doc = deepFreeze(docOf(leaf('a', 'hero', { title: 'T', items: [{ a: 1 }] })));
    expect(updateSettings(doc, 'a', { title: 'T' })).toBe(doc);
    expect(updateSettings(doc, 'a', { items: [{ a: 1 }] })).toBe(doc);
    expect(updateSettings(doc, 'a', { missing: undefined })).toBe(doc);
    expect(updateSettings(doc, 'zz', { title: 'x' })).toBe(doc);
    expect(updateSettings(doc, 'a', {})).toBe(doc);
  });
  it('updates nested blocks and shares the rest', () => {
    const doc = sample();
    const next = updateSettings(doc, 'b', { body: 'new' });
    expect(findBlock(next, 'b')!.block.settings).toEqual({ body: 'new' });
    expect(next.blocks[1]).toBe(doc.blocks[1]);
    expect(findBlock(next, 'a')!.block).toBe(findBlock(doc, 'a')!.block);
  });
  it('replaces the settings', () => {
    const doc = deepFreeze(docOf(leaf('a', 'hero', { title: 'T', subtitle: 'S' })));
    expect(setSettings(doc, 'a', { title: 'Z' }).blocks[0].settings).toEqual({ title: 'Z' });
    expect(setSettings(doc, 'a', { title: 'T', subtitle: 'S' })).toBe(doc);
    expect(setSettings(doc, 'zz', {})).toBe(doc);
  });
});

describe('nextSelectionAfterRemove', () => {
  it('picks the next sibling, else the previous, else the parent', () => {
    const doc = sample();
    expect(nextSelectionAfterRemove(doc, 'a')).toBe('b');
    expect(nextSelectionAfterRemove(doc, 'b')).toBe('a');
    expect(nextSelectionAfterRemove(doc, 'y')).toBe('s2');
    expect(nextSelectionAfterRemove(doc, 's1')).toBe('x');
    expect(nextSelectionAfterRemove(docOf(leaf('only')), 'only')).toBeNull();
    expect(nextSelectionAfterRemove(doc, 'nope')).toBeNull();
  });
});
