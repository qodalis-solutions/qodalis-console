// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ancestorIds, readSession, reveal, saveState, toggled, visibleRows, writeSession, zoomScale } from './layoutModel';
import { flatten } from './model';
import { box, docOf, leaf } from './testing';

/** section s (columns c (a, b), t); text z. */
const doc = () => docOf(box('s', 'section', [box('c', 'columns', [leaf('a'), leaf('b')]), leaf('t')]), leaf('z'));
const ids = (rows: ReturnType<typeof flatten>) => rows.map(r => r.block.id);

describe('visibleRows', () => {
  it('lists everything when nothing is folded', () => {
    expect(ids(visibleRows(flatten(doc()), new Set()))).toEqual(['s', 'c', 'a', 'b', 't', 'z']);
  });

  it('leaves out the whole subtree of a folded block, nothing after it', () => {
    expect(ids(visibleRows(flatten(doc()), new Set(['s'])))).toEqual(['s', 'z']);
    expect(ids(visibleRows(flatten(doc()), new Set(['c'])))).toEqual(['s', 'c', 't', 'z']);
  });

  it('keeps an inner fold under an outer one that is open', () => {
    expect(ids(visibleRows(flatten(doc()), new Set(['c', 'z'])))).toEqual(['s', 'c', 't', 'z']);
  });

  it('ignores a fold of a block without children', () => {
    expect(ids(visibleRows(flatten(doc()), new Set(['z'])))).toEqual(['s', 'c', 'a', 'b', 't', 'z']);
  });
});

describe('reveal and toggled', () => {
  it('names the ancestors nearest first', () => {
    expect(ancestorIds(doc(), 'a')).toEqual(['c', 's']);
    expect(ancestorIds(doc(), 's')).toEqual([]);
    expect(ancestorIds(doc(), 'nope')).toEqual([]);
  });

  it('unfolds the ancestors of a block and leaves the other folds', () => {
    const folded = new Set(['s', 'c', 'z']);
    expect([...reveal(folded, doc(), 'a')]).toEqual(['z']);
    expect([...reveal(folded, doc(), 't')].sort()).toEqual(['c', 'z']);
  });

  it('returns the same set when nothing hides the block (no render for nothing)', () => {
    const folded = new Set(['z']);
    expect(reveal(folded, doc(), 'a')).toBe(folded);
    const none = new Set<string>();
    expect(reveal(none, doc(), 'a')).toBe(none);
  });

  it('folds, unfolds and flips, without touching the old set', () => {
    const none: ReadonlySet<string> = new Set();
    const one = toggled(none, 's');
    expect([...one]).toEqual(['s']);
    expect(none.size).toBe(0);
    expect(toggled(one, 's', true)).toBe(one);
    expect([...toggled(one, 's', false)]).toEqual([]);
    expect(toggled(none, 's', false)).toBe(none);
  });
});

describe('zoomScale', () => {
  it('is the percentage of a number', () => {
    expect(zoomScale(50, 390, 1000)).toBe(0.5);
    expect(zoomScale(75, null, 0)).toBe(0.75);
    expect(zoomScale(100, 820, 100)).toBe(1);
  });

  it('fits the device width to the stage and never above 100%', () => {
    expect(zoomScale('fit', 820, 500)).toBe(0.61);
    expect(zoomScale('fit', 390, 1000)).toBe(1);
    expect(zoomScale('fit', 820, 820)).toBe(1);
  });

  it('stays at 100% for the full-width device and for a stage that is not measured, and never goes under a quarter', () => {
    expect(zoomScale('fit', null, 500)).toBe(1);
    expect(zoomScale('fit', 820, 0)).toBe(1);
    expect(zoomScale('fit', 820, 50)).toBe(0.25);
  });
});

describe('saveState', () => {
  it('says what the chip shows', () => {
    expect(saveState({ saving: false, dirty: false, invalid: false })).toBe('saved');
    expect(saveState({ saving: false, dirty: true, invalid: false })).toBe('unsaved');
    expect(saveState({ saving: false, dirty: true, invalid: true })).toBe('invalid');
    expect(saveState({ saving: true, dirty: true, invalid: true })).toBe('saving');
    // errors that were there when the page opened are not a reason to say anything about saving
    expect(saveState({ saving: false, dirty: false, invalid: true })).toBe('saved');
  });
});

describe('session memory', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('writes, reads and removes a value', () => {
    expect(readSession('k')).toBeNull();
    writeSession('k', 'v');
    expect(readSession('k')).toBe('v');
    writeSession('k', null);
    expect(readSession('k')).toBeNull();
  });

  it('survives a storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('off');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('off');
    });
    expect(readSession('k')).toBeNull();
    expect(() => writeSession('k', 'v')).not.toThrow();
  });
});
