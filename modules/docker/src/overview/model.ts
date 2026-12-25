import type { ReportChartData } from '@qodalis/console-kit';
import type { Container, DiskUsage, EventAction, EventsSummary, HistoryPoint, HistorySeries, Stats, StatsHistory } from '../api';

/** Pure shaping of the Overview tab's data (no React, no texts: labels come in as arguments). */

// --- ranges

export const RANGES = [
  { id: '15m', seconds: 900 },
  { id: '1h', seconds: 3600 },
  { id: '6h', seconds: 21600 },
  { id: '24h', seconds: 86400 },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];
export const DEFAULT_RANGE: RangeId = '1h';

/** The range of `?range=` (the default for anything else). */
export function parseRange(value: string | null | undefined): RangeId {
  return RANGES.find(r => r.id === value)?.id ?? DEFAULT_RANGE;
}

export const rangeSeconds = (id: RangeId): number => RANGES.find(r => r.id === id)!.seconds;

/** The `[from, to]` (epoch seconds) of a range ending at `nowMs`. */
export function rangeWindow(id: RangeId, nowMs: number): { from: number; to: number } {
  const to = Math.floor(nowMs / 1000);
  return { from: to - rangeSeconds(id), to };
}

/** How often to ask for the history again: never faster than the sampler's interval (and not under 15 s). */
export function historyPollMs(intervalSeconds: number | undefined): number {
  return Math.max(intervalSeconds && intervalSeconds > 0 ? intervalSeconds : 30, 15) * 1000;
}

// --- history points

const T = 0;
const CPU = 1;
const MEM = 2;
export const NET_RX = 4;
export const NET_TX = 5;
export const BLK_READ = 6;
export const BLK_WRITE = 7;

export const isoOf = (epochSeconds: number): string => new Date(epochSeconds * 1000).toISOString();

const mean = (values: number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/**
 * Per-second rates of a running total (`index` of the point: `NET_RX`, ...) between consecutive points. A total that
 * went down is a counter reset (the container restarted): that gap is skipped, not shown as a negative rate.
 */
export function counterRates(points: readonly HistoryPoint[], index: number): Array<{ t: number; perSecond: number }> {
  const out: Array<{ t: number; perSecond: number }> = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const seconds = b[T] - a[T];
    if (!(seconds > 0) || b[index] < a[index]) continue;
    out.push({ t: b[T], perSecond: (b[index] - a[index]) / seconds });
  }
  return out;
}

/** The rate of the latest valid gap, or null when there is none (one point, or only resets). */
export function latestRate(points: readonly HistoryPoint[], index: number): number | null {
  const rates = counterRates(points, index);
  return rates.length ? rates[rates.length - 1].perSecond : null;
}

// --- CPU and memory charts

export type Metric = 'cpu' | 'mem';
const valueOf = (point: HistoryPoint, metric: Metric) => (metric === 'cpu' ? point[CPU] : point[MEM]);

export interface ChartLabels {
  total: string;
  other: string;
}

/** The whole host: one area of the summed samples. */
export function totalChart(history: StatsHistory, metric: Metric, labels: ChartLabels): ReportChartData {
  return {
    kind: 'area',
    xType: 'date',
    categories: history.totals.map(p => isoOf(p[T])),
    series: [{ key: 'total', label: labels.total, values: history.totals.map(p => valueOf(p, metric)) }],
  };
}

export const OTHER_KEY = 'other';
export const TOP_COUNT = 5;

