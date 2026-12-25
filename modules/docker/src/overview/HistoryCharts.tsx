import { useMemo } from 'react';
import { Chart, EmptyState, ErrorState, SkeletonChartCard, type AsyncResult, type ReportChartOptions } from '@qodalis/console-kit';
import type { StatsHistory } from '../api';
import { containerColor } from '../containerColor';
import type { Go } from '../DockerContext';
import { useI18n } from '../i18n';
import { UNSUPPORTED, type Served } from './data';
import { OTHER_KEY, RANGES, topChart, totalChart, type Metric, type RangeId } from './model';
import { Panel, Segmented } from './Panel';

export type HistoryView = 'total' | 'top';
export const parseView = (value: string | null | undefined): HistoryView => (value === 'top' ? 'top' : 'total');

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The state of a history panel that has no chart: unsupported server, sampler off, no samples yet, or a failure. */
export function HistoryEmpty({ history }: { history: AsyncResult<Served<StatsHistory>> }) {
  const { t } = useI18n();
  const data = history.data;
  if (data === UNSUPPORTED) return <EmptyState message={t('docker.ov.historyUnsupported')} />;
  if (data && !data.enabled) return <EmptyState message={t('docker.ov.historyOff')} />;
  if (data && data.totals.length === 0) return <EmptyState message={t('docker.ov.historyEmpty', { seconds: data.intervalSeconds })} />;
  if (history.error && !data) return <ErrorState compact title={t('docker.ov.historyFailed')} error={history.error} onRetry={history.refetch} />;
  return null;
}

/** CPU and memory over the chosen range: the whole host, or the five busiest containers and the rest. */
export default function HistoryCharts({ history, range, view, go }: { history: AsyncResult<Served<StatsHistory>>; range: RangeId; view: HistoryView; go: Go }) {
  const { t } = useI18n();
  const data = history.data && history.data !== UNSUPPORTED ? history.data : null;
  const names = useMemo(() => new Map((data?.series ?? []).map(s => [s.id, s.name])), [data]);
  const labels = { total: t('docker.ov.total'), other: t('docker.ov.other') };
  const ready = !!data && data.enabled && data.totals.length > 0;
  const charts = useMemo(
    () => (ready ? { cpu: shape(data, 'cpu', view, labels), mem: shape(data, 'mem', view, labels) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, view, labels.total, labels.other, ready],
  );

  const colorOf = (metric: Metric) => (key: string): string | undefined => {
    if (key === OTHER_KEY) return 'var(--qcli-subtle)';
    if (key === 'total') return metric === 'cpu' ? 'var(--qcli-info)' : 'var(--qcli-success)';
    const name = names.get(key);
    return name ? containerColor(name) : undefined;
  };
  const open = view === 'top' ? (hit: { seriesKey?: string }) => { if (hit.seriesKey && hit.seriesKey !== OTHER_KEY) go({ tab: 'containers', container: hit.seriesKey }); } : undefined;
  const options = (metric: Metric): ReportChartOptions => ({ stacked: view === 'top', yFormat: metric === 'cpu' ? 'percent' : 'bytes' });

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        label={t('docker.ov.view')}
        value={view}
        options={[{ id: 'total', label: t('docker.ov.view.total') }, { id: 'top', label: t('docker.ov.view.top') }]}
        onChange={id => go({ chart: id === 'total' ? undefined : id })}
      />
      <Segmented label={t('docker.ov.range')} value={range} options={RANGES.map(r => ({ id: r.id, label: t(`docker.ov.range.${r.id}`) }))} onChange={id => go({ range: id === '1h' ? undefined : id })} />
    </div>
  );

  return (
    <div className="space-y-3" data-testid="overview-history">
      <div className="flex justify-end">{controls}</div>
      <div className="grid gap-3 grid-cols-1 xl:grid-cols-2 items-start">
      {(['cpu', 'mem'] as const).map(metric => {
        const title = t(metric === 'cpu' ? 'docker.ov.cpuTitle' : 'docker.ov.memTitle');
        return (
          <Panel key={metric} title={title}>
            {history.loading && !history.data ? (
              <SkeletonChartCard height={220} label={t('docker.loading')} />
            ) : charts ? (
              <Chart data={charts[metric]} options={options(metric)} height={220} ariaLabel={title} timeZone={TIME_ZONE} colorOf={colorOf(metric)} onSelect={open} />
            ) : (
              <HistoryEmpty history={history} />
            )}
          </Panel>
        );
      })}
      </div>
    </div>
  );
}

function shape(history: StatsHistory, metric: Metric, view: HistoryView, labels: { total: string; other: string }) {
  return view === 'top' ? topChart(history, metric, labels) : totalChart(history, metric, labels);
}
