import { useEffect, useRef } from 'react';

/** Calls `fn` every `seconds` while the browser tab is visible (0: never), and once more when it becomes visible again. */
export function usePoll(fn: () => void, seconds: number, enabled = true): void {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled || seconds <= 0) return;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const timer = setInterval(() => { if (visible()) ref.current(); }, seconds * 1000);
    const onVisible = () => { if (visible()) ref.current(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [seconds, enabled]);
}
