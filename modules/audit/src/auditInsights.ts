import type { AuditEntryDto } from './types';
import { isFailedEntry } from './auditEventDetails';

/** What kind of event an entry is, by its name: it picks the badge and the chart color. */
export type AuditKind = 'failure' | 'removal' | 'access' | 'other';
/** Bottom to top in the chart; the order of the legend. */
export const AUDIT_KINDS: readonly AuditKind[] = ['failure', 'removal', 'access', 'other'];

export function auditKind(event: string): AuditKind {
  if (/fail|denied|locked|revoked/i.test(event)) return 'failure';
  if (/delete|remove|disable|clear/i.test(event)) return 'removal';
  if (/create|add|login|open|approved/i.test(event)) return 'access';
  return 'other';
}

/** An entry's kind: its event's, except that a data query that failed is a failure. */
export function auditEntryKind(entry: Pick<AuditEntryDto, 'event' | 'metadata'>): AuditKind {
  return isFailedEntry(entry) ? 'failure' : auditKind(entry.event);
}

export const AUDIT_KIND_COLORS: Record<AuditKind, string> = {
  failure: 'var(--qcli-error)',
  removal: 'var(--qcli-warning)',
  access: 'var(--qcli-info)',
  other: 'var(--qcli-subtle)',
};

export type AuditRange = '24h' | '7d' | '30d' | 'all';
export const AUDIT_RANGES: readonly AuditRange[] = ['24h', '7d', '30d', 'all'];

const HOUR = 3_600_000;
const RANGE_SPEC: Record<Exclude<AuditRange, 'all'>, { span: number; buckets: number }> = {
  '24h': { span: 24 * HOUR, buckets: 24 },
  '7d': { span: 7 * 24 * HOUR, buckets: 28 },
  '30d': { span: 30 * 24 * HOUR, buckets: 30 },
};

/** Start of the range (ms), or null for all time. */
export function auditRangeStart(range: AuditRange, now: number): number | null {
  return range === 'all' ? null : now - RANGE_SPEC[range].span;
}

export interface AuditBucket {
  start: number;
  end: number;
  counts: Record<AuditKind, number>;
  total: number;
}

/**
 * Entries per column over the range, by kind. `all` spans the entries' own first to last time in 30 columns; the
 * last column always ends after `now` (or the newest entry).
 */
export function bucketAudit(entries: Pick<AuditEntryDto, 'timestamp' | 'event' | 'metadata'>[], range: AuditRange, now: number): AuditBucket[] {
  let start: number;
  let size: number;
  let count: number;
  if (range === 'all') {
    if (entries.length === 0) return [];
    const times = entries.map(e => e.timestamp);
    const first = Math.min(...times);
    const last = Math.max(...times);
    count = 30;
    size = Math.max(60_000, Math.ceil((last - first + 1) / count));
    start = first;
  } else {
    ({ buckets: count } = RANGE_SPEC[range]);
    size = RANGE_SPEC[range].span / count;
    const end = (Math.floor(now / size) + 1) * size;
    start = end - count * size;
  }
  const buckets: AuditBucket[] = Array.from({ length: count }, (_, i) => ({
    start: start + i * size,
    end: start + (i + 1) * size,
    counts: { failure: 0, removal: 0, access: 0, other: 0 },
    total: 0,
  }));
  for (const entry of entries) {
    const index = Math.floor((entry.timestamp - start) / size);
    if (index < 0 || index >= count) continue;
    buckets[index].counts[auditEntryKind(entry)]++;
    buckets[index].total++;
  }
  return buckets;
}

/** The most frequent values of a field, most first (then by name), blanks left out. */
export function topValues(entries: AuditEntryDto[], field: (entry: AuditEntryDto) => string | undefined, limit = 5): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const value = field(entry);
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .slice(0, limit);
}

/** Whether an entry contains the text (any case) in its event, users, target, details or values. */
export function matchesAuditText(entry: AuditEntryDto, text: string): boolean {
  const search = text.trim().toLowerCase();
  if (!search) return true;
  return [entry.event, entry.actor, entry.username, entry.target, entry.details, entry.metadata?.remoteAddress,
    entry.properties ? JSON.stringify(entry.properties) : undefined,
    // The query, source or terminal of data explorer and link entries
    entry.metadata ? JSON.stringify(entry.metadata) : undefined]
    .some(value => value?.toLowerCase().includes(search));
}

