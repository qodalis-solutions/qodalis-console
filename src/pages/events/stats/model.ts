import type { ReportChartData } from '@qodalis/console-kit';
import type { StatsPoint, SubscriberStatsRow } from '../../../api/events';

/** Pure shaping of the numbers of the Events overview and of the type and subscriber pages (no React, no texts). */

// --- range and refresh

export const RANGES = [
  { id: '10m', seconds: 600, step: 10 },
  { id: '1h', seconds: 3600, step: 10 },
  { id: '24h', seconds: 86400, step: 300 },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];
export const DEFAULT_RANGE: RangeId = '1h';

export const parseRange = (value: string | null | undefined): RangeId => RANGES.find(r => r.id === value)?.id ?? DEFAULT_RANGE;

export const rangeSeconds = (id: RangeId): number => RANGES.find(r => r.id === id)!.seconds;

/** The `from`, `to` (epoch seconds) and `step` of a range ending at `nowMs`. */
export function rangeWindow(id: RangeId, nowMs: number): { from: number; to: number; step: number } {
  const range = RANGES.find(r => r.id === id)!;
  const to = Math.floor(nowMs / 1000);
  return { from: to - range.seconds, to, step: range.step };
}

/** "Refresh every": seconds, 0 is off. */
export const REFRESH_CHOICES = [5, 10, 30, 0] as const;
export type RefreshSeconds = (typeof REFRESH_CHOICES)[number];
export const DEFAULT_REFRESH: RefreshSeconds = 10;

export function parseRefresh(value: string | null | undefined): RefreshSeconds | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return (REFRESH_CHOICES as readonly number[]).includes(n) ? (n as RefreshSeconds) : null;
}

// --- rates

/** A rate per second as short text: "12/s", "0.25/s", and "3/min" when it is under one in ten seconds. */
export function formatRate(perSecond: number, formatNumber: (n: number, o?: Intl.NumberFormatOptions) => string): string {
  if (!(perSecond > 0)) return '0/s';
  if (perSecond >= 10) return `${formatNumber(Math.round(perSecond))}/s`;
  if (perSecond >= 1) return `${formatNumber(perSecond, { maximumFractionDigits: 1 })}/s`;
  if (perSecond >= 0.1) return `${formatNumber(perSecond, { maximumFractionDigits: 2 })}/s`;
  const perMinute = perSecond * 60;
  if (perMinute >= 0.1) return `${formatNumber(perMinute, { maximumFractionDigits: perMinute >= 10 ? 0 : 1 })}/min`;
  return '<0.1/min';
}

/** A count, compact above ten thousand (12.3K). */
export const formatCount = (n: number, formatNumber: (n: number, o?: Intl.NumberFormatOptions) => string): string =>
  n >= 10_000 ? formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 }) : formatNumber(n);

// --- charts

const isoOf = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

/** The points on a regular grid of `step` seconds from the first to the last: a missing interval had nothing happen. */
export function gridOf(points: readonly StatsPoint[], step: number): { t: number; point: StatsPoint | null }[] {
  if (points.length === 0 || !(step > 0)) return [];
  const byTime = new Map(points.map(p => [p.t, p]));
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const out: { t: number; point: StatsPoint | null }[] = [];
  const first = sorted[0].t;
  const last = sorted[sorted.length - 1].t;
  // A guard: a window of a few thousand intervals at most, whatever the server sent
  for (let t = first, n = 0; t <= last && n < 5000; t += step, n++) out.push({ t, point: byTime.get(t) ?? null });
  return out;
}

/** The points of the last `seconds` before the newest point (the single-type and single-subscriber routes answer the last hour). */
export function cutLast(points: readonly StatsPoint[], seconds: number): StatsPoint[] {
  if (points.length === 0) return [];
  const newest = Math.max(...points.map(p => p.t));
  return points.filter(p => p.t > newest - seconds);
}

export interface RateLabels { published: string; delivered: string; failed: string }

