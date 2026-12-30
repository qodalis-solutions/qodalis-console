import { useCallback, useEffect, useState } from 'react';
import { listDir, searchFiles } from './api';
import type { FsEntry, FsFetch, FsListQuery } from './types';

export interface FsListing {
  /** The rows of the last answer: kept while the next one loads, so the list does not jump. */
  items: FsEntry[];
  total: number;
  /** A search stopped at the server's limit. */
  truncated: boolean;
  /** The rows belong to an earlier request: the next one is loading. */
  loading: boolean;
  /** The last request failed (the previous rows are not shown then). */
  error: unknown;
  /** Never answered yet: the first load. */
  initial: boolean;
  reload: () => void;
}

interface Answer {
  key: string;
  items: FsEntry[];
  total: number;
  truncated: boolean;
  error: unknown;
  failed: boolean;
}

/**
 * One page of a folder, or of a recursive name search under it (`search`: with `query.q`), asked again whenever the folder, the
 * query or `refreshKey` changes. A slower earlier answer never replaces a newer one. `onError` sees a failed request (a deleted folder).
 */
export function useFsListing(fetch: FsFetch, folder: string, query: FsListQuery, options: { search?: boolean; refreshKey?: number } = {}): FsListing {
  const { search = false, refreshKey = 0 } = options;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [manual, setManual] = useState(0);
  const q = query.q?.trim() ?? '';
  const mode = search && q ? 'search' : 'list';
  const key = JSON.stringify([folder, mode, query.page, query.size, q, query.sort, query.dir, query.kind, !!query.hidden, refreshKey, manual]);

  useEffect(() => {
    let stale = false;
    const run = mode === 'search'
      ? searchFiles(fetch, folder, q, query.page, query.size)
      : listDir(fetch, folder, query);
    run.then(
      page => { if (!stale) setAnswer({ key, items: page.items, total: page.total, truncated: !!page.truncated, error: null, failed: false }); },
      error => { if (!stale) setAnswer({ key, items: [], total: 0, truncated: false, error, failed: true }); },
    );
    return () => { stale = true; };
    // `key` carries every input of the request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetch]);

  const reload = useCallback(() => setManual(n => n + 1), []);
  return {
    items: answer?.items ?? [],
    total: answer?.total ?? 0,
    truncated: answer?.truncated ?? false,
    loading: answer?.key !== key,
    error: answer?.failed && answer.key === key ? answer.error : null,
    initial: answer === null,
    reload,
  };
}
