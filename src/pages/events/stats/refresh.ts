import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { readStored, writeStored } from '@qodalis/console-kit';
import { DEFAULT_REFRESH, parseRange, parseRefresh, type RangeId, type RefreshSeconds } from './model';

const KEY = 'qcli.events.refresh';

/** The range of the charts (`range` in the URL) and how often the numbers are asked for again (`refresh` in the URL, else the browser's last choice, else 10 s). */
export function useRangeAndRefresh() {
  const [params, setParams] = useSearchParams();
  const [stored, setStored] = useState<RefreshSeconds | null>(() => {
    const raw = readStored(KEY);
    return raw === null ? null : parseRefresh(raw);
  });
  const range = parseRange(params.get('range'));
  const refresh: RefreshSeconds = parseRefresh(params.get('refresh')) ?? stored ?? DEFAULT_REFRESH;
  const setRange = useCallback((next: RangeId) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next === '1h') out.delete('range');
    else out.set('range', next);
    return out;
  }, { replace: true }), [setParams]);
  const setRefresh = useCallback((next: RefreshSeconds) => {
    writeStored(KEY, String(next));
    setStored(next);
    setParams(prev => { const out = new URLSearchParams(prev); out.delete('refresh'); return out; }, { replace: true });
  }, [setParams]);
  return { range, refresh, setRange, setRefresh };
}
