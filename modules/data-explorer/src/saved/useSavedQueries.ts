import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useConsole } from '@qodalis/console-kit';
import {
  createSavedQuery, deleteSavedQuery, getSavedQuery, listSavedQueries, updateSavedQuery,
  type ApiOutcome, type DataExplorerSource, type SavedOutcome, type SavedQueriesPage, type SavedQuery, type SavedQueryInput,
} from '../api';
import { capabilitiesOf } from '../capabilities';
import { useI18n } from '../i18n';
import { createLocalSaved, deleteLocalSaved, listLocalSaved, loadSaved, saveSaved, updateLocalSaved } from '../state/savedLocal';

export interface SavedListRequest {
  /** The active source: its queries, and those for any source of its language. */
  source: DataExplorerSource;
  q?: string;
  scope?: 'mine' | 'shared' | 'all';
  /** 1-based. */
  page?: number;
  size?: number;
}

/** One interface over the saved queries of the server and, when it has no store, of the browser. */
export interface SavedStore {
  /** Where the queries are kept: on the server (shared ones possible) or in this browser (private). */
  mode: 'server' | 'local';
  /** The caller may share and change shared queries (`manageSavedQueries`; never for the browser store). */
  canManage: boolean;
  /** Goes up with every change, so lists reload. */
  revision: number;
  list: (request: SavedListRequest, signal?: AbortSignal) => Promise<ApiOutcome<SavedQueriesPage>>;
  /** The saved query as the page last saw it (listed, created or changed here), with its version. */
  known: (id: string) => SavedQuery | undefined;
  /** Reads one saved query as it is now (a 404 is a `failed` outcome with `status: 404`). */
  get: (id: string) => Promise<ApiOutcome<SavedQuery>>;
  create: (input: SavedQueryInput, language: string) => Promise<SavedOutcome<SavedQuery>>;
  update: (id: string, input: SavedQueryInput & { version: number }) => Promise<SavedOutcome<SavedQuery>>;
  remove: (id: string) => Promise<SavedOutcome<undefined>>;
}

const makeId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The input that changes `saved` as `patch` says (the other fields stay), with the version it was read at. */
export function savedInput(saved: SavedQuery, patch: Partial<SavedQueryInput> = {}): SavedQueryInput & { version: number } {
  return {
    name: saved.name, description: saved.description, source: saved.source, query: saved.query, shared: saved.shared,
    ...(saved.parameters ? { parameters: saved.parameters } : {}),
    ...patch,
    version: saved.version,
  };
}

const gone = (message: string): { kind: 'failed'; message: string; status: number } => ({ kind: 'failed', message, status: 404 });

/**
 * The store the page uses: the server's when ANY source reports `savedQueries` (the store belongs to the server, not to a
 * source), else this browser's (private queries only, kept per user and server).
 */
export function useSavedQueries(sources: readonly DataExplorerSource[]): SavedStore {
  const { fetch, user, apiBase } = useConsole();
  const { t } = useI18n();
  const [revision, setRevision] = useState(0);
  const server = sources.some(s => capabilitiesOf(s).savedQueries);
  const canManage = server && sources.some(s => capabilitiesOf(s).manageSavedQueries);
  const who = useRef({ id: user.id, name: user.name, apiBase });
  useEffect(() => { who.current = { id: user.id, name: user.name, apiBase }; });
  const records = useRef(new Map<string, SavedQuery>());
  const known = useCallback((id: string) => records.current.get(id), []);
  const changed = useCallback(<T extends SavedOutcome<SavedQuery | undefined>>(outcome: T, removed?: string): T => {
    if (outcome.kind === 'ok') {
      if (removed) records.current.delete(removed);
      else if (outcome.data) records.current.set(outcome.data.id, outcome.data);
      setRevision(n => n + 1);
    }
    return outcome;
  }, []);
  const seen = useCallback(<T extends ApiOutcome<SavedQueriesPage>>(outcome: T): T => {
    if (outcome.kind === 'ok') for (const item of outcome.data.items) records.current.set(item.id, item);
    return outcome;
  }, []);

  return useMemo<SavedStore>(() => {
    if (server) {
      return {
        mode: 'server', canManage, revision, known,
        list: async (r, signal) => seen(await listSavedQueries(fetch, { source: r.source.name, q: r.q, scope: r.scope, page: r.page, size: r.size }, signal)),
        get: async (id) => {
          const outcome = await getSavedQuery(fetch, id);
          if (outcome.kind === 'ok') records.current.set(outcome.data.id, outcome.data);
          return outcome;
        },
        create: async (input) => changed(await createSavedQuery(fetch, input)),
        update: async (id, input) => changed(await updateSavedQuery(fetch, id, input)),
        remove: async (id) => changed(await deleteSavedQuery(fetch, id), id),
      };
    }
    const read = () => loadSaved(who.current.id, who.current.apiBase);
    const keep = (list: SavedQuery[]) => saveSaved(who.current.id, who.current.apiBase, list);
    /** The browser would not keep the list: nothing changed, and the person is told why (the form stays open with its text). */
    const notKept = () => ({ kind: 'failed' as const, message: t('saved.localSaveFailed'), status: 0 });
    return {
      mode: 'local', canManage: false, revision, known,
      list: async (r) => seen({ kind: 'ok' as const, data: listLocalSaved(read(), { source: r.source.name, language: r.source.language, q: r.q, page: r.page, size: r.size }) }),
      get: async (id) => {
        const found = read().find(x => x.id === id);
        return found ? { kind: 'ok' as const, data: found } : gone(t('saved.notFound'));
      },
      create: async (input, language) => {
        const made = createLocalSaved(read(), input, { id: makeId(), now: new Date().toISOString(), ownerId: who.current.id, ownerName: who.current.name, language });
        if (!keep(made.list)) return notKept();
        return changed({ kind: 'ok' as const, data: made.saved });
      },
      update: async (id, input) => {
        const old = read().find(s => s.id === id);
        if (!old) return gone(t('saved.notFound'));
        if (old.version !== input.version) return { kind: 'conflict' };
        const made = updateLocalSaved(read(), id, input, new Date().toISOString());
        if (!made) return gone(t('saved.notFound'));
        if (!keep(made.list)) return notKept();
        return changed({ kind: 'ok' as const, data: made.saved });
      },
      remove: async (id) => {
        const list = read();
        if (!list.some(s => s.id === id)) return gone(t('saved.notFound'));
        if (!keep(deleteLocalSaved(list, id))) return notKept();
        return changed({ kind: 'ok' as const, data: undefined }, id);
      },
    };
  }, [server, canManage, revision, fetch, changed, seen, known, t]);
}
