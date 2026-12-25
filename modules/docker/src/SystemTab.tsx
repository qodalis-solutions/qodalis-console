import { useState } from 'react';
import { DataTable, EmptyState, ErrorState, Pagination, Select, SkeletonPage, StatCard, formatBytes, useAsync, useClampPage, useQueryPaging, useQueryParams } from '@qodalis/console-kit';
import { getDiskUsage, getEvents, getInfo, type Usage } from './api';
import { useApi, useDocker } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { CARD, KeyValue } from './ui';

const SINCE = [3600, 21600, 86400] as const;
const PERIOD = { 3600: 'docker.sys.last1h', 21600: 'docker.sys.last6h', 86400: 'docker.sys.last24h' } as const;

/** `?evsince=` (seconds back from now, 1 to 86400), as the Overview's events timeline opens the list from an hour on. */
export function sinceOf(value: string | null): number {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= 1 && n <= 86400 ? n : 3600;
}

/** System: engine information, disk usage with reclaimable sizes, recent events. */
export default function SystemTab() {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const [params, setParams] = useQueryParams();
  const since = sinceOf(params.get('evsince'));
  // The moment the page opened: a period that is not one of the three is labelled by the time it starts at
  const [openedAt] = useState(() => Date.now());
  const paging = useQueryPaging({ prefix: 'ev' });
  const info = useAsync(() => getInfo(api, host), [api, host]);
  const df = useAsync(() => getDiskUsage(api, host), [api, host]);
  const events = useAsync(() => getEvents(api, host, since, { page: paging.page + 1, size: paging.pageSize }), [api, host, since, paging.page, paging.pageSize]);
  useClampPage(paging, events.data?.total);
  const bytes = (n: number) => formatBytes(n, formatNumber);

  if (info.loading && !info.data) return <SkeletonPage label={t('docker.loading')} />;
  if (!info.data) return <ErrorState title={t('docker.loadFailed')} error={info.error} onRetry={info.refetch} />;
  const i = info.data;

  const usage = (label: string, u: Usage) => (
    <StatCard key={label} label={label} value={bytes(u.sizeBytes)} sub={t('docker.reclaimable', { size: bytes(u.reclaimableBytes), count: u.count })} />
  );

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-heading">{t('docker.sys.engine')}</h3>
        <div className={`${CARD} p-4`}>
          <KeyValue
            items={[
              [t('docker.sys.name'), i.name],
              [t('docker.sys.version'), `${i.version} (API ${i.apiVersion})`],
              [t('docker.sys.os'), `${i.os} · ${i.kernel} · ${i.arch}`],
              [t('docker.sys.cpus'), formatNumber(i.cpus)],
              [t('docker.sys.memory'), bytes(i.memoryBytes)],
              [t('docker.sys.storage'), i.storageDriver],
              [t('docker.sys.rootDir'), <span key="r" className="font-mono text-xs">{i.rootDir}</span>],
              [t('docker.sys.containers'), t('docker.sys.containersValue', { total: i.containers.total, running: i.containers.running, paused: i.containers.paused, stopped: i.containers.stopped })],
              [t('docker.sys.images'), formatNumber(i.images)],
            ]}
          />
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-heading">{t('docker.sys.disk')}</h3>
        {df.loading && !df.data ? (
          <p className="text-sm text-subtle">{t('docker.loading')}</p>
        ) : df.data ? (
          <div className="flex flex-wrap gap-3">
            {usage(t('docker.sys.imagesUsage'), df.data.images)}
            {usage(t('docker.sys.containersUsage'), df.data.containers)}
            {usage(t('docker.sys.volumesUsage'), df.data.volumes)}
            {usage(t('docker.sys.buildCache'), df.data.buildCache)}
          </div>
        ) : (
          <ErrorState compact title={t('docker.loadFailed')} error={df.error} onRetry={df.refetch} />
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-heading">{t('docker.sys.events')}</h3>
          <Select
            label={t('docker.sys.period')}
            value={String(since)}
            onChange={v => setParams(prev => {
              const next = new URLSearchParams(prev);
              if (Number(v) === 3600) next.delete('evsince');
              else next.set('evsince', v);
              next.delete('evpage');
              return next;
            })}
            options={[
              ...(SINCE as readonly number[]).includes(since) ? [] : [{ value: String(since), label: t('docker.sys.since', { time: formatDate(openedAt - since * 1000, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) }) }],
              ...SINCE.map(s => ({ value: String(s), label: t(PERIOD[s]) })),
            ]}
          />
        </div>
        {events.error && !events.data ? (
          <ErrorState compact title={t('docker.loadFailed')} error={events.error} onRetry={events.refetch} />
        ) : (
          <DataTable
            data={events.data?.items ?? []}
            keyExtractor={e => `${e.time}|${e.type}|${e.action}|${e.id}`}
            emptyMessage={<EmptyState message={events.loading ? t('docker.loading') : t('docker.sys.noEvents')} />}
            columns={[
              { key: 'time', header: t('docker.col.time'), render: e => <span className="text-xs text-muted whitespace-nowrap">{formatDate(e.time)}</span> },
              { key: 'type', header: t('docker.col.type'), render: e => e.type },
              { key: 'action', header: t('docker.col.action'), render: e => e.action },
              { key: 'name', header: t('docker.col.name'), render: e => <span className="break-all">{e.name || NONE}</span> },
            ]}
          />
        )}
        <Pagination page={paging.page} pageSize={paging.pageSize} total={events.data?.total ?? 0} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      </section>
    </div>
  );
}
