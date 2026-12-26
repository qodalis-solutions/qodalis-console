import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { usePathSegment } from '../../../hooks/usePathSegment';
import { EmptyState, ErrorState, NoAccessState, Pagination, SkeletonPage, pageOrSlice } from '@qodalis/console-kit';
import Badge from '../../../components/Badge';
import DataTable from '../../../components/DataTable';
import PageHeader from '../../../components/PageHeader';
import { getCopiesQuietly } from '../../../api/copies';
import { getEventCatalogUpTo, getEventGroup, getEventHistory, getEventStatsHistory, getEventTransport, getEventSubscribers, getSubscriberStats, isMissing, typePath, type EventCatalogItem, type EventSubscriber, type StatsPoint, type SubscriberStats } from '../../../api/events';
import { matchesPattern } from '../../../context/WebSocketContext';
import { useExtensions } from '../../../context/ExtensionsContext';
import { useApi } from '../../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import ConsumerCopies from '../../copies/ConsumerCopies';
import { DeadLetters } from '../DeliveryTab';
import { kindLabel, consolePath } from '../map/subscriberText';
import GroupActions from '../queues/GroupActions';
import SourceName from '../SourceName';
import { shortSource } from '../sourceNames';
import RecentEvents from '../stats/RecentEvents';
import { backlogChart, cutLast, formatCount, formatRate, rangeSeconds, rangeWindow, rateChart } from '../stats/model';
import { useRangeAndRefresh } from '../stats/refresh';
import { serve, valueOf } from '../stats/served';
import { usePoll } from '../stats/usePoll';
import { Breadcrumb, CARD, Panel, RangeControl, RefreshControl, StatsChart, Tile } from '../stats/ui';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** The declared types a pattern matches, paged in the URL (`mtpage`), each opening its page. */
function MatchedTypes({ patterns, catalog }: { patterns: string[]; catalog: EventCatalogItem[] }) {
  const { t } = useI18n();
  const paging = useSearchPaging({ prefix: 'mt', sizes: [10, 25, 50, 100] });
  const types = catalog.filter(c => patterns.some(p => matchesPattern(p, c.type))).sort((a, b) => a.type.localeCompare(b.type));
  useClampSearchPage(paging, types.length);
  const page = pageOrSlice<EventCatalogItem>(types, paging.page + 1, paging.pageSize);
  return (
    <Panel title={t('eventsStats.matchedTypes')} actions={<span className="text-xs text-subtle">{t('eventsStats.matchedCount', { count: types.length })}</span>}>
      <DataTable<EventCatalogItem>
        plain
        data={page.items}
        keyExtractor={c => c.type}
        emptyMessage={<EmptyState message={t('eventsStats.matchedNone')} />}
        columns={[
          { key: 'type', header: t('eventsAdmin.colType'), render: c => <Link to={typePath(c.type)} className="font-mono text-xs text-accent hover:underline break-all">{c.type}</Link> },
          { key: 'source', header: t('eventsAdmin.colSource'), className: 'hidden sm:table-cell', render: c => <SourceName name={c.source} className="text-xs text-muted" /> },
          { key: 'description', header: t('eventsAdmin.colDescription'), className: 'hidden md:table-cell', render: c => <span className="text-xs text-muted">{c.description ?? ''}</span> },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={page.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </Panel>
  );
}

/**
 * The page of one subscriber (`/events/subscribers/<key>`, `events:admin`): what it is (kind, title, source, group, the link to its flow or
 * job), the patterns it listens to and the declared types they match, its numbers and charts, its last error, its dead letters with
 * Replay and Discard, and the recent events of the types it matches (what was offered to it, not a delivery log).
 */
export default function SubscriberPage() {
  const { t, formatNumber, formatDate } = useI18n();
  const { key: routed = '' } = useParams();
  const key = usePathSegment('/events/subscribers/', routed);
  const [params] = useSearchParams();
  const from = params.get('from') ?? 'overview';
  const { hasPermission } = useExtensions();
  const canAdmin = hasPermission('events:admin');
  const { range, refresh, setRange, setRefresh } = useRangeAndRefresh();
  const [tick, setTick] = useState(0);

  const entries = useApi(async () => {
    if (!canAdmin) return null;
    try {
      const answer = await getEventSubscribers({ page: 1, size: 500 });
      return { items: answer.items.filter(s => s.key === key), incomplete: answer.incomplete === true };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }, [key, canAdmin]);
  // Sockets are not counted one by one (their numbers are the totals'), so nothing is asked for them
  const first: EventSubscriber | undefined = entries.data?.items[0];
  const counted = canAdmin && !!entries.data && first?.kind !== 'socket';
  const stats = useApi(() => (counted ? serve<SubscriberStats>(getSubscriberStats(key)) : Promise.resolve({ kind: 'unsupported' as const })), [key, counted]);
  // The subscriber's own answer holds the last hour; only a longer range asks the history (which has the busiest subscribers only)
  const history = useApi(() => (counted && range === '24h' ? serve(getEventStatsHistory({ ...rangeWindow(range, Date.now()), subscriber: key })) : Promise.resolve({ kind: 'unsupported' as const })), [key, range, counted]);
  const catalog = useApi(() => (canAdmin ? getEventCatalogUpTo(500).then(a => a.items, () => [] as EventCatalogItem[]) : Promise.resolve([] as EventCatalogItem[])), [canAdmin]);
  // Does a transport record what each subscriber received? Only a listed subscriber can be asked (the server answers 404 for the others)
  const recorded = useApi(() => (counted && !!first ? getEventHistory({ page: 1, size: 1, subscriber: key }).then(a => a.recorded === true, () => false) : Promise.resolve(false)), [key, counted, !!first]);

  const transport = useApi(() => (canAdmin ? getEventTransport() : Promise.resolve(null)), [canAdmin]);
  // The queue behind the key (a server with queues; `null` for an older one or a key that is no group): its state, limits and actions
  const queue = useApi(() => (canAdmin ? getEventGroup(key).then(info => ({ info })) : Promise.resolve({ info: null })), [key, canAdmin]);
  const info = queue.data?.info ?? null;
  // The copies, to name the ones that consume the group (nothing on a server without them)
  const copies = useApi(() => (canAdmin ? getCopiesQuietly() : Promise.resolve(null)), [canAdmin]);
  const canOperate = hasPermission('events:operate');
  usePoll(() => { setTick(n => n + 1); return Promise.all([stats.refresh(), history.refresh(), queue.refresh()]); }, refresh, canAdmin);
  const live = valueOf(stats.data);
  // A subscriber the list does not show (a group a plugin replaced by its flows or jobs) still has its pattern in the transport
  const groupPattern = transport.data?.groups.find(g => g.group === key)?.pattern;
  const patterns = [...new Set((entries.data?.items ?? []).map(s => s.pattern)), ...(!first && groupPattern ? [groupPattern] : [])];
  const rangePoints: { points: StatsPoint[]; step: number } | null = (() => {
    const h = valueOf(history.data);
    if (h) return { points: h.points, step: h.step };
    return live ? { points: cutLast(live.points, rangeSeconds(range)), step: live.step } : null;
  })();
  const charts = rangePoints ? {
    rates: rateChart(rangePoints.points, rangePoints.step, { published: t('eventsStats.published'), delivered: t('eventsStats.delivered'), failed: t('eventsStats.failed') }, ['delivered', 'failed']),
    backlog: backlogChart(rangePoints.points, rangePoints.step, { pending: t('eventsStats.pending'), inFlight: t('eventsStats.inFlight'), dead: t('eventsStats.dead') }),
  } : null;

  if (!canAdmin) return <div><PageHeader title={t('nav.events')} /><div className="p-4 sm:p-6"><NoAccessState permission="events:admin" /></div></div>;
  if ((entries.loading && !entries.data) || (stats.loading && !stats.data)) return <SkeletonPage label={key} />;
  if (entries.error && !entries.data) return <div><PageHeader title={key} /><div className="p-4 sm:p-6"><ErrorState title={t('eventsStats.subscriberFailed')} error={entries.error} onRetry={entries.refetch} /></div></div>;

  const kind = first?.kind ?? live?.kind;
  const title = first?.title ?? live?.title ?? first?.id ?? live?.id ?? first?.group ?? live?.group ?? first?.pattern ?? key;
  const source = first?.source ?? live?.source;
  const group = first?.group ?? live?.group ?? info?.group;
  const known = !!first || !!live || !!info;
  const flowOrJob = consolePath(first?.link) ?? undefined;
  const count = (n: number) => formatCount(n, formatNumber);
  const rows = entries.data?.items ?? [];
  const times = rows.length > 1 ? rows.length : first?.count ?? 1;
  return (
    <div>
      <PageHeader
        title={title}
        subtitle={kind ? `${kindLabel(kind, t)}${source ? ` · ${shortSource(source)}` : ''}` : undefined}
        actions={flowOrJob ? <Link to={flowOrJob} className={BUTTON}>{t(kind === 'job' ? 'eventsStats.openJob' : 'eventsStats.openFlow')}</Link> : undefined}
      />
      <div className="p-4 sm:p-6 space-y-4 min-w-0">
        <Breadcrumb from={from} current={key} />
        {!known && <EmptyState message={t('eventsStats.subscriberUnknown', { key })} />}

        {known && (
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-xs">
            {kind && <div><dt className="text-subtle">{t('eventsStats.kind')}</dt><dd className="text-text">{kindLabel(kind, t)}{kind === 'handler' && times > 1 ? ` ×${times}` : ''}</dd></div>}
            {source !== undefined && <div><dt className="text-subtle">{t('eventsAdmin.colSource')}</dt><dd className="font-mono text-text"><SourceName name={source} /></dd></div>}
            {group && <div><dt className="text-subtle">{t('eventsAdmin.colGroup')}</dt><dd className="font-mono text-text">{group}</dd></div>}
            {patterns.length > 0 && <div><dt className="text-subtle">{t('eventsStats.listensTo')}</dt><dd className="flex flex-wrap gap-1">{patterns.map(p => <span key={p} className="rounded-full bg-control px-2 py-0.5 font-mono text-text">{p}</span>)}</dd></div>}
            {first?.kind === 'flow-wait' && <div><dt className="text-subtle">{t('eventsStats.waitingRuns')}</dt><dd className="text-text">{first.count ?? 0}</dd></div>}
            {first?.kind === 'socket' && <div><dt className="text-subtle">{t('eventsStats.connections')}</dt><dd className="text-text"><Link to="/events?tab=connections" className="text-accent hover:underline">{first.count ?? 0}</Link></dd></div>}
            {(first?.system || info?.system) && <div className="self-end"><Badge variant="info">{t('eventsAdmin.mapSystem')}</Badge></div>}
            {info && <div><dt className="text-subtle">{t('eventsQueues.colLimits')}</dt><dd className="text-text">{t('eventsQueues.limitParallel', { count: info.parallel })}{info.ratePerSecond !== undefined && ` · ${t('eventsQueues.limitRate', { rate: formatNumber(info.ratePerSecond) })}`}</dd></div>}
            {info && <div><dt className="text-subtle">{t('eventsQueues.colConsumers')}</dt><dd className="text-text"><ConsumerCopies group={info.group} consumers={info.consumers} copies={copies.data ?? null} list /></dd></div>}
          </dl>
        )}
        {first?.kind === 'socket' && <p className="text-xs text-muted">{t('eventsStats.socketNote')}</p>}
        {first?.title && first.title !== title && <p className="text-sm text-text">{first.title}</p>}

        {info && <GroupActions group={info} canOperate={canOperate} onChanged={() => { queue.refresh(); stats.refresh(); setTick(n => n + 1); }} />}

        <div className="flex flex-wrap items-center justify-end gap-2"><RangeControl value={range} onChange={setRange} /><RefreshControl value={refresh} onChange={setRefresh} /></div>
        {stats.data && stats.data.kind !== 'ok' && <div role="note" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t(stats.data.kind === 'off' ? 'eventsStats.off' : first?.kind === 'socket' ? 'eventsStats.noSocketNumbers' : 'eventsStats.unsupportedSubscriber')}</div>}

        {live && (
          <>
            <div data-testid="subscriber-tiles" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
              <Tile label={t('eventsStats.delivered')} value={count(live.delivered)} hint={formatRate(live.rate, formatNumber)} />
              <Tile label={t('eventsStats.failed')} value={count(live.failed)} tone={live.failed > 0 ? 'error' : undefined} />
              <Tile label={t('eventsStats.retried')} value={count(live.retried)} />
              <Tile label={t('eventsStats.deadLettered')} value={count(live.deadLettered)} tone={live.deadLettered > 0 ? 'error' : undefined} />
              <Tile label={t('eventsStats.pending')} value={count(live.pending)} tone={live.pending > 0 ? 'warning' : undefined} />
              <Tile label={t('eventsStats.inFlight')} value={count(live.inFlight)} />
              <Tile label={t('eventsStats.dead')} value={count(live.dead)} tone={live.dead > 0 ? 'error' : undefined} />
              <Tile label={t('eventsStats.lastDelivered')} value={live.lastDeliveredAt ? formatDate(live.lastDeliveredAt, { timeStyle: 'short' }) : '—'} hint={live.lastDeliveredAt ? formatDate(live.lastDeliveredAt, { dateStyle: 'medium' }) : undefined} />
            </div>
            {live.lastError && (
              <section aria-label={t('eventsStats.lastError')} className={`${CARD} p-4 space-y-1 border-error/40`}>
                <h3 className="text-sm font-semibold text-heading">{t('eventsStats.lastError')}{live.lastFailedAt && <span className="ml-2 text-xs font-normal text-subtle">{formatDate(live.lastFailedAt, { dateStyle: 'medium', timeStyle: 'medium' })}</span>}</h3>
                <p className="text-xs text-error font-mono break-words">{live.lastError}</p>
              </section>
            )}
            <div className="grid gap-3 grid-cols-1 xl:grid-cols-2 items-start">
              <StatsChart title={t('eventsStats.chartDelivery')} data={charts?.rates ?? null} loading={history.loading} empty={t('eventsStats.chartEmpty')} height={160} />
              <StatsChart title={t('eventsStats.chartBacklog')} data={charts?.backlog ?? null} loading={history.loading} empty={t('eventsStats.backlogEmpty')} height={160} />
            </div>
          </>
        )}

        {group && <DeadLetters key={group} group={group} system={info?.system} bulk={!info} onChanged={() => { stats.refresh(); queue.refresh(); }} />}

        {patterns.length > 0 && <MatchedTypes patterns={patterns} catalog={catalog.data ?? []} />}

        {patterns.length > 0 && first?.kind !== 'socket' && (
          <RecentEvents
            key={String(recorded.data)}
            type={recorded.data ? undefined : patterns[0]}
            subscriber={recorded.data ? key : undefined}
            title={t('eventsStats.recentForSubscriber')}
            note={recorded.data ? undefined : t('eventsStats.notRecorded')}
            showType
            refreshKey={tick}
          />
        )}
      </div>
    </div>
  );
}
