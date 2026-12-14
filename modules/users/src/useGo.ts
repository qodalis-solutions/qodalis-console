import { useCallback } from 'react';
import { useQueryParams } from '@qodalis/console-kit';

/** Changes the page's query; a changed filter starts from the first page (paging itself keeps it). */
export function useGo() {
  const [, setParams] = useQueryParams();
  return useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        if (Object.keys(patch).some(key => key !== 'page' && key !== 'size')) next.delete('page');
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );
}
