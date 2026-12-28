import { useMemo } from 'react';
import { createApi, useOptionalConsole } from '../extension/defineExtension';
import type { KitApi } from './api';

// One API object per Console fetch: the route a choice provider answers on is remembered per API object
const apis = new WeakMap<object, KitApi>();

/**
 * The API a connection or secret input talks to: the one passed in, else the Console's (inside an extension). The
 * Console's own pages pass theirs.
 */
export function useKitApi(api?: KitApi): KitApi {
  const found = useOptionalKitApi(api);
  if (!found) throw new Error('This input needs an `api` outside a Console extension');
  return found;
}

/** {@link useKitApi}, or `undefined` outside a Console extension when none is passed. */
export function useOptionalKitApi(api?: KitApi): KitApi | undefined {
  const context = useOptionalConsole();
  const fetcher = context?.fetch;
  return useMemo(() => {
    if (api) return api;
    if (!fetcher) return undefined;
    let shared = apis.get(fetcher);
    if (!shared) {
      shared = createApi(fetcher);
      apis.set(fetcher, shared);
    }
    return shared;
  }, [api, fetcher]);
}

/** Whether the signed-in caller holds `permission`: the override when given, else the Console's answer (false outside one). */
export function useCan(permission: string, override?: boolean): boolean {
  const context = useOptionalConsole();
  return override ?? context?.hasPermission(permission) ?? false;
}
