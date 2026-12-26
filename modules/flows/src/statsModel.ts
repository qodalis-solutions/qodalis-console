import type { ReportChartData } from '@qodalis/console-kit';
import { FAILED_OR_TIMED_OUT } from './RunsTab';
import type { FlowStats } from './types';

/** Failed and timed-out runs as a share (0..1) of the finished ones (completed, failed, timed out, cancelled); null when none finished. */
export function failedShare(runs: FlowStats['runs']): number | null {
  const finished = runs.completed + runs.failed + runs.timedOut + runs.cancelled;
  return finished === 0 ? null : (runs.failed + runs.timedOut) / finished;
}

/**
 * The three series of the buckets; theme tokens give their colours (`SERIES_COLOR`). Started are bars behind and
 * Completed and Failed lines over them: when every started run completed, the two are equal and a line over a line
 * would hide one of them.
 */
export function bucketChart(stats: FlowStats, labels: { started: string; completed: string; failed: string }): ReportChartData {
  return {
    kind: 'combo',
    xType: 'date',
    categories: stats.buckets.map(b => b.at),
    series: (['started', 'completed', 'failed'] as const).map(key => ({ key, label: labels[key], kind: key === 'started' ? 'bar' as const : 'line' as const, values: stats.buckets.map(b => b[key]) })),
  };
}

export const SERIES_COLOR: Record<string, string> = { started: 'var(--qcli-info)', completed: 'var(--qcli-success)', failed: 'var(--qcli-error)' };
export const seriesColorOf = (key: string): string | undefined => SERIES_COLOR[key];

/** Whether the chart has anything to draw: some bucket with a run. */
export const hasActivity = (data: ReportChartData): boolean => data.series.some(s => s.values.some(v => typeof v === 'number' && v > 0));

/** The runs list (`/runs`) filtered by the runs list's own URL parameters (`rstatus`, `rflow`, `rfrom`, `rto`, `rwaiting`). */
export function runsLink(filters: { status?: string; flow?: string; from?: string; to?: string }): string {
  const q = new URLSearchParams();
  if (filters.flow) q.set('rflow', filters.flow);
  if (filters.status) q.set('rstatus', filters.status);
  if (filters.from) q.set('rfrom', filters.from);
  if (filters.to) q.set('rto', filters.to);
  const text = q.toString();
  return text ? `/runs?${text}` : '/runs';
}

export const failedRunsLink = (stats: FlowStats, flow?: string): string => runsLink({ status: FAILED_OR_TIMED_OUT, flow, from: stats.from, to: stats.to });
