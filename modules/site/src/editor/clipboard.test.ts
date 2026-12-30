import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import { CLIPBOARD_KEY, clearClipboard, copyBlocks, pasteBlocks, readClipboard } from './clipboard';
import { allIds, countBlocks, findBlock, MAX_BLOCKS } from './model';
import { box, deepFreeze, docOf, leaf } from './testing';

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

describe('clipboard storage', () => {
  it('writes versioned JSON under the shared key and reads it back', () => {
    const storage = memory();
    const blocks = [box('s', 'section', [leaf('a', 'hero', { title: 'T' })]), { ...leaf('b'), hideOn: ['mobile' as const] }];
    expect(copyBlocks(storage, blocks)).toBe(true);
    expect(CLIPBOARD_KEY).toBe('qd.site.clipboard');
    expect(JSON.parse(storage.data.get('qd.site.clipboard')!)).toEqual({ v: 1, blocks });
    const back = readClipboard(storage, catalog);
    expect(back[0].children![0]).toEqual({ id: 'a', type: 'hero', settings: { title: 'T' } });
    expect(back[1].hideOn).toEqual(['mobile']);
  });

  it('returns [] for empty storage, garbage, a wrong version and non-arrays', () => {
    const storage = memory();
    expect(readClipboard(storage, catalog)).toEqual([]);
    for (const text of ['not json', '{', 'null', '42', '[]', '{"v":2,"blocks":[]}', '{"v":1}', '{"v":1,"blocks":"x"}', '""']) {
      storage.data.set(CLIPBOARD_KEY, text);
      expect(readClipboard(storage, catalog)).toEqual([]);
    }
  });

  it('drops non-objects and unknown types, nested ones too', () => {
    const storage = memory();
    storage.data.set(
      CLIPBOARD_KEY,
      JSON.stringify({
        v: 1,
        blocks: [null, 7, 'x', [], { id: 'u', type: 'unknown', settings: {} }, { id: 's', type: 'section', settings: {}, children: [{ id: 'k', type: 'nope' }, { id: 'ok', type: 'hero' }, 5] }, { type: 'hero' }],
      }),
    );
    const blocks = readClipboard(storage, catalog);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].children!.map(c => c.id)).toEqual(['ok']);
    expect(blocks[0].children![0].settings).toEqual({});
    expect(blocks[1].type).toBe('hero');
  });

  it('cleans hideOn and children of non-containers', () => {
    const storage = memory();
    storage.data.set(CLIPBOARD_KEY, JSON.stringify({ v: 1, blocks: [{ id: 'a', type: 'hero', settings: [], hideOn: ['desktop', 'x', 'mobile'], children: [{ id: 'z', type: 'hero' }] }] }));
    const [block] = readClipboard(storage, catalog);
    expect(block.hideOn).toEqual(['mobile', 'desktop']);
    expect(block.children).toBeUndefined();
    expect(block.settings).toEqual({});
  });

  it('never throws when the storage does', () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
    expect(readClipboard(broken, catalog)).toEqual([]);
    expect(copyBlocks(broken, [leaf('a')])).toBe(false);
    expect(() => clearClipboard(broken)).not.toThrow();
  });

  it('clears', () => {
    const storage = memory();
    copyBlocks(storage, [leaf('a')]);
    clearClipboard(storage);
    expect(readClipboard(storage, catalog)).toEqual([]);
  });
});

describe('pasteBlocks', () => {
  it('pastes in order at the target with fresh ids on conflict', () => {
    const doc = deepFreeze(docOf(leaf('a'), leaf('b')));
    const { doc: next, ids } = pasteBlocks(doc, catalog, [leaf('a'), leaf('n')], { index: 1 });
    expect(next.blocks.map(b => b.id)).toEqual(['a', ids[0], ids[1], 'b']);
    expect(ids[0]).not.toBe('a');
    expect(ids[1]).toBe('n');
    expect(allIds(next).size).toBe(4);
  });

  it('pastes into a container and makes nested ids unique', () => {
    const doc = docOf(box('s', 'section', [leaf('a')]));
    const { doc: next, ids } = pasteBlocks(doc, catalog, [box('c', 'columns', [leaf('a'), leaf('a')])], { parentId: 's' });
    expect(ids).toHaveLength(1);
    expect(findBlock(next, ids[0])!.parentId).toBe('s');
    expect(allIds(next).size).toBe(5);
  });

  it('skips blocks that are not allowed at the target', () => {
    const doc = docOf(box('s', 'section'));
    const { doc: next, ids } = pasteBlocks(doc, catalog, [box('t', 'section'), leaf('x'), box('c', 'columns', [leaf('y')])], { parentId: 's' });
    expect(ids).toEqual(['x', 'c']);
    expect(findBlock(next, 's')!.block.children!.map(c => c.id)).toEqual(['x', 'c']);
  });

  it('returns the same doc when nothing can be pasted', () => {
    const doc = docOf(leaf('a'));
    expect(pasteBlocks(doc, catalog, [], {}).doc).toBe(doc);
    expect(pasteBlocks(doc, catalog, [leaf('x')], { parentId: 'a' })).toEqual({ doc, ids: [] });
  });

  it('stops at the 300 limit', () => {
    const doc = docOf(...Array.from({ length: MAX_BLOCKS - 2 }, (_, i) => leaf(`n${i}`, 'spacer')));
    const { doc: next, ids } = pasteBlocks(doc, catalog, [leaf('p1'), leaf('p2'), leaf('p3'), leaf('p4')]);
    expect(ids).toEqual(['p1', 'p2']);
    expect(countBlocks(next)).toBe(MAX_BLOCKS);
  });

  it('does not paste a subtree that would pass the limit but goes on with smaller ones? no: it stops', () => {
    const doc = docOf(...Array.from({ length: MAX_BLOCKS - 1 }, (_, i) => leaf(`n${i}`, 'spacer')));
    const { ids } = pasteBlocks(doc, catalog, [box('s', 'section', [leaf('a')]), leaf('b')]);
    expect(ids).toEqual([]);
  });
});
