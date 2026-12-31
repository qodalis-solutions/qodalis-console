import { useCallback, useEffect, useState } from 'react';
import { useApi, useConsole } from '@qodalis/console-kit';
import { getAllTexts, type SiteText } from '../textsApi';
import { getAllDataCollections, getAllForms, getAllMedia, getAllPages, getAllParts, type DataCollection, type Form, type Media, type PageSummary, type PartSummary } from '../api';

/** What the pickers list: every media file, page and form of one site, and the collections it may use. */
export interface SiteData {
  media: Media[];
  pages: PageSummary[];
  forms: Form[];
  /** The collections the site may use (the server's `allowed` ones). */
  collections: DataCollection[];
  /** The site's header parts and footer parts (the page settings' and the site settings' Header and Footer choices). */
  headerParts: PartSummary[];
  footerParts: PartSummary[];
  /** The saved blocks and the shared blocks (the block library's Saved group) and the page templates (a new page can start from one). */
  snippetParts: PartSummary[];
  sharedParts: PartSummary[];
  templateParts: PartSummary[];
  /** The site's named texts (any text field can show one). */
  texts: SiteText[];
}
export type SiteDataKind = keyof SiteData;
const KINDS: SiteDataKind[] = ['media', 'pages', 'forms', 'collections', 'headerParts', 'footerParts', 'snippetParts', 'sharedParts', 'templateParts', 'texts'];

/** How long a loaded list is reused before the next picker asks again. */
export const TTL_MS = 10_000;

interface Entry {
  /** The Console's `fetch` the list was loaded with (a list is never shared between two consoles). */
  owner: unknown;
  at: number;
  data?: unknown;
  promise?: Promise<unknown>;
}

const cache = new Map<string, Entry>();
const listeners = new Set<(siteId: string, kind: SiteDataKind) => void>();
const key = (kind: SiteDataKind, siteId: string) => `${kind}:${siteId}`;

/**
 * Forgets the cached list(s) of a site (all three, or `kind`) and tells every mounted picker to load it again.
 * Call it after an upload, a delete or a save that changes what the pickers list.
 */
export function invalidateSiteData(siteId: string, kind?: SiteDataKind): void {
  for (const k of kind ? [kind] : KINDS) {
    cache.delete(key(k, siteId));
    listeners.forEach(listener => listener(siteId, k));
  }
}

/** Calls `fn` whenever something that feeds a site's pages was saved through a screen that tells the pickers (a media upload, a part, a form, a text...). Returns the unsubscribe. */
export function onSiteDataChange(fn: (siteId: string, kind: SiteDataKind) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

type Loader<K extends SiteDataKind> = () => Promise<SiteData[K]>;

/** The cached list, or the request already in flight, or a new request. */
function load<K extends SiteDataKind>(kind: K, siteId: string, owner: unknown, loader: Loader<K>, now = Date.now()): Promise<SiteData[K]> {
  const k = key(kind, siteId);
  const hit = cache.get(k);
  if (hit && hit.owner === owner) {
    if (hit.promise) return hit.promise as Promise<SiteData[K]>;
    if (now - hit.at < TTL_MS) return Promise.resolve(hit.data as SiteData[K]);
  }
  const entry: Entry = { owner, at: now };
  entry.promise = loader().then(
    data => {
      if (cache.get(k) === entry) {
        entry.data = data;
        entry.at = Date.now();
        entry.promise = undefined;
      }
      return data;
    },
    error => {
      if (cache.get(k) === entry) cache.delete(k);
      throw error;
    },
  );
  cache.set(k, entry);
  return entry.promise as Promise<SiteData[K]>;
}

export interface SiteDataState<K extends SiteDataKind> {
  data: SiteData[K] | null;
  error: unknown;
  loading: boolean;
  /** Loads the list again, bypassing the cache. */
  refresh: () => void;
}

interface Settled<K extends SiteDataKind> {
  /** `<kind>:<site>`: what the data is of. */
  base: string;
  /** `base` and the reload count: the load that produced it. */
  key: string;
  data: SiteData[K] | null;
  error: unknown;
}

/** Every media file, page, form, header part, footer part or allowed collection of the site, shared between the pickers on screen (10 s cache, one request at a time). */
export function useSiteData<K extends SiteDataKind>(kind: K, siteId: string): SiteDataState<K> {
  const api = useApi();
  const { fetch } = useConsole();
  const [settled, setSettled] = useState<Settled<K> | null>(null);
  const [tick, setTick] = useState(0);
  const base = key(kind, siteId);
  const current = `${base}:${tick}`;

  useEffect(() => {
    const again = (id: string, k: SiteDataKind) => {
      if (id === siteId && k === kind) setTick(n => n + 1);
    };
    listeners.add(again);
    return () => void listeners.delete(again);
  }, [kind, siteId]);

  useEffect(() => {
    let live = true;
    const loaders: { [P in SiteDataKind]: Loader<P> } = {
      media: () => getAllMedia(api, siteId),
      pages: () => getAllPages(api, siteId),
      forms: () => getAllForms(api, siteId),
      collections: async () => (await getAllDataCollections(api, siteId)).filter(c => c.allowed),
      headerParts: () => getAllParts(api, siteId, 'header'),
      footerParts: () => getAllParts(api, siteId, 'footer'),
      snippetParts: () => getAllParts(api, siteId, 'snippet'),
      sharedParts: () => getAllParts(api, siteId, 'shared'),
      templateParts: () => getAllParts(api, siteId, 'template'),
      texts: () => getAllTexts(api, siteId),
    };
    const loader = loaders[kind] as Loader<K>;
    load(kind, siteId, fetch, loader).then(
      data => live && setSettled({ base, key: current, data, error: null }),
      error => live && setSettled(prev => ({ base, key: current, data: prev?.base === base ? prev.data : null, error })),
    );
    return () => {
      live = false;
    };
    // `api` is made from `fetch`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, siteId, fetch, tick]);

  const refresh = useCallback(() => invalidateSiteData(siteId, kind), [siteId, kind]);
  // The data of another site or kind is never shown; the data of an older load stays on screen while the new one comes (loading)
  const own = settled?.base === base ? settled : null;
  return { data: own?.data ?? null, error: own?.error ?? null, loading: own?.key !== current, refresh };
}
