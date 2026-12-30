import { describe, expect, it } from 'vitest';
import { createHistory, isDirty, markSaved, push, redo, undo } from './history';

describe('history', () => {
  it('starts clean with nothing to undo or redo', () => {
    const h = createHistory({ n: 0 });
    expect(h.present).toEqual({ n: 0 });
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(isDirty(h)).toBe(false);
  });

  it('pushes, undoes and redoes', () => {
    let h = createHistory(0);
    h = push(h, 1, undefined, 0);
    h = push(h, 2, undefined, 0);
    expect(h).toMatchObject({ present: 2, canUndo: true, canRedo: false });
    h = undo(h);
    expect(h).toMatchObject({ present: 1, canUndo: true, canRedo: true });
    h = undo(h);
    expect(h).toMatchObject({ present: 0, canUndo: false, canRedo: true });
    expect(undo(h)).toBe(h);
    h = redo(redo(h));
    expect(h.present).toBe(2);
    expect(redo(h)).toBe(h);
  });

  it('does not change the value it was given', () => {
    const h = createHistory(0);
    const next = push(h, 1);
    expect(h.present).toBe(0);
    expect(next).not.toBe(h);
  });

  it('drops the redo stack on a push after an undo', () => {
    let h = push(push(createHistory(0), 1, undefined, 0), 2, undefined, 0);
    h = undo(h);
    h = push(h, 5, undefined, 0);
    expect(h.canRedo).toBe(false);
    expect(h.present).toBe(5);
    expect(undo(h).present).toBe(1);
  });

  it('ignores a value equal to the present (reference or JSON)', () => {
    const a = { x: [1, 2] };
    const h = createHistory(a);
    expect(push(h, a)).toBe(h);
    expect(push(h, { x: [1, 2] })).toBe(h);
    expect(push(h, { x: [1, 3] })).not.toBe(h);
  });

  it('coalesces pushes with the same key within a second', () => {
    let h = createHistory('');
    h = push(h, 'a', 'title', 1000);
    h = push(h, 'ab', 'title', 1500);
    h = push(h, 'abc', 'title', 2400);
    expect(h.past).toEqual(['']);
    expect(h.present).toBe('abc');
    expect(undo(h).present).toBe('');
  });

  it('does not coalesce after a second, for another key, without a key, or after an undo', () => {
    let h = createHistory('');
    h = push(h, 'a', 'k', 1000);
    h = push(h, 'ab', 'k', 2001);
    expect(h.past).toEqual(['', 'a']);
    h = push(h, 'abc', 'other', 2100);
    expect(h.past).toHaveLength(3);
    h = push(h, 'abcd', undefined, 2200);
    h = push(h, 'abcde', undefined, 2300);
    expect(h.past).toHaveLength(5);
    let g = push(push(createHistory(0), 1, 'k', 0), 2, 'k', 100);
    g = undo(g);
    g = push(g, 9, 'k', 200);
    expect(g.past).toEqual([0]);
    expect(g.present).toBe(9);
    expect(undo(g).present).toBe(0);
  });

  it('keeps the first entry of a coalesced run undoable even right after creation', () => {
    const h = push(createHistory('x'), 'y', 'k', 0);
    expect(h.canUndo).toBe(true);
    expect(undo(h).present).toBe('x');
  });

  it('caps the past at the limit', () => {
    let h = createHistory(0, 3);
    for (let i = 1; i <= 6; i++) h = push(h, i, undefined, 0);
    expect(h.past).toEqual([3, 4, 5]);
    expect(h.present).toBe(6);
  });

  it('tracks the saved state', () => {
    let h = createHistory({ a: 1 });
    h = push(h, { a: 2 });
    expect(isDirty(h)).toBe(true);
    h = markSaved(h);
    expect(isDirty(h)).toBe(false);
    h = push(h, { a: 3 });
    expect(isDirty(h)).toBe(true);
    h = undo(h);
    expect(isDirty(h)).toBe(false);
    h = undo(h);
    expect(isDirty(h)).toBe(true);
    h = redo(h);
    expect(isDirty(h)).toBe(false);
  });

  it('a push of a value equal to the saved one after changes is clean again', () => {
    let h = markSaved(push(createHistory(1), 2));
    h = push(h, 3);
    h = push(h, 2);
    expect(isDirty(h)).toBe(false);
  });
});
