import { useState, useEffect, useCallback, useRef } from 'react';

export interface AsyncResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
  /** Fetches again without showing the loading state: the current data stays until the new data replaces it. Resolves to false when the request failed (pollers back off on it). */
  refresh: () => Promise<boolean>;
}

/** Runs `fetcher` now and whenever `deps` change: its data, loading and error, with `refetch` and a quiet `refresh`. */
export function useAsync<T>(fetcher: () => Promise<T>, deps: unknown[] = []): AsyncResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Only the latest request may update state (deps change / refetch while one is in flight)
  const requestRef = useRef(0);
  // The newest request still running: a quiet refresh joins it instead of starting another one
  const pendingRef = useRef<Promise<boolean> | null>(null);

  const run = useCallback(async (quiet?: boolean): Promise<boolean> => {
    const request = ++requestRef.current;
    if (quiet !== true) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await fetcher();
      if (request === requestRef.current) {
        setData(result);
        setError(null);
      }
      return true;
    } catch (e) {
      if (request === requestRef.current) setError(e instanceof Error ? e.message : 'Failed to fetch');
      return false;
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  // The caller's deps decide when to refetch
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  }, deps);

  const fetch = useCallback((quiet?: boolean): Promise<boolean> => {
    if (quiet === true && pendingRef.current) return pendingRef.current;
    const promise = run(quiet).finally(() => { if (pendingRef.current === promise) pendingRef.current = null; });
    pendingRef.current = promise;
    return promise;
  }, [run]);

  useEffect(() => { void fetch(); }, [fetch]);

  const refetch = useCallback(() => { void fetch(); }, [fetch]);
  const refresh = useCallback(() => fetch(true), [fetch]);
  return { data, loading, error, refetch, refresh };
}
