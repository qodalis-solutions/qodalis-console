import { ApiError, pageOrSlice, type ExtensionApi, type PagedAnswer } from '@qodalis/console-kit';
import { matchesAuditText } from './auditInsights';
import type { AuditEntryDto } from './types';

/** The audit log's API, the same on the three servers. */
export const API = '/api/v1/qcli/audit';

export interface AuditQuery {
  event?: string;
  /** The user the events are about. */
  username?: string;
  /** The user who performed the actions. */
  actor?: string;
  /** Entries from this time on (ISO 8601; servers since 1.0.0-beta.19). */
  from?: string;
  /** Entries before this time. */
  to?: string;
  limit?: number;
  offset?: number;
}

/** The audit log, newest first (`audit:read`). */
export function getAudit(api: ExtensionApi, query: AuditQuery = {}): Promise<AuditEntryDto[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value).trim());
  }
  const qs = params.toString();
  return api.get<AuditEntryDto[]>(`${API}${qs ? `?${qs}` : ''}`);
}

export interface AuditPageQuery extends Omit<AuditQuery, 'limit' | 'offset'> {
  /** 1-based. */
  page: number;
  /** 1..100. */
  size: number;
  /** Text in the entry's event, users, target, details or values. */
  q?: string;
}

/** The most entries an old (unpaged) server answers at once. */
const UNPAGED_LIMIT = 1000;

/**
 * One page of the audit log, newest first, with the number of entries the filters match (`GET /audit?page=&size=&q=`).
 * A server that does not page yet answers a plain list (`limit` asks for the most it gives): the text search, the
 * time bounds and the page are applied here.
 */
export async function getAuditPage(api: ExtensionApi, query: AuditPageQuery): Promise<PagedAnswer<AuditEntryDto>> {
  const { page, size, q, from, to, ...exact } = query;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...exact, q, from, to, page, size, limit: UNPAGED_LIMIT })) {
    if (value !== undefined && value !== '') params.set(key, String(value).trim());
  }
  const answer = await api.get<unknown>(`${API}?${params}`);
  if (!Array.isArray(answer)) return pageOrSlice<AuditEntryDto>(answer, page, size, (a: { entries?: AuditEntryDto[] }) => a?.entries ?? []);
  const start = from ? Date.parse(from) : null;
  const end = to ? Date.parse(to) : null;
  const rows = (answer as AuditEntryDto[]).filter(e =>
    (start === null || e.timestamp >= start) && (end === null || e.timestamp < end) && (!q || matchesAuditText(e, q)));
  return pageOrSlice<AuditEntryDto>(rows, page, size);
}

/** The CSV export pages the filtered log in requests of `size` and stops at `cap` rows (a mutable object so tests can lower it). */
export const EXPORT = { size: 100, cap: 50_000 };

export interface AuditExportResult {
  entries: AuditEntryDto[];
  /** What the filters match; above `entries.length` when the export was capped. */
  total: number;
}

/**
 * Every entry of the filtered log, newest first, page by page (at most `EXPORT.cap`). `onProgress` gets the rows loaded
 * so far and the number to load; `cancelled` is checked between the pages.
 */
export async function getAllAuditEntries(
  api: ExtensionApi, query: Omit<AuditPageQuery, 'page' | 'size'>,
  onProgress: (done: number, total: number) => void, cancelled: () => boolean,
): Promise<AuditExportResult | null> {
  const entries: AuditEntryDto[] = [];
  let total = Infinity;
  for (let page = 1; entries.length < Math.min(total, EXPORT.cap); page++) {
    const answer = await getAuditPage(api, { ...query, page, size: EXPORT.size });
    if (cancelled()) return null;
    total = answer.total;
    entries.push(...answer.items);
    onProgress(Math.min(entries.length, EXPORT.cap), Math.min(total, EXPORT.cap));
    if (answer.items.length === 0) break;
  }
  return { entries: entries.slice(0, EXPORT.cap), total: Number.isFinite(total) ? total : entries.length };
}

export interface AuditStatsQuery {
  /** The range, ISO 8601: `from` inclusive, `to` exclusive. */
  from: string;
  to: string;
  /** Columns the range is cut into (1..200). */
  buckets: number;
  event?: string;
  username?: string;
  actor?: string;
  /** Text in the entry's event, users, target, details or values. */
  q?: string;
}

/** What `GET /audit/stats` answers: counted over the whole range in the store, not over a page of entries. */
export interface AuditStatsAnswer {
  total: number;
  /** `byEvent`: the column's events, most first (servers since the stats endpoint split its columns by event). */
  buckets: { start: string; end: string; count: number; byEvent?: { event: string; count: number }[] }[];
  byEvent: { event: string; count: number }[];
  /** Distinct actors (servers since the stats endpoint got them). */
  actors?: number;
  /** The most active actors, most first (top 20). */
  byActor?: { actor: string; count: number }[];
  /** Time (ms) of the oldest and the newest matching entry, null when none match (servers since the stats endpoint got them). */
  oldest?: number | null;
  newest?: number | null;
}

/**
 * Statistics of the filtered log over a range (`GET /audit/stats`), or null when the server does not have the
 * endpoint (404, 405, or an answer that is not statistics): the caller counts the newest entries itself.
 */
export async function getAuditStats(api: ExtensionApi, query: AuditStatsQuery): Promise<AuditStatsAnswer | null> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value).trim());
  }
  try {
    const answer = await api.get<Partial<AuditStatsAnswer> | null>(`${API}/stats?${params}`);
    if (!answer || typeof answer.total !== 'number' || !Array.isArray(answer.buckets) || !Array.isArray(answer.byEvent)) return null;
    return answer as AuditStatsAnswer;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}

/** A property bag as short `key=value` pairs (objects as JSON). */
export function formatProperties(properties: Record<string, unknown> | null | undefined): string[] {
  if (!properties) return [];
  return Object.entries(properties).map(([key, value]) =>
    `${key}=${value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)}`,
  );
}

/** Entries as CSV (RFC 4180), with a header row; properties as one JSON column. */
export function auditToCsv(entries: AuditEntryDto[]): string {
  const cell = (value: unknown): string => {
    const text = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ['timestamp', 'event', 'actor', 'username', 'target', 'details', 'remoteAddress', 'properties'];
  const rows = entries.map(e => [
    new Date(e.timestamp).toISOString(), e.event, e.actor, e.username, e.target, e.details, e.metadata?.remoteAddress,
    e.properties && Object.keys(e.properties).length ? e.properties : '',
  ].map(cell).join(','));
  return [header.join(','), ...rows].join('\r\n') + '\r\n';
}
