import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BlockNode, PageDocument } from '@qodalis/site-engine';
import { useApi } from '@qodalis/console-kit';
import { getSampleRows, type DataRow } from '../api';

/** How many rows of a collection the preview asks for (the server answers at most 50). */
export const SAMPLE_LIMIT = 20;

/** The collections a page shows: the ones named by its data lists, and the collection of an item page. In document order, once each. */
export function collectionsUsed(doc: PageDocument, page: { kind: 'page' | 'item'; itemCollection: string | null }): string[] {
  const ids: string[] = [];
  const add = (id: unknown) => {
    if (typeof id === 'string' && id !== '' && !ids.includes(id)) ids.push(id);
  };
  if (page.kind === 'item') add(page.itemCollection);
  const walk = (blocks: readonly BlockNode[] | undefined) => {
    for (const block of blocks ?? []) {
      if (block.type === 'data-list') add(block.settings?.collection);
      walk(block.children);
    }
  };
  walk(doc.blocks);
  return ids;
}

export type SampleStatus = 'loading' | 'ready' | 'failed';
export interface SampleEntry {
  status: SampleStatus;
  rows: DataRow[];
  keyField: string | null;
  /** Rows were loaded (now or by an earlier load that this one refreshes). */
  loaded: boolean;
  error?: unknown;
}

/** `rows` with the one at `index` first (the engine shows an item page with the first row); the others keep their order. */
export function rowFirst(rows: readonly DataRow[], index: number): DataRow[] {
  if (index <= 0 || index >= rows.length) return [...rows];
  return [rows[index], ...rows.slice(0, index), ...rows.slice(index + 1)];
}

/**
 * What the preview is given: the loaded rows by collection id (a collection that is loading for the first time, failed or is
 * not asked for has no entry, so the engine writes its own "not available" text), the item page's collection with the chosen
 * row first.
 */
export function previewData(entries: Readonly<Record<string, SampleEntry>>, ids: readonly string[], itemCollection: string | null, rowIndex: number): Record<string, DataRow[]> {
  const data: Record<string, DataRow[]> = {};
  for (const id of ids) {
    const entry = entries[id];
    if (!entry?.loaded) continue;
    data[id] = id === itemCollection ? rowFirst(entry.rows, rowIndex) : entry.rows;
  }
  return data;
}

export interface SampleRows {
  entries: Readonly<Record<string, SampleEntry>>;
  /** Some collection is being loaded. */
  loading: boolean;
  /** The collections whose rows could not be loaded. */
  failed: string[];
  /** Loads every collection again (the rows on screen stay until the new ones come). */
  refresh: () => void;
}

/**
 * The sample rows (`POST /data/rows`, 20 each) of the collections a page uses, loaded once per editor session and kept: a collection
 * is fetched when the page starts to use it, and again only on `refresh`. A source that fails or a collection the site may not
 * use is `failed` (no entry in the preview data).
 */
export function useSampleRows(siteId: string, collections: readonly string[]): SampleRows {
  const api = useApi();
  const [entries, setEntries] = useState<Record<string, SampleEntry>>({});
  const asked = useRef(new Set<string>());
  const generation = useRef(0);
  const wanted = useRef(collections);
  const key = collections.join('\n');
  useEffect(() => {
    wanted.current = collections;
  });

  const load = useCallback((ids: readonly string[]) => {
    const gen = generation.current;
    for (const id of ids) {
      asked.current.add(id);
      setEntries(prev => ({ ...prev, [id]: { status: 'loading', rows: prev[id]?.rows ?? [], keyField: prev[id]?.keyField ?? null, loaded: prev[id]?.loaded ?? false } }));
      getSampleRows(api, siteId, id, SAMPLE_LIMIT).then(
        result => {
          if (gen === generation.current) setEntries(prev => ({ ...prev, [id]: { status: 'ready', rows: result.rows, keyField: result.keyField, loaded: true } }));
        },
        error => {
          if (gen === generation.current) setEntries(prev => ({ ...prev, [id]: { status: 'failed', rows: [], keyField: null, loaded: false, error } }));
        },
      );
    }
  }, [api, siteId]);

  useEffect(() => {
    const missing = key === '' ? [] : key.split('\n').filter(id => !asked.current.has(id));
    if (missing.length > 0) load(missing);
  }, [key, load]);

  const refresh = useCallback(() => {
    generation.current += 1;
    asked.current = new Set();
    load(wanted.current);
  }, [load]);

  const loading = collections.some(id => entries[id]?.status === 'loading' || (entries[id] === undefined && key !== ''));
  const failed = useMemo(() => collections.filter(id => entries[id]?.status === 'failed'), [collections, entries]);
  return { entries, loading, failed, refresh };
}
