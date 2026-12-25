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
}

export const getCacheStats = () => apiFetch<CacheStats>(`${CACHE}/stats`);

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
}

export function getCacheKeys({ namespace, q, page, size }: { namespace?: string; q?: string; page: number; size: number }): Promise<PagedAnswer<CacheKeyInfo>> {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (namespace) query.set('namespace', namespace);
  if (q?.trim()) query.set('q', q.trim());
  return apiFetch<PagedAnswer<CacheKeyInfo>>(`${CACHE}/keys?${query}`);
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

export const getCacheEntry = (key: string) => apiFetch<CacheEntry>(`${CACHE}/entry?${new URLSearchParams({ key })}`);

/** Exactly one of a key, a tag, a namespace or everything. */
export type CacheClear = { key: string } | { tag: string } | { namespace: string } | { all: true };
export const clearCache = (what: CacheClear) => apiFetch<{ deleted: number }>(`${CACHE}/clear`, { method: 'POST', body: JSON.stringify(what) });
