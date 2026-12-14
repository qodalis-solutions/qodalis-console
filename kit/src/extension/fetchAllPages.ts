/**
 * Every row of a list the server pages (`{ items, total }`), for the pickers and groupings that need all of them (a
 * category tree, providers in failover order): pages of 100 are fetched one after the other until `total` rows are
 * in, or a page comes back empty, at most `maxPages`.
 */
export async function fetchAllPages<T>(load: (query: { page: number; size: number }) => Promise<{ items: T[]; total: number }>, maxPages = 50): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const result = await load({ page, size: 100 });
    items.push(...result.items);
    if (result.items.length === 0 || items.length >= result.total) break;
  }
  return items;
}
