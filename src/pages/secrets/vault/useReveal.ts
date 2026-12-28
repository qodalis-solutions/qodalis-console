import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a revealed value stays on screen. */
export const REVEAL_SECONDS = 30;

interface Shown { value: string; left: number }

/**
 * The lifecycle of revealed values: `show(key, fetch)` asks the server for one value and keeps it in memory for 30 seconds
 * (a countdown ticks each second), `hide(key)` drops it at once, and everything is dropped when the component unmounts
 * (the panel closes) or `hideAll` runs. `copy(fetch)` fetches a value and copies it without ever keeping it in state. The
 * values live only here: never in the URL, the storage or a log.
 */
export function useReveal() {
  const [shown, setShown] = useState<Record<string, Shown>>({});
  // What happened last, for the live region: `revealed`, `expired`, `copied`
  const [announce, setAnnounce] = useState<{ kind: 'revealed' | 'expired' | 'copied' | 'copyFailed'; label: string } | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setInterval>>());
  const mounted = useRef(true);

  const stop = useCallback((key: string) => {
    const timer = timers.current.get(key);
    if (timer !== undefined) clearInterval(timer);
    timers.current.delete(key);
  }, []);

  const drop = useCallback((key: string) => {
    stop(key);
    setShown(prev => {
      if (!(key in prev)) return prev;
      const { [key]: _gone, ...rest } = prev;
      void _gone;
      return rest;
    });
  }, [stop]);

  const hideAll = useCallback(() => {
    timers.current.forEach(timer => clearInterval(timer));
    timers.current.clear();
    setShown({});
  }, []);

  useEffect(() => {
    mounted.current = true;
    const live = timers.current;
    return () => {
      mounted.current = false;
      live.forEach(timer => clearInterval(timer));
      live.clear();
    };
  }, []);

  const show = useCallback(async (key: string, label: string, fetchValue: () => Promise<string>) => {
    const value = await fetchValue();
    if (!mounted.current) return;
    stop(key);
    setShown(prev => ({ ...prev, [key]: { value, left: REVEAL_SECONDS } }));
    setAnnounce({ kind: 'revealed', label });
    let left = REVEAL_SECONDS;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        stop(key);
        setShown(prev => {
          const { [key]: _gone, ...rest } = prev;
          void _gone;
          return rest;
        });
        setAnnounce({ kind: 'expired', label });
        return;
      }
      setShown(prev => (prev[key] ? { ...prev, [key]: { ...prev[key], left } } : prev));
    }, 1000);
    timers.current.set(key, timer);
  }, [stop]);

  const copy = useCallback(async (label: string, fetchValue: () => Promise<string>, write: (text: string) => Promise<boolean>) => {
    const value = await fetchValue();
    const ok = await write(value);
    if (mounted.current) setAnnounce({ kind: ok ? 'copied' : 'copyFailed', label });
  }, []);

  return { shown, show, hide: drop, hideAll, copy, announce };
}
