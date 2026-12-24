import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApi, useConsole, useServerEvents, type ExtensionApi } from '@qodalis/console-kit';
import { getSchema, getSteps } from './api';
import { useI18n } from './i18n';
import { localizeStep, withBlockFormats } from './stepText';
import type { StepCatalogEntry } from './types';

/** The Console's `fetch` of this extension: the same for every component (`useApi` makes a new api object per use). */
type Session = object;

/** One answer per session (per Console connection), dropped when the server's plugins change. */
function useServerAnswer<T>(cache: WeakMap<Session, Promise<T>>, load: (api: ExtensionApi) => Promise<T>, enabled: boolean) {
  const api = useApi();
  const session: Session = useConsole().fetch;
  const [state, setState] = useState<{ value: T | null; error: unknown }>({ value: null, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let promise = cache.get(session);
    if (!promise) {
      promise = load(api);
      cache.set(session, promise);
    }
    promise.then(
      value => live && setState({ value, error: null }),
      error => {
        cache.delete(session);
        if (live) setState({ value: null, error });
      },
    );
    return () => {
      live = false;
    };
    // `load` and `cache` are module constants of the callers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, session, tick, enabled]);

  useServerEvents('server:plugins-changed', () => {
    cache.delete(session);
    setTick(t => t + 1);
  });
  const retry = useCallback(() => {
    cache.delete(session);
    setState({ value: null, error: null });
    setTick(t => t + 1);
  }, [session, cache]);
  return { ...state, retry };
}

const stepCache = new WeakMap<Session, Promise<StepCatalogEntry[]>>();
const loadSteps = (api: ExtensionApi) => getSteps(api).then(list => (Array.isArray(list) ? list : []));

/** `GET /flows/steps`, cached for the session and fetched again after the `server:plugins-changed` event. */
export function useStepCatalog(enabled = true): { steps: StepCatalogEntry[] | null; error: unknown; retry: () => void } {
  const { value, error, retry } = useServerAnswer(stepCache, loadSteps, enabled);
  const { t } = useI18n();
  // The built-in steps' texts are the module's, in the Console's language
  const steps = useMemo(() => value && value.map(entry => withBlockFormats(localizeStep(entry, t as never))), [value, t]);
  return { steps, error, retry };
}

const schemaCache = new WeakMap<Session, Promise<Record<string, unknown>>>();

/** `GET /flows/schema` (the JSON Schema of a flow document, for completion in the code editor), cached like the steps. */
export function useFlowSchema(enabled = true): Record<string, unknown> | null {
  return useServerAnswer(schemaCache, getSchema, enabled).value;
}
