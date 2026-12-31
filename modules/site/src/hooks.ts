import { useApi, useAsync, useQueryParams } from '@qodalis/console-kit';
import { useCallback, useState } from 'react';
import { getInfo } from './api';

/** The plugin's `/info` (who renders, upload limits), loaded once per mount. */
export function useSiteInfo() {
  const api = useApi();
  return useAsync(() => getInfo(api), [api]);
}

export type Go = (patch: Record<string, string | undefined>) => void;

/** Changes the page's query (`?tab=`, filters): an empty value removes the key; a changed filter goes back to the first page (`page` and `size` keys kept as they are only when named in `keep`). */
const KEEP = ['page', 'size'];
export function useGo(keep: readonly string[] = KEEP): [URLSearchParams, Go] {
  const [params, setParams] = useQueryParams();
  const go = useCallback<Go>(
    patch =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        if (Object.keys(patch).some(key => !keep.includes(key))) next.delete('page');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams, keep],
  );
  return [params, go];
}

/**
 * State that starts from `source` and follows it whenever it changes (a new object after the data is read again), while the setter still lets a screen move ahead of it, for example after a save.
 * The reset happens while rendering, which React allows for exactly this, instead of in an effect that renders twice.
 */
export function useSyncedState<T>(source: T): [T, (value: T) => void] {
  const [held, setHeld] = useState({ source, value: source });
  if (held.source !== source) setHeld({ source, value: source });
  const value = held.source === source ? held.value : source;
  const set = useCallback((next: T) => setHeld(h => ({ source: h.source, value: next })), []);
  return [value, set];
}
