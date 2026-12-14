export interface PagedAnswer<T> {
  items: T[];
  total: number;
}

/**
 * One page (1-based) of an answer, whatever the server did: `{ items, total }` from a server that pages is returned as it
 * is; the old answer (a plain list, or `{ items }` without `total`) from a server that does not page yet is cut to the
 * page here, so the Console works with servers of different versions. `pick` turns an old-shaped answer into its rows.
 */
export function pageOrSlice<T>(answer: unknown, page: number, size: number, pick: (answer: never) => T[] = a => a as T[]): PagedAnswer<T> {
  const a = answer as { items?: unknown; total?: unknown } | null;
  if (a && !Array.isArray(a) && Array.isArray(a.items) && typeof a.total === 'number') return { items: a.items as T[], total: a.total };
  const rows = Array.isArray(answer) ? (answer as T[]) : pick(answer as never);
  return { items: rows.slice((page - 1) * size, page * size), total: rows.length };
}
