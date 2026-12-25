import { DataTable, EmptyState, ErrorState, SkeletonTable, formatBytes, sparklinePath, type AsyncResult } from '@qodalis/console-kit';
import type { Stats, StatsHistory } from '../api';
import type { Go } from '../DockerContext';
import { NONE } from '../format';
import { useI18n } from '../i18n';
import { LINK, Trunc } from '../ui';
import { UNSUPPORTED, type Served } from './data';
import { topRows, type TopRow } from './model';
import { Panel, Sparkline } from './Panel';

/** The containers using the most CPU right now: memory against its limit, network and block rates, and a CPU trend. */
export default function TopContainers({ stats, history, go }: { stats: AsyncResult<{ stats: Stats[] }>; history: AsyncResult<Served<StatsHistory>>; go: Go }) {
  const { t, formatNumber } = useI18n();
  const title = t('docker.ov.topTitle');
  const bytes = (n: number) => formatBytes(n, formatNumber);
  const rate = (n: number | null) => (n === null ? NONE : `${bytes(n)}/s`);
  const rows = stats.data ? topRows(stats.data.stats, history.data && history.data !== UNSUPPORTED ? history.data : null) : [];
  return (
    <Panel title={title}>
      {stats.loading && !stats.data ? (
        <SkeletonTable rows={4} columns={5} label={t('docker.loading')} plain />
      ) : stats.error && !stats.data ? (
        <ErrorState compact title={t('docker.loadFailed')} error={stats.error} onRetry={stats.refetch} />
      ) : (
        <DataTable<TopRow>
          plain
          data={rows}
          keyExtractor={r => r.id}
          emptyMessage={<EmptyState message={t('docker.ov.noneRunning')} />}
          columns={[
            {
              key: 'name',
              header: t('docker.col.name'),
              render: r => (
                <button type="button" aria-label={t('docker.ov.openContainer', { name: r.name })} onClick={() => go({ tab: 'containers', container: r.id })} className={`${LINK} font-medium text-left`}>
                  <Trunc text={r.name} max="max-w-[10rem] xl:max-w-[16rem]" />
                </button>
              ),
            },
            { key: 'cpu', header: t('docker.col.cpu'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{formatNumber(r.cpuPercent, { maximumFractionDigits: 1 })}%</span> },
            { key: 'trend', header: t('docker.ov.col.trend'), render: r => <Sparkline path={sparklinePath(r.cpuTrend)} label={t('docker.ov.trendOf', { name: r.name })} /> },
            {
              key: 'memory',
              header: t('docker.col.memory'),
              render: r => (
                <span className="tabular-nums text-xs whitespace-nowrap">
                  {r.memoryLimitBytes > 0 ? t('docker.ov.memUsage', { used: bytes(r.memoryBytes), limit: bytes(r.memoryLimitBytes) }) : bytes(r.memoryBytes)}
                </span>
              ),
            },
            { key: 'net', header: t('docker.ov.col.network'), render: r => <span className="tabular-nums text-xs whitespace-nowrap">{t('docker.ov.netIO', { rx: rate(r.netRx), tx: rate(r.netTx) })}</span> },
            { key: 'block', header: t('docker.ov.col.block'), render: r => <span className="tabular-nums text-xs whitespace-nowrap">{t('docker.ov.blockIO', { read: rate(r.blockRead), write: rate(r.blockWrite) })}</span> },
          ]}
        />
      )}
    </Panel>
  );
}
