import { useMemo } from 'react';
import { createApi, useOptionalConsole } from '../extension/defineExtension';
import type { KitApi } from './api';

/**
 * The API a connection or secret input talks to: the one passed in, else the Console's (inside an extension). The
 * Console's own pages pass theirs.
 */
export function useKitApi(api?: KitApi): KitApi {
  const context = useOptionalConsole();
  const fetcher = context?.fetch;
  return useMemo(() => {
    if (api) return api;
    if (!fetcher) throw new Error('This input needs an `api` outside a Console extension');
    return createApi(fetcher);
  }, [api, fetcher]);
}

/** Whether the signed-in caller holds `permission`: the override when given, else the Console's answer (false outside one). */
export function useCan(permission: string, override?: boolean): boolean {
  const context = useOptionalConsole();
  return override ?? context?.hasPermission(permission) ?? false;
}
