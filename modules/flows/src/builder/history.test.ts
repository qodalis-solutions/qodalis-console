import { describe, expect, it } from 'vitest';
import { createHistory } from './history';

describe('history', () => {
  it('undo and redo restore the values', () => {
    const h = createHistory('a');
    expect(h.canUndo()).toBe(false);
    h.push('b');
    h.push('c');
    expect(h.present).toBe('c');
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeUndefined();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);
    expect(h.redo()).toBe('b');
    expect(h.redo()).toBe('c');
    expect(h.redo()).toBeUndefined();
    expect(h.present).toBe('c');
  });

  it('a new push drops what could be redone', () => {
    const h = createHistory(1);
    h.push(2);
    h.undo();
    h.push(3);
    expect(h.canRedo()).toBe(false);
    expect(h.undo()).toBe(1);
  });

  it('keeps at most `limit` entries', () => {
    const h = createHistory(0, 3);
    for (let i = 1; i <= 10; i++) h.push(i);
    const seen: number[] = [];
    while (h.canUndo()) seen.push(h.undo()!);
    expect(seen).toEqual([9, 8, 7]);
  });

  describe('coalescing', () => {
    it('rapid pushes of the same key within 500 ms are one entry', () => {
      let t = 1000;
      const h = createHistory('start', 100, () => t);
      h.push('m1', 'move:a');
      t += 200;
      h.push('m2', 'move:a');
      t += 400;
      h.push('m3', 'move:a');
      expect(h.present).toBe('m3');
      expect(h.undo()).toBe('start');
      expect(h.canUndo()).toBe(false);
      expect(h.redo()).toBe('m3');
    });

    it('a pause longer than 500 ms, another key or no key starts a new entry', () => {
      let t = 0;
      const h = createHistory('s', 100, () => t);
      h.push('a1', 'move:a');
      t += 501;
      h.push('a2', 'move:a');
      t += 100;
      h.push('b1', 'move:b');
      t += 100;
      h.push('c');
      expect(h.undo()).toBe('b1');
      expect(h.undo()).toBe('a2');
      expect(h.undo()).toBe('a1');
      expect(h.undo()).toBe('s');
    });

    it('an undo ends the run: the next push does not merge into the undone state', () => {
      let t = 0;
      const h = createHistory('s', 100, () => t);
      h.push('a', 'k');
      t += 10;
      h.undo();
      t += 10;
      h.push('b', 'k');
      expect(h.undo()).toBe('s');
    });
  });

  it('reset starts again', () => {
    const h = createHistory('a');
    h.push('b');
    h.reset('z');
    expect(h.present).toBe('z');
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
  });
});
