import { useCallback, useEffect, useRef, useState } from 'react';
import { getJobRunsPage, type JobRunsParams } from './api';
import type { JobRunDto } from './types';
import { rangeSince, type RunRange } from './jobInsights';
import { useLiveReload } from '@qodalis/console-kit';

export type RunsPageState =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  /** `paged`: the server pages the runs itself (`page`/`size`); false when it was asked by limit and offset. */
  | { state: 'ready'; items: JobRunDto[]; total: number; paged: boolean; byStatus?: Record<string, number>; runStatusIgnored?: true };

/** The runs between these times (ms since the epoch; the end is exclusive): a picked column of the chart. */
export interface RunWindow {
  start: number;
  end: number;
}

/** The request of the run list: the tab's query with `since` (the range) or the picked window's `since` and `until`. */
export function runsRequest(query: Omit<JobRunsParams, 'since' | 'until' | 'limit' | 'offset'>, range: RunRange, span: RunWindow | null = null): JobRunsParams {
  const params: JobRunsParams = { ...query };
  if (span) {
    params.since = new Date(span.start).toISOString();
    params.until = new Date(span.end).toISOString();
  } else {
    params.since = rangeSince(range, Date.now());
  }
  return params;
}

/**
 * One page of the runs since the start of `range`, paged by the server, reloaded when the query or page changes and
 * shortly after any job event. The previous page stays while the next loads. `query` null loads nothing (`idle`).
 */
export function useRunsPage(query: Omit<JobRunsParams, 'since' | 'until' | 'limit' | 'offset'> | null, range: RunRange, page: number, pageSize: number, span: RunWindow | null = null) {
  const [result, setResult] = useState<RunsPageState>({ state: 'idle' });
  const request = useRef(0);
  const windowStart = span?.start ?? null;
  const windowEnd = span?.end ?? null;
  const key = query ? JSON.stringify(query) : null;
  // A server that answered the old shape is not asked for `page` again
  const legacy = useRef(false);

  const load = useCallback(async () => {
    const current = ++request.current;
    if (key === null) {
      setResult({ state: 'idle' });
      return;
    }
    setResult(prev => (prev.state === 'ready' ? prev : { state: 'loading' }));
    try {
      const params = runsRequest(JSON.parse(key), range, windowStart !== null && windowEnd !== null ? { start: windowStart, end: windowEnd } : null);
      const answer = await getJobRunsPage(params, page + 1, pageSize, legacy.current);
      legacy.current = !answer.paged;
      if (current === request.current) setResult({ state: 'ready', items: answer.items, total: answer.total, paged: answer.paged, ...(answer.byStatus ? { byStatus: answer.byStatus } : {}), ...(answer.runStatusIgnored ? { runStatusIgnored: true as const } : {}) });
    } catch (err) {
      if (current === request.current) setResult({ state: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, [key, range, page, pageSize, windowStart, windowEnd]);

  useEffect(() => {
    // The fetch settles after this effect; state is only set from its callbacks
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useLiveReload('job:*', () => { if (key !== null) void load(); });

  return { ...result, reload: load } as RunsPageState & { reload: () => Promise<void> };
}
