/** The sort a click on a header gives: ascending, then descending, then none. */
export function nextSort(sort: { field: string; descending: boolean } | null, field: string): { field: string; descending: boolean } | null {
  if (!sort || sort.field !== field) return { field, descending: false };
  return sort.descending ? null : { field, descending: true };
}
