import { pageOrSlice, type ExtensionApi, type PagedAnswer } from '@qodalis/console-kit';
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
