import { describe, expect, it } from 'vitest';
import { fetchAllPages } from './fetchAllPages';

const server = (total: number) => async ({ page, size }: { page: number; size: number }) => ({
  items: Array.from({ length: Math.max(0, Math.min(size, total - (page - 1) * size)) }, (_, i) => (page - 1) * size + i),
  total,
});

describe('fetchAllPages', () => {
  it('asks for pages of 100 until every row is in', async () => {
    const asked: [number, number][] = [];
    const rows = await fetchAllPages(async q => {
      asked.push([q.page, q.size]);
      return server(250)(q);
    });
    expect(rows).toHaveLength(250);
    expect(rows[249]).toBe(249);
    expect(asked).toEqual([[1, 100], [2, 100], [3, 100]]);
  });

  it('stops on an empty page, on an exact multiple and at the page limit', async () => {
    let calls = 0;
    expect(await fetchAllPages(async q => { calls++; return server(100)(q); })).toHaveLength(100);
    expect(calls).toBe(1);
    expect(await fetchAllPages(async () => ({ items: [], total: 5 }))).toEqual([]);
    expect(await fetchAllPages(server(1000), 3)).toHaveLength(300);
  });
});
