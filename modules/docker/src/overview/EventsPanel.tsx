import { Chart, DataTable, EmptyState, ErrorState, SkeletonChartCard, SkeletonTable, type AsyncResult } from '@qodalis/console-kit';
import type { EventAction, EventsSummary } from '../api';
import type { Go } from '../DockerContext';
import { useI18n } from '../i18n';
import { LINK, Trunc } from '../ui';
import { UNSUPPORTED, type Served } from './data';
import { EVENT_ACTIONS, EVENT_COLOR, eventsChart, eventsTotal, restartRows, sinceForHour } from './model';
import { Panel } from './Panel';

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The last 24 hours' container events per hour (a bar opens the events list from that hour on) and the worst containers. */
export default function EventsPanel({ events, go }: { events: AsyncResult<Served<EventsSummary>>; go: Go }) {
  const { t } = useI18n();
  const title = t('docker.ov.eventsTitle');
  const restartsTitle = t('docker.ov.restartsTitle');
  const summary = events.data && events.data !== UNSUPPORTED ? events.data : null;
  const labels = Object.fromEntries(EVENT_ACTIONS.map(a => [a, t(`docker.ov.event.${a}`)])) as Record<EventAction, string>;
  const chart = summary ? eventsChart(summary, labels) : null;
  const colorByKey = (key: string) => EVENT_COLOR[key as EventAction];
  const rows = summary ? restartRows(summary) : [];

  const failure = (retry: () => void) => <ErrorState compact title={t('docker.ov.eventsFailed')} error={events.error} onRetry={retry} />;
  const unsupported = <EmptyState message={t('docker.ov.eventsUnsupported')} />;
  const loading = events.loading && !events.data;

  return (
    <div className="grid gap-3 grid-cols-1 xl:grid-cols-2 items-start">
      <Panel title={title}>
        {loading ? (
          <SkeletonChartCard height={220} label={t('docker.loading')} />
        ) : events.error && !events.data ? (
          failure(events.refetch)
        ) : events.data === UNSUPPORTED ? (
          unsupported
        ) : chart && summary && eventsTotal(summary) > 0 ? (
          <Chart
            data={chart}
            options={{ stacked: true }}
            height={220}
            ariaLabel={title}
            timeZone={TIME_ZONE}
            colorOf={colorByKey}
            onSelect={hit => go({ tab: 'system', evsince: String(sinceForHour(summary.buckets[hit.index].t, Date.now())), evpage: undefined })}
          />
        ) : (
          <p role="status" className="px-4 py-6 text-center text-sm text-subtle">{t('docker.ov.noEvents')}</p>
        )}
      </Panel>
      <Panel title={restartsTitle}>
        {loading ? (
          <SkeletonTable rows={4} columns={4} label={t('docker.loading')} plain />
        ) : events.error && !events.data ? (
          failure(events.refetch)
        ) : events.data === UNSUPPORTED ? (
          unsupported
        ) : (
          <DataTable
            plain
            data={rows}
            keyExtractor={r => r.id || r.name}
            emptyMessage={<EmptyState message={t('docker.ov.noRestarts')} />}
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
              { key: 'oom', header: t('docker.ov.col.oom'), className: 'text-right', render: r => <span className={`tabular-nums text-xs ${r.oom > 0 ? 'text-error' : ''}`}>{r.oom}</span> },
              { key: 'die', header: t('docker.ov.col.died'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{r.die}</span> },
              { key: 'restart', header: t('docker.ov.col.restarts'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{r.restart}</span> },
            ]}
          />
        )}
      </Panel>
    </div>
  );
}
