import { describe, expect, it } from 'vitest';
import { pageOrSlice } from './localPage';

describe('pageOrSlice', () => {
  it('returns the answer of a server that pages as it is', () => {
    expect(pageOrSlice({ items: [1, 2], total: 7 }, 2, 2)).toEqual({ items: [1, 2], total: 7 });
  });

  it('cuts a plain list (a server that does not page) to the page', () => {
    const rows = Array.from({ length: 45 }, (_, i) => i);
    expect(pageOrSlice(rows, 3, 20)).toEqual({ items: [40, 41, 42, 43, 44], total: 45 });
    expect(pageOrSlice(rows, 9, 20)).toEqual({ items: [], total: 45 });
  });

  it('cuts `{ items }` without a total and picks rows out of other shapes', () => {
    expect(pageOrSlice({ items: [1, 2, 3] }, 1, 2, (a: { items: number[] }) => a.items)).toEqual({ items: [1, 2], total: 3 });
    expect(pageOrSlice({ entries: ['a', 'b', 'c'] }, 2, 2, (a: { entries: string[] }) => a.entries)).toEqual({ items: ['c'], total: 3 });
  });
});