/** The containers by mean of `metric` over the range, biggest first. */
export function rankSeries(series: readonly HistorySeries[], metric: Metric): HistorySeries[] {
  const score = new Map(series.map(s => [s.id, mean(s.points.map(p => valueOf(p, metric)))]));
  return [...series].sort((a, b) => score.get(b.id)! - score.get(a.id)! || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * The top `count` containers by mean of `metric` in the range, stacked, and the rest as one "other" series. A container
 * without a sample at a time has a gap there (null); "other" is the sum of the rest.
 */
export function topChart(history: StatsHistory, metric: Metric, labels: ChartLabels, count = TOP_COUNT): ReportChartData {
  const ranked = rankSeries(history.series, metric);
  const top = ranked.slice(0, count);
  const rest = ranked.slice(count);
  // The buckets are the totals' (every container is folded into them); series without totals still draw
  const times = [...new Set([...history.totals.map(p => p[T]), ...history.series.flatMap(s => s.points.map(p => p[T]))])].sort((a, b) => a - b);
  const column = (s: HistorySeries) => {
    const byTime = new Map(s.points.map(p => [p[T], valueOf(p, metric)]));
    return times.map(t => byTime.get(t) ?? null);
  };
  const series: ReportChartData['series'] = top.map(s => ({ key: s.id, label: s.name, values: column(s) }));
  if (rest.length > 0) {
    const columns = rest.map(column);
    series.push({ key: OTHER_KEY, label: labels.other, values: times.map((_, i) => columns.reduce((sum, c) => sum + (c[i] ?? 0), 0)) });
  }
  return { kind: 'area', xType: 'date', categories: times.map(isoOf), series };
}

// --- top containers now

export interface TopRow {
  id: string;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
  /** Per second, from the history's running totals; null without two samples (or after a reset). */
  netRx: number | null;
  netTx: number | null;
  blockRead: number | null;
  blockWrite: number | null;
  /** The CPU samples of the range, for the row's sparkline. */
  cpuTrend: number[];
}

/** The containers using the most CPU now (`/stats`), each with its trend and rates from the history. */
export function topRows(stats: readonly Stats[], history: StatsHistory | null, count = 10): TopRow[] {
  const series = history?.series ?? [];
  const seriesOf = (s: Stats) => series.find(x => x.id === s.id) ?? series.find(x => x.name === s.name);
  return [...stats]
    .sort((a, b) => b.cpuPercent - a.cpuPercent || b.memoryBytes - a.memoryBytes || a.name.localeCompare(b.name))
    .slice(0, count)
    .map(s => {
      const points = seriesOf(s)?.points ?? [];
      return {
        id: s.id,
        name: s.name,
        cpuPercent: s.cpuPercent,
        memoryBytes: s.memoryBytes,
        memoryLimitBytes: s.memoryLimitBytes,
        netRx: latestRate(points, NET_RX),
        netTx: latestRate(points, NET_TX),
        blockRead: latestRate(points, BLK_READ),
        blockWrite: latestRate(points, BLK_WRITE),
        cpuTrend: points.map(p => p[CPU]),
      };
    });
}

// --- disk usage

export interface DiskLabels {
  images: string;
  containers: string;
  volumes: string;
  buildCache: string;
}

export function diskChart(df: DiskUsage, labels: DiskLabels): ReportChartData {
  const parts = [
    [labels.images, df.images],
    [labels.containers, df.containers],
    [labels.volumes, df.volumes],
    [labels.buildCache, df.buildCache],
  ] as const;
  return {
    kind: 'donut',
    xType: 'category',
    categories: parts.map(([label]) => label),
    series: [{ key: 'size', label: labels.images, values: parts.map(([, u]) => u.sizeBytes) }],
    total: parts.reduce((sum, [, u]) => sum + u.sizeBytes, 0),
  };
}

export const reclaimableBytes = (df: DiskUsage): number => df.images.reclaimableBytes + df.containers.reclaimableBytes + df.volumes.reclaimableBytes + df.buildCache.reclaimableBytes;

// --- container states

export const STATE_ORDER = ['healthy', 'running', 'starting', 'unhealthy', 'restarting', 'paused', 'exited', 'created', 'dead', 'removing'] as const;
export type StateKey = (typeof STATE_ORDER)[number];

/** Theme tokens only. */
export const STATE_COLOR: Record<StateKey, string> = {
  healthy: 'var(--qcli-success)',
  running: 'var(--qcli-info)',
  starting: 'var(--qcli-accent)',
  unhealthy: 'var(--qcli-error)',
  restarting: 'var(--qcli-warning)',
  paused: 'var(--qcli-muted)',
  exited: 'var(--qcli-subtle)',
  created: 'var(--qcli-border)',
  dead: 'var(--qcli-error)',
  removing: 'var(--qcli-border)',
};

/** A container's slice: a running one by its health (no health check: plain running), any other by its state. */
export function stateKey(c: Pick<Container, 'state' | 'health'>): StateKey {
  if (c.state === 'running') return c.health === 'healthy' ? 'healthy' : c.health === 'unhealthy' ? 'unhealthy' : c.health === 'starting' ? 'starting' : 'running';
  return (STATE_ORDER as readonly string[]).includes(c.state) ? (c.state as StateKey) : 'exited';
}

export interface StateSlice {
  key: StateKey;
  count: number;
}

export function stateSlices(containers: readonly Container[]): StateSlice[] {
  const counts = new Map<StateKey, number>();
  for (const c of containers) counts.set(stateKey(c), (counts.get(stateKey(c)) ?? 0) + 1);
  return STATE_ORDER.filter(key => counts.has(key)).map(key => ({ key, count: counts.get(key)! }));
}

export interface Tiles {
  running: number;
  stopped: number;
  unhealthy: number;
  restarting: number;
}

/** The summary tiles' counts: running (alive and not restarting), stopped, unhealthy and restarting ones. */
export function containerTiles(containers: readonly Container[]): Tiles {
  const tiles: Tiles = { running: 0, stopped: 0, unhealthy: 0, restarting: 0 };
  for (const c of containers) {
    if (c.state === 'running' || c.state === 'paused') tiles.running++;
    else if (c.state === 'restarting') tiles.restarting++;
    else tiles.stopped++;
    if (c.state === 'running' && c.health === 'unhealthy') tiles.unhealthy++;
  }
  return tiles;
}

// --- stacks

export interface StackLabels {
  running: string;
  unhealthy: string;
  stopped: string;
}

export const STACK_BARS = 12;

/** One horizontal stacked bar per compose project (the largest first, at most `max`): running, unhealthy, stopped. */
export function stackBars(containers: readonly Container[], labels: StackLabels, max = STACK_BARS): ReportChartData {
  const stacks = new Map<string, { running: number; unhealthy: number; stopped: number }>();
  for (const c of containers) {
    if (!c.stack) continue;
    const entry = stacks.get(c.stack) ?? { running: 0, unhealthy: 0, stopped: 0 };
    if (c.state === 'running' && c.health === 'unhealthy') entry.unhealthy++;
    else if (c.state === 'running' || c.state === 'restarting' || c.state === 'paused') entry.running++;
    else entry.stopped++;
    stacks.set(c.stack, entry);
  }
  const rows = [...stacks.entries()]
    .sort(([an, a], [bn, b]) => b.running + b.unhealthy + b.stopped - (a.running + a.unhealthy + a.stopped) || an.localeCompare(bn))
    .slice(0, max);
  const column = (key: 'running' | 'unhealthy' | 'stopped') => rows.map(([, e]) => (e[key] > 0 ? e[key] : null));
  return {
    kind: 'bar',
    xType: 'category',
    categories: rows.map(([name]) => name),
    series: [
      { key: 'running', label: labels.running, values: column('running') },
      { key: 'unhealthy', label: labels.unhealthy, values: column('unhealthy') },
      { key: 'stopped', label: labels.stopped, values: column('stopped') },
    ],
  };
}

export const STACK_COLOR: Record<string, string> = { running: 'var(--qcli-success)', unhealthy: 'var(--qcli-error)', stopped: 'var(--qcli-subtle)' };

// --- events

export const EVENT_ACTIONS: readonly EventAction[] = ['start', 'stop', 'die', 'oom', 'restart', 'health_status'];

export const EVENT_COLOR: Record<EventAction, string> = {
  start: 'var(--qcli-success)',
  stop: 'var(--qcli-info)',
  die: 'var(--qcli-error)',
  oom: 'var(--qcli-accent)',
  restart: 'var(--qcli-warning)',
  health_status: 'var(--qcli-primary)',
};

/** Events per hour, stacked by action; an hour or an action without events is a gap (no sliver of a bar). */
export function eventsChart(summary: EventsSummary, labels: Record<EventAction, string>): ReportChartData {
  const actions = EVENT_ACTIONS.filter(a => summary.buckets.some(b => b[a] > 0));
  return {
    kind: 'bar',
    xType: 'date',
    categories: summary.buckets.map(b => isoOf(b.t)),
    series: actions.map(a => ({ key: a, label: labels[a], values: summary.buckets.map(b => (b[a] > 0 ? b[a] : null)) })),
  };
}

export const eventsTotal = (summary: EventsSummary): number => summary.buckets.reduce((sum, b) => sum + EVENT_ACTIONS.reduce((s, a) => s + b[a], 0), 0);

/** `evsince` (seconds back from now, whole minutes, at most 24 hours) that shows the events from the start of `bucketStart`. */
export function sinceForHour(bucketStart: number, nowMs: number): number {
  const ago = Math.ceil((nowMs / 1000 - bucketStart) / 60) * 60;
  return Math.min(86400, Math.max(60, ago));
}

/** The containers that restarted, died or were killed for memory in the summary's hours, the worst first. */
export function restartRows(summary: EventsSummary, count = 10) {
  return summary.containers
    .filter(c => c.oom + c.die + c.restart > 0)
    .sort((a, b) => b.oom - a.oom || b.die - a.die || b.restart - a.restart || a.name.localeCompare(b.name))
    .slice(0, count);
}
