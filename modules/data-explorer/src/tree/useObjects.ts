import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useClampPage, useConsole, useQueryPaging, useQueryParams } from '@qodalis/console-kit';
import {
  describeObject, listObjects,
  type ApiOutcome, type DataExplorerObjectDetails, type DataExplorerObjectsPage, type DataExplorerRefusalCode, type DataExplorerSource,
} from '../api';
import { capabilitiesOf } from '../capabilities';

/** Why a request did not give its data: the server's refusal code (when it was one) and its message. */
export interface Failure {
  message: string;
  code?: DataExplorerRefusalCode;
}

/** The failure of an outcome that is neither data nor an abort. */
export function failureOf(outcome: Exclude<ApiOutcome<unknown>, { kind: 'ok' } | { kind: 'cancelled' }>): Failure {
  return outcome.kind === 'refused' ? { message: outcome.message, code: outcome.code } : { message: outcome.message };
}

/** The cursors a list has used, oldest first: Previous goes back to one of them, Next adds the one the answer gave. */
export interface CursorState {
  key: string;
  stack: (string | undefined)[];
  index: number;
}
export const freshCursors = (key: string): CursorState => ({ key, stack: [undefined], index: 0 });

/**
 * The cursor stack of a list paged by cursor (the one implementation the object tree and the object tab share). `key`
 * names what the cursors belong to (source, search, sort, size): a new key starts again at the first page. Next needs the
 * next cursor of the answer on screen, and is not offered without one.
 */
export function useCursorStack(key: string) {
  const [cursors, setCursors] = useState<CursorState>(() => freshCursors(key));
  const current = cursors.key === key ? cursors : freshCursors(key);
  return {
    /** The cursor to ask with (undefined: the first page). */
    cursor: current.stack[current.index],
    /** The 1-based number of the page the cursors are at. */
    page: current.index + 1,
    hasPrevious: current.index > 0,
    hasNext: (nextCursor: string | undefined) => !!nextCursor,
    previous: () => current.index > 0 && setCursors({ ...current, index: current.index - 1 }),
    next: (nextCursor: string | undefined) => {
      if (!nextCursor) return;
      const used = current.stack[current.index + 1];
      const stack = used === nextCursor ? current.stack : [...current.stack.slice(0, current.index + 1), nextCursor];
      setCursors({ ...current, stack, index: current.index + 1 });
    },
  };
}

/** The URL parameter holding the object search (the paging has the prefix `objects`). */
export const OBJECTS_QUERY_PARAM = 'objectsq';

/**
 * The objects of a source, one page at a time from the server: `?objectsq=` (the server filters on it), `?objectspage=` and
 * `?objectssize=` for a source that pages by number, the cursors it passed for one that pages by cursor (Previous and
 * Next, no total). Which of the two a source does is told by its answer (a `total` means pages); until it answered, a
 * source whose `browse` is `cursor` is taken to be a cursor one. The source, the search and the size reset the cursors (the page, when the active tab moves to another source, resets
 * the page and the search in the URL).
 */
