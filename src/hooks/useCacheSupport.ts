import { useEffect, useState } from 'react';
import { ApiError, apiFetch, getToken } from '../api/client';
import { cacheAvailable } from '../api/cache';

const known = new Map<string, boolean>();
const pending = new Map<string, Promise<void>>();

/** Forgets what was learned about the server (tests, and a new sign-in). */
export function resetCacheSupport() {
  known.clear();
  pending.clear();
}

/**
 * Whether this server has an API, asked once per session and `name` when `wanted` (the user holds its read permission):
 * the System page leaves a tab out on a server that answers 404 (an older one). `undefined` until it is known, so a deep
 * link to the tab waits for the answer instead of being sent elsewhere; not wanted is `false`.
 */
function useAvailability(name: string, probe: () => Promise<boolean>, wanted: boolean): boolean | undefined {
  const key = `${name}:${getToken() ?? ''}`;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!wanted || known.has(key)) return;
    let promise = pending.get(key);
    if (!promise) {
      promise = probe().then(ok => { known.set(key, ok); }, () => { known.set(key, false); }).finally(() => { pending.delete(key); });
      pending.set(key, promise);
    }
    let live = true;
    void promise.then(() => { if (live) setTick(n => n + 1); });
    return () => { live = false; };
    // `probe` is a module-level function per name
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, key]);
  if (!wanted) return false;
  return known.get(key);
}

/** Whether this server has the cache API (the System page's Cache tab). */
export function useCacheAvailability(wanted: boolean): boolean | undefined {
  return useAvailability('cache', cacheAvailable, wanted);
}

async function answers(path: string): Promise<boolean> {
  try {
    await apiFetch(path);
    return true;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return false;
    throw error;
  }
}
const connectionsAvailable = () => answers('/api/v1/qcli/connections/types');
const secretsAvailable = () => answers('/api/v1/qcli/secrets/status');

/** Whether this server has the connections API (the System page's Connections tab; an older server answers 404). */
export function useConnectionsAvailability(wanted: boolean): boolean | undefined {
  return useAvailability('connections', connectionsAvailable, wanted);
}

/** Whether this server has the secrets API (the System page's Secrets tab). */
export function useSecretsAvailability(wanted: boolean): boolean | undefined {
  return useAvailability('secrets', secretsAvailable, wanted);
}
