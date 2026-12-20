import { useCallback, useEffect, useRef } from 'react';
import { ApiError, useApi, type ExtensionApi } from '@qodalis/console-kit';
import { getRunStatus, type RunStatus } from './api';

export const POLL_MS = 2000;

/** How a watch ended: the final status, `timeout` (the run may still finish), or `error` (the status could not be read). */
export type WatchResult = { outcome: 'done' | 'failed'; status: RunStatus } | { outcome: 'timeout' } | { outcome: 'error'; error: unknown } | { outcome: 'cancelled' };

/**
 * Polls `GET /reports/runs/{runId}` every `intervalMs` until it is `done` or `failed`. Time only counts while the page is
 * visible: a hidden page does not poll (and does not run down `limitMs`) and carries on when it is shown again.
 */
export function watchRun(api: ExtensionApi, runId: string, opts: { limitMs: number; intervalMs?: number; onStatus?: (status: RunStatus) => void }): { result: Promise<WatchResult>; cancel: () => void } {
  const interval = opts.intervalMs ?? POLL_MS;
  let cancelled = false;
  let waited = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish: (r: WatchResult) => void = () => {};
  const result = new Promise<WatchResult>(resolve => {
    finish = resolve;
  });

  const stop = (r: WatchResult) => {
    cancelled = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    finish(r);
  };

  const tick = async () => {
    if (cancelled) return;
    if (document.hidden) return; // `onVisible` carries on
    try {
      const status = await getRunStatus(api, runId);
      if (cancelled) return;
      opts.onStatus?.(status);
      if (status.status === 'done' || status.status === 'failed') return stop({ outcome: status.status, status });
    } catch (err) {
      if (cancelled) return;
      // A refused or unknown run will not get better; a network or server hiccup might
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) return stop({ outcome: 'error', error: err });
    }
    waited += interval;
    if (waited >= opts.limitMs) return stop({ outcome: 'timeout' });
    timer = setTimeout(() => void tick(), interval);
  };

  function onVisible() {
    if (document.hidden || cancelled) return;
    clearTimeout(timer);
    void tick();
  }

  document.addEventListener('visibilitychange', onVisible);
  timer = setTimeout(() => void tick(), interval);
  return { result, cancel: () => stop({ outcome: 'cancelled' }) };
}

/** `watch` for the component's lifetime: every watch is cancelled when it unmounts. */
export function useRunWatcher() {
  const api = useApi();
  const active = useRef(new Set<() => void>());
  useEffect(() => {
    const set = active.current;
    return () => {
      for (const cancel of [...set]) cancel();
      set.clear();
    };
  }, []);
  return useCallback(
    (runId: string, limitMs: number, onStatus?: (status: RunStatus) => void) => {
      const w = watchRun(api, runId, { limitMs, onStatus });
      active.current.add(w.cancel);
      void w.result.then(() => active.current.delete(w.cancel));
      return w.result;
    },
    [api],
  );
}

/** How long to wait for a worker: the server's run timeout plus 30 s. */
export const waitLimitMs = (timeoutSeconds: number) => (timeoutSeconds + 30) * 1000;
