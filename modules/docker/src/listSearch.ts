import { useEffect, useRef, useState } from 'react';
import { useStoredState } from '@qodalis/console-kit';

/**
 * A list's search box for a server-side search: the text is remembered (as the boxes always were) and sent to the server
 * as `q` 300 ms after typing stops; a new `q` goes back to the first page (`paging.setPage(0)` drops `page` from the URL).
 */
export function useListSearch(storageKey: string, paging: { setPage: (page: number) => void }) {
  const [text, setText] = useStoredState<string>(storageKey, v => v, () => '');
  const [applied, setApplied] = useState(text);
  const back = useRef(paging.setPage);
  useEffect(() => {
    back.current = paging.setPage;
  });
  useEffect(() => {
    if (text === applied) return;
    const timer = setTimeout(() => {
      setApplied(text);
      back.current(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [text, applied]);
  return { text, setText, q: applied.trim() };
}