/** Published, delivered and failed per second (the points hold counts of the interval). `only` keeps some of the series. */
export function rateChart(points: readonly StatsPoint[], step: number, labels: RateLabels, only?: ReadonlyArray<keyof RateLabels>): ReportChartData {
  const grid = gridOf(points, step);
  const keys = (['published', 'delivered', 'failed'] as const).filter(k => !only || only.includes(k));
  return {
    kind: 'line',
    xType: 'date',
    categories: grid.map(g => isoOf(g.t)),
    series: keys.map(key => ({ key, label: labels[key], values: grid.map(g => (g.point ? g.point[key] / step : 0)) })),
  };
}

export interface BacklogLabels { pending: string; inFlight: string; dead: string }

/** Pending, in flight and dead letters (gauges). */
export function backlogChart(points: readonly StatsPoint[], step: number, labels: BacklogLabels): ReportChartData {
  const grid = gridOf(points, step);
  return {
    kind: 'line',
    xType: 'date',
    categories: grid.map(g => isoOf(g.t)),
    series: (['pending', 'inFlight', 'dead'] as const).map(key => ({ key, label: labels[key], values: grid.map(g => (g.point ? g.point[key] : null)) })),
  };
}

/** Theme tokens only. */
export const SERIES_COLOR: Record<string, string> = {
  published: 'var(--qcli-info)',
  delivered: 'var(--qcli-success)',
  failed: 'var(--qcli-error)',
  pending: 'var(--qcli-warning)',
  inFlight: 'var(--qcli-info)',
  dead: 'var(--qcli-error)',
};
export const seriesColorOf = (key: string): string | undefined => SERIES_COLOR[key];

/** Whether a chart has anything to draw: some point, and some value that is not zero. */
export const hasActivity = (data: ReportChartData): boolean => data.categories.length > 0 && data.series.some(s => s.values.some(v => typeof v === 'number' && v > 0));

// --- "needs attention"

export type AttentionReason = 'dead' | 'failing' | 'backlog';
export interface AttentionRow { row: SubscriberStatsRow; reasons: AttentionReason[] }

/** A failure counts as recent for an hour; a backlog that has not been served for this long is stuck. */
export const RECENT_FAILURE_MS = 3_600_000;
export const STUCK_BACKLOG_MS = 60_000;

/**
 * The subscribers that need a look, worst first: dead letters; failures in the last hour (`lastFailedAt`); a backlog
 * that grows (more pending than at the previous reading, `previous`) or that nothing has served for a minute.
 */
export function needsAttention(rows: readonly SubscriberStatsRow[], nowMs: number, previous?: ReadonlyMap<string, number>): AttentionRow[] {
  const out: AttentionRow[] = [];
  for (const row of rows) {
    const reasons: AttentionReason[] = [];
    if (row.dead > 0) reasons.push('dead');
    if (row.failed > 0 && row.lastFailedAt && nowMs - Date.parse(row.lastFailedAt) <= RECENT_FAILURE_MS) reasons.push('failing');
    const before = previous?.get(row.key);
    const grows = before !== undefined && row.pending > before;
    const stuck = row.pending > 0 && (!row.lastDeliveredAt || nowMs - Date.parse(row.lastDeliveredAt) > STUCK_BACKLOG_MS);
    if (row.pending > 0 && (grows || stuck)) reasons.push('backlog');
    if (reasons.length > 0) out.push({ row, reasons });
  }
  const weight = (r: AttentionRow) => (r.reasons.includes('dead') ? 4 : 0) + (r.reasons.includes('failing') ? 2 : 0) + (r.reasons.includes('backlog') ? 1 : 0);
  return out.sort((a, b) => weight(b) - weight(a) || b.row.dead - a.row.dead || b.row.failed - a.row.failed || b.row.pending - a.row.pending || a.row.key.localeCompare(b.row.key));
}

/** The pending count of each subscriber, kept to compare with the next reading. */
export const pendingByKey = (rows: readonly SubscriberStatsRow[]): Map<string, number> => new Map(rows.map(r => [r.key, r.pending]));
