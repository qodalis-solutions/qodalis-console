import { canOpen, nextQueryTitle, tabsReducer, type TabsAction, type TabsState } from './state/tabs';

/** The source in the extension's path (`/?source=demo`), if any. */
export function sourceOf(path: string): string | null {
  const query = path.split('#')[0].split('?')[1] ?? '';
  return new URLSearchParams(query).get('source');
}

/** The page's own URL parameters (the legacy panels use `schemapage`, `schemaq` and `rowspage` besides). */
export const TAB_PARAM = 'tab';
export const SOURCE_PARAM = 'source';
export const QUERY_PARAM = 'query';
export const OBJECT_PARAM = 'object';

/** What a link asks of the page: a tab to show, a source to show, an object to open, a text to open in a new tab. */
export interface UrlIntent {
  tab?: string;
  source?: string;
  object?: string;
  query?: string;
}

/** The intent in the URL's parameters (read once, when the page opens). */
export function intentOf(params: URLSearchParams): UrlIntent {
  const out: UrlIntent = {};
  for (const [field, name] of [['tab', TAB_PARAM], ['source', SOURCE_PARAM], ['object', OBJECT_PARAM], ['query', QUERY_PARAM]] as const) {
    const value = params.get(name);
    if (value) out[field] = value;
  }
  return out;
}

/** Something the link asked for that does not exist; the page tells the person once. */
export type UrlNotice = { kind: 'source'; name: string };

export interface AppliedIntent {
  state: TabsState;
  notices: UrlNotice[];
  /** `?source=&object=`: the object is resolved against the server's list (it is not known yet), then opened. */
  object?: { source: string; name: string };
}

/**
 * Applies an intent to the stored tabs, once. A text opens in a new tab of its source (it is not run); a tab id shows that
 * tab; a source shows its first tab (a new one when it has none). A source the server does not have is dropped with a
 * notice, and so is what depended on it. An object is handed back to be resolved. A tab id that is no longer there is
 * ignored: the source (when the link has one) decides.
 */
export function applyIntent(
  state: TabsState,
  intent: UrlIntent,
  env: { sources: readonly string[]; id: string; title: (n: number) => string; clock?: () => string },
): AppliedIntent {
  const notices: UrlNotice[] = [];
  const known = intent.source !== undefined && env.sources.includes(intent.source);
  if (intent.source !== undefined && !known) notices.push({ kind: 'source', name: intent.source });
  const source = known ? intent.source : undefined;
  const run = (action: TabsAction, from: TabsState) => tabsReducer(from, action, env.clock);
  let next = state;
  if (source && intent.query && canOpen(next)) {
    next = run({ type: 'open', id: env.id, title: nextQueryTitle(next.tabs, env.title), source, text: intent.query }, next);
  } else if (intent.tab && next.tabs.some(t => t.id === intent.tab)) {
    next = run({ type: 'activate', id: intent.tab }, next);
  } else if (source && !intent.object) {
    const active = next.tabs.find(t => t.id === next.active);
    const first = next.tabs.find(t => t.source === source);
    if (active?.source === source) next = state;
    else if (first) next = run({ type: 'activate', id: first.id }, next);
    else if (canOpen(next)) next = run({ type: 'open', id: env.id, title: nextQueryTitle(next.tabs, env.title), source }, next);
  }
  return { state: next, notices, ...(source && intent.object ? { object: { source, name: intent.object } } : {}) };
}

/** A new tab id. */
export function newTabId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The URL's own parameters that belong to one tab (`rows-<tab>-page`, `browse-<tab>-size`, ...). */
const TAB_PAGING = /^(?:rows|browse|access)-(.+)-(?:page|size|q)$/;

/**
 * The URL as the state says it should be: the active tab and its source; no leftover `query` or `object` (they were an
 * intent, read once); the object list back on its first page when the source changed; the paging parameters of tabs that
 * are gone dropped. Returns `prev` itself when nothing changes.
 */
export function urlFor(prev: URLSearchParams, active: { id: string; source: string }, tabIds: readonly string[]): URLSearchParams {
  const out = new URLSearchParams(prev);
  const before = prev.get(SOURCE_PARAM);
  if (before !== null && before !== active.source) {
    out.delete('objectspage');
    out.delete('objectsq');
  }
  out.set(SOURCE_PARAM, active.source);
  out.set(TAB_PARAM, active.id);
  out.delete(QUERY_PARAM);
  out.delete(OBJECT_PARAM);
  for (const name of [...out.keys()]) {
    const owner = TAB_PAGING.exec(name)?.[1];
    if (owner !== undefined && !tabIds.includes(owner)) out.delete(name);
  }
  return out.toString() === prev.toString() ? prev : out;
}