/**
 * Whether an `audit:recorded` event (the entry as the audit API returns it) belongs to the list the server filters
 * by event, actor and user. Compared without case: a needless reload is cheaper than a missed entry.
 */
export function matchesAuditFilters(
  entry: Record<string, unknown>,
  filters: { event: string; actor: string; user: string },
): boolean {
  const same = (value: unknown, wanted: string) => !wanted || (typeof value === 'string' && value.toLowerCase() === wanted.toLowerCase());
  return same(entry.event, filters.event) && same(entry.actor, filters.actor) && same(entry.username, filters.user);
}

/** A sign-in attempt (`login`, `login_failed`, `auth.signin`, ...); `logout` is not one. */
export const isSignIn = (event: string): boolean => /(^|[_.:-])(log_?in|sign_?in)([_.:-]|$)/i.test(event);

/** A change to the server's configuration, users, groups, roles, tokens or sessions (not a sign-in, not a data query). */
export const isChange = (event: string): boolean =>
  !isSignIn(event) && /create|update|delete|remove|change|revoke|save|disable|enable|clear|reset|add/i.test(event);

/** The numbers of the audit page's statistics cards. */
export interface AuditStats {
  events: number;
  /** Entries since local midnight. */
  today: number;
  /** Distinct users who performed the actions. */
  actors: number;
  topActor?: string;
  /** Successful sign-ins. */
  signIns: number;
  failedSignIns: number;
  changes: number;
  /** The most frequent change event. */
  topChange?: string;
}

/** Statistics over the entries the page shows: events (today), actors (the most active), sign-ins (failed), changes. */
export function auditStats(entries: AuditEntryDto[], now: number): AuditStats {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const signIns = entries.filter(e => isSignIn(e.event));
  const failed = signIns.filter(e => auditEntryKind(e) === 'failure').length;
  const changes = entries.filter(e => isChange(e.event));
  return {
    events: entries.length,
    today: entries.filter(e => e.timestamp >= midnight).length,
    actors: new Set(entries.map(e => e.actor).filter(Boolean)).size,
    topActor: topValues(entries, e => e.actor, 1)[0]?.value,
    signIns: signIns.length - failed,
    failedSignIns: failed,
    changes: changes.length,
    topChange: topValues(changes, e => e.event, 1)[0]?.value,
  };
}

/**
 * The columns of a fixed range as the server's statistics cut them: `from`/`to` (ms) and the column count, aligned to
 * whole column sizes so the columns keep their start while time passes (the picked column stays in the URL).
 */
export function auditBucketWindow(range: Exclude<AuditRange, 'all'>, now: number): { from: number; to: number; buckets: number } {
  const { span, buckets } = RANGE_SPEC[range];
  const size = span / buckets;
  const to = (Math.floor(now / size) + 1) * size;
  return { from: to - span, to, buckets };
}

/** The columns of `all` time: 30 equal ones from the oldest entry on, as {@link bucketAudit} cuts them. */
export function auditAllWindow(first: number, now: number): { from: number; to: number; buckets: number } {
  const buckets = 30;
  const size = Math.max(60_000, Math.ceil((now - first + 1) / buckets));
  return { from: first, to: first + size * buckets, buckets };
}

/** The statistics cards' figures that the events counted by name give: the same classification as {@link auditStats}. */
export function auditStatsOfEvents(byEvent: { event: string; count: number }[]): Pick<AuditStats, 'signIns' | 'failedSignIns' | 'changes' | 'topChange'> {
  let signIns = 0;
  let failedSignIns = 0;
  let changes = 0;
  let topChange: { event: string; count: number } | undefined;
  for (const { event, count } of byEvent) {
    if (isSignIn(event)) {
      if (auditKind(event) === 'failure') failedSignIns += count;
      else signIns += count;
    } else if (isChange(event)) {
      changes += count;
      if (!topChange || count > topChange.count || (count === topChange.count && event.localeCompare(topChange.event) < 0)) topChange = { event, count };
    }
  }
  return { signIns, failedSignIns, changes, topChange: topChange?.event };
}

/** A column's events counted by name, as kinds: what {@link bucketAudit} does per entry, here per event name. */
export function auditKindCounts(byEvent: { event: string; count: number }[]): Record<AuditKind, number> {
  const counts: Record<AuditKind, number> = { failure: 0, removal: 0, access: 0, other: 0 };
  for (const { event, count } of byEvent) counts[auditKind(event)] += count;
  return counts;
}