export function useObjects(source: DataExplorerSource) {
  const { fetch } = useConsole();
  const [params, setParams] = useQueryParams();
  const paging = useQueryPaging({ prefix: 'objects' });
  const q = params.get(OBJECTS_QUERY_PARAM) ?? '';
  const name = source.name;
  const guess = capabilitiesOf(source).browse === 'cursor' ? 'cursor' : 'page';
  const [learned, setLearned] = useState<{ source: string; mode: 'page' | 'cursor' } | null>(null);
  const mode = learned?.source === name ? learned.mode : guess;
  const learnedFor = useRef(new Set<string>());

  const stack = useCursorStack(`${name}\n${q}\n${paging.pageSize}`);
  const cursor = stack.cursor;

  const [nonce, setNonce] = useState(0);
  // The last answer and the request it answered; a request that has no answer yet is loading
  const [view, setView] = useState<{ key: string; source: string; page?: DataExplorerObjectsPage; failure?: Failure } | null>(null);

  const pageNumber = paging.page;
  const size = paging.pageSize;
  const requestKey = JSON.stringify([name, q, mode, pageNumber, size, cursor ?? '', nonce]);
  useEffect(() => {
    const controller = new AbortController();
    const request = mode === 'cursor'
      ? { q, size, ...(cursor ? { cursor } : {}) }
      : { q, page: pageNumber + 1, size };
    listObjects(fetch, name, request, controller.signal).then(outcome => {
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      if (outcome.kind !== 'ok') {
        setView({ key: requestKey, source: name, failure: failureOf(outcome) });
        return;
      }
      const answered = outcome.data.total === undefined ? 'cursor' : 'page';
      if (answered !== mode && !learnedFor.current.has(name)) {
        // The source pages the other way: ask again that way (once)
        learnedFor.current.add(name);
        setLearned({ source: name, mode: answered });
        return;
      }
      setView({ key: requestKey, source: name, page: outcome.data });
    }, () => {
      if (!controller.signal.aborted) setView({ key: requestKey, source: name, failure: { message: '' } });
    });
    return () => controller.abort();
  }, [fetch, name, q, mode, pageNumber, size, cursor, nonce, requestKey]);

  const shown = view?.source === name ? view : undefined;
  useClampPage(paging, mode === 'page' ? shown?.page?.total : undefined);

  // The setter of the query parameters belongs to the render that made it (it holds that render's URL): a callback that kept the
  // first one would write the URL the page had when it opened, and switch the source back
  const latestSetParams = useRef(setParams);
  useEffect(() => { latestSetParams.current = setParams; });
  const setQuery = useCallback((value: string) => {
    latestSetParams.current(prev => {
      const out = new URLSearchParams(prev);
      out.delete('objectspage');
      if (value) out.set(OBJECTS_QUERY_PARAM, value);
      else out.delete(OBJECTS_QUERY_PARAM);
      return out;
    });
  }, []);

  const nextCursor = shown?.page?.nextCursor;
  return {
    items: shown?.page?.items ?? [],
    total: shown?.page?.total,
    loaded: shown?.page !== undefined,
    loading: view?.key !== requestKey,
    failure: shown?.key === requestKey ? shown.failure : undefined,
    mode,
    q,
    setQuery,
    paging,
    retry: () => setNonce(n => n + 1),
    cursors: {
      page: stack.page,
      hasPrevious: stack.hasPrevious,
      hasNext: stack.hasNext(nextCursor),
      previous: stack.previous,
      next: () => stack.next(nextCursor),
    },
  };
}

/** What the session knows of one object's details. */
export type Description =
  | { status: 'loading' }
  | { status: 'ok'; details: DataExplorerObjectDetails }
  | { status: 'failed'; failure: Failure };

export interface Descriptions {
  get: (source: string, object: string) => Description | undefined;
  /** Loads the details unless they are loading or loaded (a failed load is tried again). */
  load: (source: string, object: string) => void;
  /** Loads them again after a failure. */
  retry: (source: string, object: string) => void;
  /** Forgets everything loaded (the page's Refresh). */
  clear: () => void;
}

/** The details of objects (`/objects/describe`), kept for the session so the tree and the side panel ask once. */
export function useDescriptions(): Descriptions {
  const { fetch } = useConsole();
  const cache = useRef(new Map<string, Description>());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const get = useCallback((source: string, object: string) => cache.current.get(`${source}\n${object}`), []);
  const load = useCallback((source: string, object: string) => {
    const key = `${source}\n${object}`;
    if (cache.current.get(key)?.status === 'loading' || cache.current.get(key)?.status === 'ok') return;
    cache.current.set(key, { status: 'loading' });
    bump();
    describeObject(fetch, source, object).then(outcome => {
      if (!mounted.current || outcome.kind === 'cancelled') return;
      cache.current.set(key, outcome.kind === 'ok' ? { status: 'ok', details: outcome.data } : { status: 'failed', failure: failureOf(outcome) });
      bump();
    });
  }, [fetch]);
  const clear = useCallback(() => {
    cache.current.clear();
    bump();
  }, []);
  return { get, load, retry: load, clear };
}
