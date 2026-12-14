import { useStoredState } from '@qodalis/console-kit';

/**
 * A list's search for a server-side search: the applied text is remembered (as the boxes always were) and sent to the
 * server as `q`; a new `q` goes back to the first page (`paging.setPage(0)` drops `page` from the URL). Used with the
 * kit's `SearchBox`: `<SearchBox value={search.q} onApply={search.setQ} label=... />`.
 */
export function useListSearch(storageKey: string, paging: { setPage: (page: number) => void }) {
  const [q, store] = useStoredState<string>(storageKey, v => v, () => '');
  const setQ = (value: string) => {
    store(value);
    paging.setPage(0);
  };
  return { q: q.trim(), setQ };
}
