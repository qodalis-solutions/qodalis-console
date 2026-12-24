import { useCallback, useEffect, useState } from 'react';
import { useApi, useServerEvents, type ExtensionApi } from '@qodalis/console-kit';
import { getSteps } from './api';
import type { StepCatalogEntry } from './types';

// One request per session (per Console connection); dropped when the server's plugins change
const cache = new WeakMap<ExtensionApi, Promise<StepCatalogEntry[]>>();

/** `GET /flows/steps`, cached for the session and fetched again after the `server:plugins-changed` event. */
export function useStepCatalog(enabled = true): { steps: StepCatalogEntry[] | null; error: unknown; retry: () => void } {
  const api = useApi();
  const [state, setState] = useState<{ steps: StepCatalogEntry[] | null; error: unknown }>({ steps: null, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let promise = cache.get(api);
    if (!promise) {
      promise = getSteps(api).then(list => (Array.isArray(list) ? list : []));
      cache.set(api, promise);
    }
    promise.then(
      steps => live && setState({ steps, error: null }),
      error => {
        cache.delete(api);
        if (live) setState({ steps: null, error });
      },
    );
    return () => {
      live = false;
    };
  }, [api, tick, enabled]);

  useServerEvents('server:plugins-changed', () => {
    cache.delete(api);
    setTick(t => t + 1);
  });
  const retry = useCallback(() => {
    cache.delete(api);
    setState({ steps: null, error: null });
    setTick(t => t + 1);
  }, [api]);
  return { ...state, retry };
}
