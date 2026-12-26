import { useEffect, useRef, useState } from 'react';
import { startPolling } from '../events/stats/usePoll';
import { ATTENTION_INTERVAL } from './OverviewExtensions';

/**
 * Asks `load` now and every `interval` ms. A refresh does not show as loading, and one that fails keeps the last
 * answer. `load` may resolve to null (the server has no such endpoint).
 */
export function usePolled<T>(load: () => Promise<T | null>, interval = ATTENTION_INTERVAL): { data: T | null; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; loading: boolean }>({ data: null, loading: true });
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });

  useEffect(() => {
    let cancelled = false;
    const ask = () =>
      loadRef.current().then(
        data => { if (!cancelled) setState({ data, loading: false }); return true; },
        () => { if (!cancelled) setState(prev => ({ data: prev.data, loading: false })); return false; },
      );
    // The next ask waits for this answer, and slows down while the server fails
    const polling = startPolling(ask, interval, true);
    return () => {
      cancelled = true;
      polling.stop();
    };
  }, [interval]);

  return state;
}
