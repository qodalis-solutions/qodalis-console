// Test fixtures for the saved queries, history and shortcuts: a fake server with a saved-queries store, and a mount.
import { act, screen } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { DataExplorerCapabilities, DataExplorerSource, SavedQuery } from '../api';
import extension from '../index';
import { ALL, source } from '../tree/fixtures';

export const CAPS: DataExplorerCapabilities = { ...ALL, objects: false, describe: false, browse: false, count: false, cancel: 'database', parameters: true, savedQueries: true, manageSavedQueries: false };
export const MANAGE: DataExplorerCapabilities = { ...CAPS, manageSavedQueries: true };

export const PG = source('pg', { dialect: 'postgres', readOnly: false, kind: 'relational', capabilities: CAPS });
export const PG_MANAGE = { ...PG, capabilities: MANAGE };
/** A server without a store for saved queries. */
export const PG_LOCAL = source('pg', { dialect: 'postgres', readOnly: false, kind: 'relational', capabilities: { ...CAPS, savedQueries: false } });

export const saved = (id: string, name: string, over: Partial<SavedQuery> = {}): SavedQuery => ({
  id, name, description: '', source: 'pg', language: 'sql', query: `SELECT '${name}'`, shared: false, ownerId: '1', ownerName: 'root',
  createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', version: 1, ...over,
});

export interface Call { method: string; path: string; body?: Record<string, unknown> }

/** The saved queries a fake server holds, and the requests made to it. */
export interface FakeStore {
  items: SavedQuery[];
  calls: Call[];
  /** Runs before a PUT is answered (a test changes the stored query behind the page's back). */
  beforePut?: (id: string) => void;
  /** Answers a request instead of the store (a refusal, a failure); undefined: the store answers. */
  respond?: (method: string, id: string | undefined) => Response | undefined;
}

/** The saved-queries routes over `store`: list (source, q, scope, page, size), create, change with a version check, delete. */
export function savedRoutes(store: FakeStore, languageOf: (source: string) => string = () => 'sql') {
  return (url: URL, init?: RequestInit): Response | undefined => {
    const match = /\/saved-queries(?:\/([^/]+))?$/.exec(url.pathname);
    if (!match) return undefined;
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    store.calls.push({ method, path: url.pathname + url.search, ...(body ? { body } : {}) });
    const id = match[1] ? decodeURIComponent(match[1]) : undefined;
    const forced = store.respond?.(method, id);
    if (forced) return forced;
    if (method === 'GET' && !id) {
      const src = url.searchParams.get('source');
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const scope = url.searchParams.get('scope') ?? 'all';
      const page = Number(url.searchParams.get('page') ?? 1);
      const size = Number(url.searchParams.get('size') ?? 20);
      const language = src ? languageOf(src) : undefined;
      const matching = store.items
        .filter(s => !src || s.source === src || (s.source === null && s.language === language))
        .filter(s => scope === 'mine' ? s.ownerId === '1' : scope === 'shared' ? s.shared : s.ownerId === '1' || s.shared)
        .filter(s => !q || s.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name));
      return json({ items: matching.slice((page - 1) * size, page * size), total: matching.length });
    }
    if (method === 'GET' && id) {
      const found = store.items.find(s => s.id === id);
      return found ? json(found) : json({ error: 'not found' }, 404);
    }
    if (method === 'POST' && !id) {
      const made = saved(`s${store.items.length + 1}-${Math.random().toString(36).slice(2, 6)}`, String(body?.name), {
        description: String(body?.description ?? ''), source: (body?.source as string | null) ?? null, query: String(body?.query),
        shared: body?.shared === true, ...(body?.parameters ? { parameters: body.parameters as Record<string, unknown> } : {}),
      });
      store.items.push(made);
      return json(made, 201);
    }
    const current = store.items.find(s => s.id === id);
    if (method === 'PUT' && id) {
      store.beforePut?.(id);
      const now = store.items.find(s => s.id === id);
      if (!now) return json({ error: 'not found' }, 404);
      if (body?.version !== now.version) return json({ error: 'version' }, 409);
      Object.assign(now, { name: body.name, description: body.description ?? '', source: body.source ?? null, query: body.query, shared: body.shared === true, version: now.version + 1 });
      if (!body.parameters) delete now.parameters;
      else now.parameters = body.parameters as Record<string, unknown>;
      return json(now);
    }
    if (method === 'DELETE' && id) {
      if (!current) return json({ error: 'not found' }, 404);
      store.items = store.items.filter(s => s.id !== id);
      return new Response(null, { status: 204 });
    }
    return json({ error: 'not found' }, 404);
  };
}

export interface MountOptions {
  sources?: DataExplorerSource[];
  store?: FakeStore;
  path?: string;
  /** Answers the other routes (`/execute`, `/explain`, ...), by the path's suffix. */
  routes?: Record<string, (body: Record<string, unknown>, init?: RequestInit) => Response | Promise<Response>>;
  permissions?: string[];
}

export const rows = (query: string) => json({ success: true, source: 'pg', executionTime: 1, columns: ['q'], rows: [[query]], rowCount: 1, truncated: false, error: null });

/** Mounts the page against a fake server with the saved-queries routes; the tab strip is shown when this returns. */
export async function mountPage(options: MountOptions = {}) {
  const sources = options.sources ?? [PG];
  const store = options.store ?? { items: [], calls: [] };
  const handle = savedRoutes(store, name => sources.find(s => s.name === name)?.language ?? 'sql');
  const state = fakeConsole('data-explorer', {
    path: options.path ?? '/',
    permissions: options.permissions,
    server: (p, init) => {
      const url = new URL(p, 'http://server');
      if (url.pathname.endsWith('/data-explorer/sources')) return json(sources);
      const answered = handle(url, init);
      if (answered) return answered;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      for (const [suffix, route] of Object.entries(options.routes ?? {})) if (url.pathname.endsWith(suffix)) return route(body, init);
      if (url.pathname.endsWith('/data-explorer/execute')) return rows(String(body.query));
      if (url.pathname.endsWith('/data-explorer/cancel')) return new Response(null, { status: 204 });
      return json({ error: 'not found' }, 404);
    },
  });
  const unmount = await mountExtension(extension, state.context);
  await screen.findByRole('tablist', { name: 'Query tabs' });
  return { state, store, unmount, requests: (suffix: string) => state.state.requests.filter(r => new URL(r.path, 'http://server').pathname.endsWith(suffix)) };
}

export const flush = (ms = 0) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
