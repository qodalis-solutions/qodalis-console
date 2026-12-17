import { useEffect, useRef, useState } from 'react';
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
        data => { if (!cancelled) setState({ data, loading: false }); },
        () => { if (!cancelled) setState(prev => ({ data: prev.data, loading: false })); },
      );
    void ask();
    const timer = setInterval(ask, interval);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [interval]);

  return state;
}
