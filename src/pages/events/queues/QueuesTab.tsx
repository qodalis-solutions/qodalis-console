import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../../components/Badge';
import DataTable from '../../../components/DataTable';
import { getCopiesQuietly } from '../../../api/copies';
import { getEventGroups, getEventStats, groupPath, isMissing, type EventGroup, type EventTransportInfo } from '../../../api/events';
import type { AsyncResult } from '../../../hooks/useApi';
import { useApi } from '../../../hooks/useApi';
import { useLiveReload } from '../../../hooks/useLiveReload';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import ConsumerCopies from '../../copies/ConsumerCopies';
import DeliveryTab from '../DeliveryTab';
import SourceName from '../SourceName';
import { formatRate } from '../stats/model';
import { serve, valueOf } from '../stats/served';
import ScheduledList from './ScheduledList';
import { StateBadge } from './StateBadge';

/** The queues table: one row per consumer group (contract 28.3), in the manner of RabbitMQ's Queues page. */
function QueuesTable({ fallback }: { fallback: ReactNode }) {
  const { t, formatNumber } = useI18n();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'groups' });
  const q = params.get('gq') ?? '';
  const applyQuery = (value: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value) next.set('gq', value);
    else next.delete('gq');
    next.delete('groupspage');
    return next;
  }, { replace: true });
  // `missing`: a server from before the queues (or a person without events:admin) keeps today's Delivery tab
  const list = useApi(
    () => getEventGroups({ page: paging.page + 1, size: paging.pageSize, q }).then(answer => ({ answer }), (error: unknown) => { if (isMissing(error)) return { answer: null }; throw error; }),
    [paging.page, paging.pageSize, q],
  );
  // The rate of a group is the delivered per second of its subscriber (the busiest and the ones that need a look; the others show nothing)
  const stats = useApi(() => serve(getEventStats({ types: 1, subscribers: 100 })), []);
  // The copies, to name the ones that consume a group (null on a server without them: the number alone)
  const copies = useApi(getCopiesQuietly, []);
  useLiveReload('events:*', () => { list.refresh(); stats.refresh(); copies.refresh(); });
  useClampSearchPage(paging, list.data?.answer?.total);
  const rates = new Map((valueOf(stats.data)?.subscribers ?? []).map(s => [s.key, s.rate]));

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={6} />;
  if (!list.data) return <ErrorState title={t('eventsQueues.queuesFailed')} error={list.error} onRetry={list.refetch} />;
  const answer = list.data.answer;
  if (!answer) return <>{fallback}</>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[14rem] flex-1 max-w-md"><SearchBox value={q} onApply={applyQuery} label={t('eventsQueues.searchGroups')} /></div>
        <Link to="/events?tab=queues&view=scheduled" className="ml-auto px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t('eventsQueues.scheduledTitle')}</Link>
      </div>
      <DataTable<EventGroup>
        data={answer.items}
        keyExtractor={g => g.group}
        emptyMessage={<EmptyState message={t(q ? 'eventsQueues.queuesNoMatch' : 'eventsQueues.queuesEmpty')} />}
        columns={[
          { key: 'group', header: t('eventsQueues.colQueue'), render: g => <Link to={groupPath(g.group)} aria-label={t('eventsQueues.openQueue', { group: g.group })} className="font-mono text-xs text-accent hover:underline whitespace-nowrap">{g.group}</Link> },
          { key: 'what', header: t('eventsAdmin.colDescription'), className: 'hidden md:table-cell', render: g => (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-text">{g.title ?? <span className="font-mono">{g.pattern}</span>}{g.system && <Badge variant="info">{t('eventsQueues.system')}</Badge>}</div>
              <div className="text-[11px] text-subtle"><SourceName name={g.source} />{g.title && <> · <span className="font-mono">{g.pattern}</span></>}</div>
            </div>
          ) },
          { key: 'state', header: t('eventsQueues.colState'), render: g => <StateBadge state={g.state} /> },
          { key: 'pending', header: t('eventsQueues.colPending'), className: 'text-right', render: g => <span className="tabular-nums text-xs text-text">{formatNumber(g.pending)}</span> },
          { key: 'inFlight', header: t('eventsQueues.colInFlight'), className: 'hidden sm:table-cell text-right', render: g => <span className="tabular-nums text-xs text-text">{formatNumber(g.inFlight)}</span> },
          { key: 'dead', header: t('eventsQueues.colDead'), className: 'text-right', render: g => (g.dead > 0 ? <Badge variant="error"><span aria-hidden>⚠ </span>{formatNumber(g.dead)}</Badge> : <span className="tabular-nums text-xs text-subtle">0</span>) },
          { key: 'rate', header: t('eventsQueues.colRate'), className: 'hidden lg:table-cell text-right', render: g => <span className="tabular-nums text-xs text-muted whitespace-nowrap">{rates.has(g.group) ? formatRate(rates.get(g.group)!, formatNumber) : '—'}</span> },
          { key: 'limits', header: t('eventsQueues.colLimits'), className: 'hidden lg:table-cell', render: g => <span className="block text-xs text-muted whitespace-nowrap"><span className="block">{t('eventsQueues.limitParallel', { count: g.parallel })}</span>{g.ratePerSecond !== undefined && <span className="block">{t('eventsQueues.limitRate', { rate: formatNumber(g.ratePerSecond) })}</span>}</span> },
          { key: 'consumers', header: t('eventsQueues.colConsumers'), className: 'hidden sm:table-cell text-right', render: g => <ConsumerCopies group={g.group} consumers={g.consumers} copies={copies.data ?? null} list /> },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={answer.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </div>
  );
}

/**
 * The Queues tab (`/events?tab=queues`; `tab=delivery` opens it too): the table of groups, or with `view=scheduled` the events that wait for their time.
 * On a server without the queues (404) or for a person without `events:admin` it is today's Delivery tab (the transport's groups and dead letters).
 */
export default function QueuesTab({ transport }: { transport: AsyncResult<EventTransportInfo> }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  if (params.get('view') === 'scheduled') {
    return (
      <div className="space-y-4">
        <Link to="/events?tab=queues" className="inline-block text-xs text-accent hover:underline">← {t('eventsQueues.scheduledBack')}</Link>
        <h3 className="text-sm font-semibold text-heading">{t('eventsQueues.scheduledTitle')}</h3>
        <ScheduledList />
      </div>
    );
  }
  return <QueuesTable fallback={<DeliveryTab transport={transport} />} />;
}
