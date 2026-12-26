import { ApiError, apiFetch } from './client';
import type { PagedAnswer } from '@qodalis/console-kit';

/** The cache API (events transport and cache contract, sections 11 and 14). */
const CACHE = '/api/v1/qcli/cache';

export interface CacheNamespaceStats {
  name: string;
  entries: number;
  bytes: number;
  hits: number;
  misses: number;
  sets: number;
  evictions: number;
  rejected: number;
  factoryCount: number;
  factoryMs: number;
}

/** One cache the server holds (events transport and cache contract, 24.1): `main`, `memory` (two-level mode) or `local`. */
export interface CacheStoreInfo {
  id: string;
  kind: 'memory' | 'redis' | 'distributed' | string;
  shared: boolean;
  /** The store can list its keys; false: stats and clear only. */
  lists: boolean;
  entries: number;
  bytes: number;
  maxEntries?: number;
  maxBytes?: number;
  hits: number;
  misses: number;
  evictions: number;
}

/** A cache a feature keeps in this process, outside the cache store (`kind: "registered"`); `id` is its name, e.g. `flows.compiled-graphs`. Always this copy's numbers. */
export interface RegisteredCacheInfo {
  id: string;
  kind: 'registered';
  title: string;
  plugin: string;
  entries: number;
  bytes?: number;
  hits?: number;
  misses?: number;
  canClear?: boolean;
  unavailable?: boolean;
}

export const isRegisteredStore = (store: CacheStoreInfo | RegisteredCacheInfo): store is RegisteredCacheInfo => store.kind === 'registered';
export const isRealStore = (store: CacheStoreInfo | RegisteredCacheInfo): store is CacheStoreInfo => store.kind !== 'registered';

/** The store a request names when the person chose none. */
export const MAIN_STORE = 'main';

export interface CacheStats {
  backend: string;
  shared: boolean;
  /** The backend can list its keys. */
  lists: boolean;
  entries: number;
  bytes: number;
  maxEntries?: number;
  maxBytes?: number;
  defaultTtl: number;
  namespaces: CacheNamespaceStats[];
  /** Every cache the server holds; absent on a server older than the store switch (one store, as before). */
  stores?: (CacheStoreInfo | RegisteredCacheInfo)[];
  /** How many times a clear could not be announced to the other copies; absent on an older server. */
  announceFailures?: number;
}

/** `store` omitted: the server's default (`main`); a server without stores ignores it. */
const storeQuery = (query: URLSearchParams, store?: string) => {
  if (store) query.set('store', store);
  return query;
};

export const getCacheStats = (store?: string) => apiFetch<CacheStats>(`${CACHE}/stats?${storeQuery(new URLSearchParams(), store)}`);

/** The stats for the Server tab: null when the server has no cache API (404) or the person may not read it (403). */
export async function getCacheStatsOptional(): Promise<CacheStats | null> {
  try {
    return await apiFetch<CacheStats>(`${CACHE}/stats`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/** Whether this server has the cache API and the user may read it: a 404 (an older server) or 403 is "no". Other errors are not an answer. */
export async function cacheAvailable(): Promise<boolean> {
  try {
    await apiFetch<CacheStats>(`${CACHE}/stats`);
    return true;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return false;
    throw error;
  }
}

export interface CacheKeyInfo {
  key: string;
  namespace?: string;
  bytes?: number;
  expiresAt?: string | null;
  tags?: string[];
  /** A per-token answer or a principal: it exists, its value is never shown. */
  private?: boolean;
}

export function getCacheKeys({ store, namespace, q, page, size }: { store?: string; namespace?: string; q?: string; page: number; size: number }): Promise<PagedAnswer<CacheKeyInfo>> {
  const query = storeQuery(new URLSearchParams({ page: String(page), size: String(size) }), store);
  if (namespace) query.set('namespace', namespace);
  if (q?.trim()) query.set('q', q.trim());
  return apiFetch<PagedAnswer<CacheKeyInfo>>(`${CACHE}/keys?${query}`);
}

/** A private entry: that it exists and its size, never its value. */
export interface CachePrivateEntry {
  private: true;
  key?: string;
  /** Older servers send `size`, newer ones `bytes` too. */
  size?: number;
  bytes?: number;
  expiresAt?: string | null;
  tags?: string[];
  /** Never sent (or empty): a private value is not shown. */
  value?: string;
}

export interface CacheEntry {
  key: string;
  bytes: number;
  expiresAt?: string | null;
  tags: string[];
  /** The JSON text, cut at 4,096 characters. */
  value: string;
  truncated?: boolean;
}

export const getCacheEntry = (key: string, store?: string) =>
  apiFetch<CacheEntry | CachePrivateEntry>(`${CACHE}/entry?${storeQuery(new URLSearchParams({ key }), store)}`);

export const isPrivateEntry = (entry: CacheEntry | CachePrivateEntry): entry is CachePrivateEntry => (entry as CachePrivateEntry).private === true;

/** Exactly one of a key, a tag, a namespace or everything. */
export type CacheClear = { key: string } | { tag: string } | { namespace: string } | { all: true } | { registered: string };
/** `store` omitted: the server's default (an older server has no stores and must not get the field). */
export const clearCache = (what: CacheClear, store?: string) =>
  apiFetch<{ deleted?: number; cleared?: boolean; copy?: string }>(`${CACHE}/clear`, { method: 'POST', body: JSON.stringify(store ? { ...what, store } : what) });
