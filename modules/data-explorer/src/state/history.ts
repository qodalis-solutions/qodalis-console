import { isRecord, readJson, STORAGE_PREFIX, writeJson } from './storage';

export type HistoryOutcome = 'ok' | 'failed' | 'refused' | 'cancelled';

export type HistoryEntry = {
  id: string;
  source: string;
  text: string;
  /** ISO 8601. */
  at: string;
  durationMs: number;
  rows: number;
  outcome: HistoryOutcome;
  /** The text was cut at `HISTORY_TEXT_LIMIT` characters (and ends with `HISTORY_TRUNCATED_MARK`): it must not be run again. */
  truncated?: true;
};

export const HISTORY_LIMIT = 200;
/** The most characters of a query the history keeps per entry. */
export const HISTORY_TEXT_LIMIT = 20_000;
/** What a cut text ends with. */
export const HISTORY_TRUNCATED_MARK = '\n… [truncated]';
/** About how much storage the whole history (every source of a user and server) may take, in characters of its JSON. */
export const HISTORY_BYTES = 1_000_000;
/** What one source's list may always keep, however much the other sources take. */
const HISTORY_MIN_BYTES = 100_000;

/** The entry with a text over the limit cut and marked. */
export function clampEntry(entry: HistoryEntry): HistoryEntry {
  if (entry.text.length <= HISTORY_TEXT_LIMIT) return entry;
  return { ...entry, text: entry.text.slice(0, HISTORY_TEXT_LIMIT) + HISTORY_TRUNCATED_MARK, truncated: true };
}

/** The list, newest first, cut to the entries that fit `budget` characters of JSON (the oldest go; the newest always stays). */
export function fitHistory(list: readonly HistoryEntry[], budget: number): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  let size = 2;
  for (const entry of list) {
    size += JSON.stringify(entry).length + 1;
    if (out.length > 0 && size > budget) break;
    out.push(entry);
  }
  return out;
}

/** The list with the entry first (its text cut when long); the entry just before it with the same text is dropped; the last 200 are kept. */
export function addHistory(list: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const next = clampEntry(entry);
  const rest = list.length && list[0].text === next.text ? list.slice(1) : list;
  return [next, ...rest].slice(0, HISTORY_LIMIT);
}

/** The entries whose text holds `q` (case-insensitive); all of them for an empty `q`. */
export function searchHistory(list: readonly HistoryEntry[], q: string): HistoryEntry[] {
  const needle = q.trim().toLowerCase();
  return needle ? list.filter((e) => e.text.toLowerCase().includes(needle)) : [...list];
}

const key = (userId: string, server: string, source: string) => `${STORAGE_PREFIX}history.${server}.${userId}.${source}`;

const OUTCOMES: readonly HistoryOutcome[] = ['ok', 'failed', 'refused', 'cancelled'];

function validEntry(value: unknown): HistoryEntry | undefined {
  if (!isRecord(value)) return undefined;
  const { id, source, text, at, durationMs, rows, outcome } = value;
  if (typeof id !== 'string' || typeof source !== 'string' || typeof text !== 'string' || typeof at !== 'string') return undefined;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || typeof rows !== 'number' || !Number.isFinite(rows)) return undefined;
  if (!OUTCOMES.includes(outcome as HistoryOutcome)) return undefined;
  return { id, source, text, at, durationMs, rows, outcome: outcome as HistoryOutcome, ...(value.truncated === true ? { truncated: true as const } : {}) };
}

/** The history kept for this user, server and source (newest first); empty when there is none or it is unreadable. */
export function loadHistory(userId: string, server: string, source: string): HistoryEntry[] {
  const stored = readJson(key(userId, server, source));
  if (!Array.isArray(stored)) return [];
  return stored.map(validEntry).filter((e): e is HistoryEntry => !!e).slice(0, HISTORY_LIMIT);
}

const listeners = new Set<() => void>();

/** `listener` is called after every `saveHistory` (a run added an entry, the list was cleared); returns the unsubscribe. */
export function onHistoryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const fullListeners = new Set<() => void>();

/** `listener` is called when the browser would not keep the history even after the oldest entries went; returns the unsubscribe. */
export function onHistoryStorageFull(listener: () => void): () => void {
  fullListeners.add(listener);
  return () => void fullListeners.delete(listener);
}

const prefixOf = (userId: string, server: string) => `${STORAGE_PREFIX}history.${server}.${userId}.`;

/** The characters the other sources' history of this user and server take. */
function takenByOthers(userId: string, server: string, source: string): number {
  let total = 0;
  try {
    const own = key(userId, server, source);
    const prefix = prefixOf(userId, server);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix) && k !== own) total += (localStorage.getItem(k) ?? '').length;
    }
  } catch {
    // storage unavailable: nothing is counted
  }
  return total;
}

/**
 * Keeps the history (an empty list clears it) and tells the lists that show it; never throws. The list is cut to what the
 * whole history may take (`HISTORY_BYTES`, oldest first); a write the browser refuses is tried again with half the entries,
 * and when it still fails the listeners of `onHistoryStorageFull` are told. False when it was not kept.
 */
export function saveHistory(userId: string, server: string, source: string, list: readonly HistoryEntry[]): boolean {
  const budget = Math.max(HISTORY_MIN_BYTES, HISTORY_BYTES - takenByOthers(userId, server, source));
  let next = fitHistory(list.slice(0, HISTORY_LIMIT), budget);
  let kept = writeJson(key(userId, server, source), next);
  for (let tries = 0; !kept && next.length > 1 && tries < 6; tries++) {
    next = next.slice(0, Math.ceil(next.length / 2));
    kept = writeJson(key(userId, server, source), next);
  }
  listeners.forEach((listener) => listener());
  if (!kept) fullListeners.forEach((listener) => listener());
  return kept;
}

/** Removes the history of every source of this user and server (frees storage); returns how many sources had one. */
export function clearAllHistory(userId: string, server: string): number {
  let removed = 0;
  try {
    const prefix = prefixOf(userId, server);
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    for (const k of keys) {
      localStorage.removeItem(k);
      removed++;
    }
  } catch {
    // storage unavailable
  }
  listeners.forEach((listener) => listener());
  return removed;
}
