import { useEffect, useState } from 'react';
import { cacheAvailable } from '../api/cache';
import { getToken } from '../api/client';

const known = new Map<string, boolean>();
const pending = new Map<string, Promise<void>>();

/** Forgets what was learned about the server (tests, and a new sign-in). */
export function resetCacheSupport() {
  known.clear();
  pending.clear();
}

/**
 * Whether this server has the cache API, asked once per session when `wanted` (the user holds `cache:read`): the Cache
 * page is left out of the menu on a server that answers 404 (an older one). Not known yet counts as no, so the entry
 * appears when it is certain instead of showing and vanishing.
 */
export function useCacheSupport(wanted: boolean): boolean {
  const key = getToken() ?? '';
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!wanted || known.has(key)) return;
    let promise = pending.get(key);
    if (!promise) {
      promise = cacheAvailable().then(ok => { known.set(key, ok); }, () => { known.set(key, false); }).finally(() => { pending.delete(key); });
      pending.set(key, promise);
    }
    let live = true;
    void promise.then(() => { if (live) setTick(n => n + 1); });
    return () => { live = false; };
  }, [wanted, key]);
  return wanted && known.get(key) === true;
}
