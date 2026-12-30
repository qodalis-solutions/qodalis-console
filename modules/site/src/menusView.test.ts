import { describe, expect, it } from 'vitest';
import {
  addItem, blankItem, canIndent, canMoveDown, canMoveUp, countItems, indent, itemName, menuUse, moveDown, moveUp, outdent, removeItem, reorder, toEditItems, toMenuItems, validateMenu,
  type EditItem,
} from './menusView';

const item = (label: string, children: EditItem[] = [], extra: Partial<EditItem> = {}): EditItem => ({ key: `k-${label}`, label, link: { type: 'url', url: '/' }, newTab: false, children, ...extra });
const labels = (items: EditItem[]) => items.map(i => (i.children.length ? [i.label, i.children.map(c => c.label)] : i.label));

describe('menu items', () => {
  it('converts between the API items and the editor items', () => {
    const api = [{ label: 'A', link: { type: 'page' as const, pageId: 'p1' }, newTab: true, children: [{ label: 'B', link: { type: 'url' as const, url: '/b' } }] }, { label: 'C', link: { type: 'url' as const, url: '#c' } }];
    const editor = toEditItems(api);
    expect(editor[0].newTab).toBe(true);
    expect(editor[0].children[0].newTab).toBe(false);
    expect(new Set([editor[0].key, editor[0].children[0].key, editor[1].key]).size).toBe(3);
    expect(toMenuItems(editor)).toEqual(api);
  });

  it('trims labels and leaves empty optional values out', () => {
    expect(toMenuItems([item('  Home  ')])).toEqual([{ label: 'Home', link: { type: 'url', url: '/' } }]);
  });

  it('counts top items and children', () => {
    expect(countItems([item('a', [item('b'), item('c')]), item('d')])).toBe(4);
    expect(countItems([])).toBe(0);
  });

  it('adds an item, or a child of a top item, until 50 items', () => {
    expect(addItem([], undefined)).toHaveLength(1);
    const added = addItem([item('a')], 0);
    expect(added[0].children).toHaveLength(1);
    expect(addItem([item('a')], 5)).toHaveLength(1);
    const full = Array.from({ length: 50 }, (_, i) => item(`i${i}`));
    expect(addItem(full)).toHaveLength(50);
    expect(addItem([...full.slice(0, 49)], undefined)).toHaveLength(50);
  });

  it('removes an item or a child', () => {
    const items = [item('a', [item('b'), item('c')]), item('d')];
    expect(labels(removeItem(items, [0, 0]))).toEqual([['a', ['c']], 'd']);
    expect(labels(removeItem(items, [1]))).toEqual([['a', ['b', 'c']]]);
    expect(removeItem(items, [9])).toEqual(items);
  });

  it('moves up and down among siblings, never past the ends', () => {
    const items = [item('a'), item('b', [item('x'), item('y')]), item('c')];
    expect(labels(moveUp(items, [2]))).toEqual(['a', 'c', ['b', ['x', 'y']]]);
    expect(labels(moveDown(items, [0]))).toEqual([['b', ['x', 'y']], 'a', 'c']);
    expect(labels(moveDown(items, [1, 0]))).toEqual(['a', ['b', ['y', 'x']], 'c']);
    expect(labels(moveUp(items, [0]))).toEqual(['a', ['b', ['x', 'y']], 'c']);
    expect(canMoveUp(items, [0])).toBe(false);
    expect(canMoveUp(items, [1, 1])).toBe(true);
    expect(canMoveDown(items, [2])).toBe(false);
    expect(canMoveDown(items, [1, 1])).toBe(false);
  });

  it('indents a childless item under the one above, and only then', () => {
    const items = [item('a'), item('b'), item('c', [item('d')])];
    expect(labels(indent(items, 1))).toEqual([['a', ['b']], ['c', ['d']]]);
    expect(canIndent(items, 0)).toBe(false);
    expect(canIndent(items, 2)).toBe(false);
    expect(labels(indent(items, 2))).toEqual(['a', 'b', ['c', ['d']]]);
    expect(labels(indent(items, 0))).toEqual(['a', 'b', ['c', ['d']]]);
  });

  it('outdents a child to right after its parent', () => {
    const items = [item('a', [item('b'), item('c')]), item('d')];
    expect(labels(outdent(items, [0, 0]))).toEqual([['a', ['c']], 'b', 'd']);
    expect(labels(outdent(items, [0, 1]))).toEqual([['a', ['b']], 'c', 'd']);
  });

  it('reorders by drag and drop inside one list only', () => {
    const items = [item('a'), item('b', [item('x'), item('y'), item('z')]), item('c')];
    expect(labels(reorder(items, 'k-a', 'k-c'))).toEqual([['b', ['x', 'y', 'z']], 'c', 'a']);
    expect(labels(reorder(items, 'k-z', 'k-x'))).toEqual(['a', ['b', ['z', 'x', 'y']], 'c']);
    expect(labels(reorder(items, 'k-x', 'k-a'))).toEqual(['a', ['b', ['x', 'y', 'z']], 'c']);
    expect(reorder(items, 'k-a', 'k-a')).toEqual(items);
  });

  it('names an item by its label, else its place', () => {
    expect(itemName(item('Home'), [0], p => `item ${p}`)).toBe('Home');
    expect(itemName({ ...blankItem() }, [1, 2], p => `item ${p}`)).toBe('item 2.3');
  });

  it('tells which slot a menu fills', () => {
    expect(menuUse({ headerMenuId: 'm', footerMenuId: 'm' }, { id: 'm' })).toEqual(['header', 'footer']);
    expect(menuUse({ headerMenuId: 'x', footerMenuId: null }, { id: 'm' })).toEqual([]);
  });
});

describe('validateMenu', () => {
  it('accepts an empty menu with a name', () => {
    expect(validateMenu('Main', []).valid).toBe(true);
  });

  it('needs a name of 1 to 100 characters', () => {
    expect(validateMenu('  ', []).name).toBe('required');
    expect(validateMenu('x'.repeat(101), []).name).toBe('long');
    expect(validateMenu('x'.repeat(100), []).valid).toBe(true);
  });

  it('needs a label (1 to 100) and a valid link for every item and child', () => {
    const bad = [item('', [item('ok', [], { link: null })]), item('y'.repeat(101)), item('p', [], { link: { type: 'page', pageId: '' } }), item('u', [], { link: { type: 'url', url: 'ftp://x' } })];
    const problems = validateMenu('Main', bad);
    expect(problems.valid).toBe(false);
    expect(problems.items['k-']).toEqual({ label: 'required' });
    expect(problems.items['k-ok']).toEqual({ link: 'required' });
    expect(problems.items[bad[1].key]).toEqual({ label: 'long' });
    expect(problems.items['k-p']).toEqual({ link: 'page' });
    expect(problems.items['k-u']).toEqual({ link: 'invalid' });
  });

  it('refuses more than 50 items in all', () => {
    const many = Array.from({ length: 26 }, (_, i) => item(`i${i}`, [item(`c${i}`)]));
    const problems = validateMenu('Main', many);
    expect(problems.tooMany).toBe(true);
    expect(problems.valid).toBe(false);
    expect(validateMenu('Main', many.slice(0, 25)).valid).toBe(true);
  });
});
