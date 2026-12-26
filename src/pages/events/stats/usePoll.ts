import { useEffect, useRef } from 'react';

/** The longest wait between two asks after errors. */
export const MAX_BACKOFF_MS = 60_000;

/** The wait before the next ask: `baseMs`, doubled for every ask in a row that failed, up to a minute (never below `baseMs`). */
export const nextDelay = (baseMs: number, failures: number): number =>
  Math.min(baseMs * 2 ** Math.min(failures, 20), Math.max(MAX_BACKOFF_MS, baseMs));

/** What `fn` resolved to says whether the ask failed: `false`, or a list holding `false` (see `useAsync.refresh`). A rejection fails too. */
const failedResult = (result: unknown): boolean => result === false || (Array.isArray(result) && result.includes(false));

export interface Polling {
  stop: () => void;
}

/**
 * Asks `fn` every `intervalMs` after the last answer arrived (so a slow server is never asked again while it is still
 * answering), pauses while the tab is hidden and asks at once when it is visible again. After a failed ask the wait doubles
 * up to one minute and goes back to `intervalMs` with the first answer. `immediate` asks once right away.
 */
export function startPolling(fn: () => unknown, intervalMs: number, immediate = false): Polling {
  let stopped = false;
  let inFlight = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      failures = failedResult(await fn()) ? failures + 1 : 0;
    } catch {
      failures += 1;
    } finally {
      inFlight = false;
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(tick, nextDelay(intervalMs, failures));
  };
  const tick = async () => {
    if (stopped) return;
    if (visible()) await run();
    schedule();
  };
  const onVisible = () => {
    if (stopped || !visible() || inFlight) return;
    clearTimeout(timer);
    void tick();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  if (immediate) void tick();
  else schedule();
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    },
  };
}

/**
 * Calls `fn` every `seconds` while the browser tab is visible (0: never), and once more when it becomes visible again.
 * `fn` may return a promise (or the `refresh` promises of `useAsync`): the next call waits for it, and a failure slows the polling down.
 */
export function usePoll(fn: () => unknown, seconds: number, enabled = true): void {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled || seconds <= 0) return;
    const polling = startPolling(() => ref.current(), seconds * 1000);
    return polling.stop;
  }, [seconds, enabled]);
}
