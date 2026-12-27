import type { SavedQuery, SavedQueryInput } from '../api';
import { isRecord, readJson, STORAGE_PREFIX, writeJson } from './storage';

/** Who and when a local saved query is made by: passed in, so these functions stay pure. */
export interface SavedMeta {
  id: string;
  /** ISO 8601. */
  now: string;
  ownerId: string;
  ownerName: string;
  /** The query language of the source (a query for any source keeps it). */
  language: string;
}

/** Saved queries kept in the browser (a server without a store): always private, `shared: false`. */
export function createLocalSaved(list: readonly SavedQuery[], input: SavedQueryInput, meta: SavedMeta): { list: SavedQuery[]; saved: SavedQuery } {
  const saved: SavedQuery = {
    id: meta.id,
    name: input.name,
    description: input.description ?? '',
    source: input.source ?? null,
    language: meta.language,
    query: input.query,
    ...(input.parameters ? { parameters: input.parameters } : {}),
    shared: false,
    ownerId: meta.ownerId,
    ownerName: meta.ownerName,
    createdAt: meta.now,
    updatedAt: meta.now,
    version: 1,
  };
  return { list: [saved, ...list], saved };
}

/** The list with the saved query changed (its version up by one); undefined for an unknown id. */
export function updateLocalSaved(list: readonly SavedQuery[], id: string, input: SavedQueryInput, now: string): { list: SavedQuery[]; saved: SavedQuery } | undefined {
  const old = list.find((s) => s.id === id);
  if (!old) return undefined;
  const saved: SavedQuery = {
    id: old.id,
    language: old.language,
    ownerId: old.ownerId,
    ownerName: old.ownerName,
    createdAt: old.createdAt,
    name: input.name,
    description: input.description ?? '',
    source: input.source ?? null,
    query: input.query,
    ...(input.parameters ? { parameters: input.parameters } : {}),
    shared: false,
    updatedAt: now,
    version: old.version + 1,
  };
  return { list: list.map((s) => (s.id === id ? saved : s)), saved };
}

export function deleteLocalSaved(list: readonly SavedQuery[], id: string): SavedQuery[] {
  return list.filter((s) => s.id !== id);
}

export interface LocalSavedQuery {
  /** Queries of this source, and queries for any source of its `language`. */
  source?: string;
  language?: string;
  q?: string;
  /** 1-based. */
  page?: number;
  size?: number;
}

/** A page of the list by name: the queries of the source (or for any source of the language), matching `q` on name, description and text. */
export function listLocalSaved(list: readonly SavedQuery[], query: LocalSavedQuery = {}): { items: SavedQuery[]; total: number } {
  const needle = query.q?.trim().toLowerCase() ?? '';
  const matching = list
    .filter((s) => !query.source || s.source === query.source || (s.source === null && (!query.language || s.language === query.language)))
    .filter((s) => !needle || [s.name, s.description, s.query].some((t) => t.toLowerCase().includes(needle)))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  if (!query.size) return { items: matching, total: matching.length };
  const page = Math.max(1, query.page ?? 1);
  return { items: matching.slice((page - 1) * query.size, page * query.size), total: matching.length };
}

const key = (userId: string, server: string) => `${STORAGE_PREFIX}saved.${server}.${userId}`;

function validSaved(value: unknown): SavedQuery | undefined {
  if (!isRecord(value)) return undefined;
  const v = value;
  const strings = ['id', 'name', 'description', 'language', 'query', 'ownerId', 'ownerName', 'createdAt', 'updatedAt'] as const;
  if (strings.some((k) => typeof v[k] !== 'string')) return undefined;
  if (v.source !== null && typeof v.source !== 'string') return undefined;
  if (typeof v.version !== 'number' || !Number.isFinite(v.version)) return undefined;
  if (v.parameters !== undefined && !isRecord(v.parameters)) return undefined;
  return { ...(v as unknown as SavedQuery), shared: false };
}

/** The saved queries kept in this browser for this user and server; empty when none or unreadable. */
export function loadSaved(userId: string, server: string): SavedQuery[] {
  const stored = readJson(key(userId, server));
  return Array.isArray(stored) ? stored.map(validSaved).filter((s): s is SavedQuery => !!s) : [];
}

/** Keeps the list; never throws. False when the browser would not keep it (storage full or blocked). */
export function saveSaved(userId: string, server: string, list: readonly SavedQuery[]): boolean {
  return writeJson(key(userId, server), list);
}
