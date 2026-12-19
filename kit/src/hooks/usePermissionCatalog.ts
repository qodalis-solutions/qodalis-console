import { useEffect, useState } from 'react';
import { ApiError, createApi, useConsole, type ExtensionApi } from '../extension/defineExtension';

/** A permission the server, its plugins or the host application declare (`GET /api/v1/qcli/permissions`). */
export interface CliPermission {
  /** A concrete permission (`files:read`): lower case, no wildcard. */
  name: string;
  /** One line, as the server words it (not translated). */
  description: string;
  /** Heading the entry is listed under (`Files`, `Jobs`, …). */
  group: string;
  /** `cli`: the server's routes; `host`: the host application's own API (host tokens only). */
  surface: 'cli' | 'host';
}

/** The catalog's route: the permissions the signed-in user holds, or every entry with `all` (needs `users:read`). */
export const permissionCatalogPath = (all = false) => (all ? '/api/v1/qcli/permissions?all=true' : '/api/v1/qcli/permissions');

export interface PermissionCatalogResult {
  /** The server's permissions in its order (empty while loading or when the server has no catalog). */
  entries: CliPermission[];
  loading: boolean;
  /** The failure's text; null while loading, on success and when the server has no catalog (404). */
  error: string | null;
  /** False when the server does not list its permissions (404: no users plugin, or before 1.0.0-beta.29) or the request failed. */
  available: boolean;
}

type Settled = Omit<PermissionCatalogResult, 'loading'>;

const pending = new Map<string, Promise<Settled>>();
const settled = new Map<string, Settled>();

/** Forgets the fetched catalogs (tests, or after the server's permissions changed). */
export function resetPermissionCatalog(): void {
  pending.clear();
  settled.clear();
}

function load(key: string, api: ExtensionApi, all: boolean): Promise<Settled> {
  let promise = pending.get(key);
  if (!promise) {
    promise = api
      .get<CliPermission[]>(permissionCatalogPath(all), { quiet: true })
      .then((entries): Settled => ({ entries: Array.isArray(entries) ? entries : [], error: null, available: true }))
      .catch((e: unknown): Promise<Settled> | Settled => {
        // Without users:read the full catalog is refused: the permissions the user holds are the next best list
        if (all && e instanceof ApiError && e.status === 403) return load(key.replace(/\|all$/, '|held'), api, false);
        if (e instanceof ApiError && e.status === 404) return { entries: [], error: null, available: false };
        // A failure is not kept: the next mount asks again
        pending.delete(key);
        return { entries: [], error: e instanceof Error ? e.message : 'Failed to fetch', available: false };
      })
      .then(result => {
        if (pending.get(key) === promise) settled.set(key, result);
        return result;
      });
    pending.set(key, promise);
  }
  return promise;
}

/**
 * The server's permission catalog (`GET /api/v1/qcli/permissions`, users plugin), fetched once per page load and API
 * base. `all`: every entry instead of the ones the user holds (needs `users:read`; when it is refused, the held ones).
 * Inside an extension only.
 */
export function usePermissionCatalog({ all = false }: { all?: boolean } = {}): PermissionCatalogResult {
  const { fetch, apiBase } = useConsole();
  const key = `${apiBase}|${all ? 'all' : 'held'}`;
  const [state, setState] = useState<{ key: string; result: Settled } | null>(null);
  const current = settled.get(key) ?? (state?.key === key ? state.result : null);

  useEffect(() => {
    if (settled.has(key)) return;
    let active = true;
    void load(key, createApi(fetch), all).then(result => { if (active) setState({ key, result }); });
    return () => { active = false; };
  }, [key, fetch, all]);

  return current ? { ...current, loading: false } : { entries: [], loading: true, error: null, available: false };
}
