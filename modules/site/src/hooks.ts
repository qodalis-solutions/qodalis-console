import { useApi, useAsync, useQueryParams } from '@qodalis/console-kit';
import { useCallback } from 'react';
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
