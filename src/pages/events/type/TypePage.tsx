import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { usePathSegment } from '../../../hooks/usePathSegment';
import { EmptyState, ErrorState, NoAccessState, SkeletonPage } from '@qodalis/console-kit';
import Badge from '../../../components/Badge';
import MonoPanel from '../../../components/MonoPanel';
import PageHeader from '../../../components/PageHeader';
import { getEventCatalog, getEventStatsHistory, getEventSubscribers, getTypeStats, isMissing, type EventCatalogItem, type EventSubscriber, type StatsPoint, type TypeStats } from '../../../api/events';
import { useExtensions } from '../../../context/ExtensionsContext';
import { useApi } from '../../../hooks/useApi';
import { useI18n } from '../../../i18n';
import { Fields } from '../CatalogTab';
import { audienceText } from '../eventModel';
import MapDiagram from '../map/MapDiagram';
import MapList from '../map/MapList';
import { MIN_DIAGRAM_WIDTH } from '../map/mapLayout';
import { buildMap } from '../map/mapModel';
import { useWidth } from '../map/useWidth';
import PublishDialog from '../PublishDialog';
import ScheduledList from '../queues/ScheduledList';
import SourceName from '../SourceName';
import RecentEvents from '../stats/RecentEvents';
import { cutLast, formatCount, formatRate, rangeSeconds, rangeWindow, rateChart } from '../stats/model';
import { useRangeAndRefresh } from '../stats/refresh';
import { serve, valueOf } from '../stats/served';
import { usePoll } from '../stats/usePoll';
import { Breadcrumb, CARD, Panel, RangeControl, RefreshControl, StatsChart, Tile } from '../stats/ui';

const NONE: EventSubscriber[] = [];
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * The page of one event type (`/events/types/<type>`, `events:read`): who publishes it and who may see it, its fields and sample,
 * its numbers and rate chart (`events:admin`, a server that has them), its bindings drawn (publisher → type → each subscriber that
 * matches), its latest events and Publish a test event.
 */
export default function TypePage() {
  const { t, formatNumber, formatDate } = useI18n();
  const { type: routed = '' } = useParams();
  const type = usePathSegment('/events/types/', routed);
  const [params] = useSearchParams();
  const from = params.get('from') ?? 'catalog';
  const { hasPermission } = useExtensions();
  const canRead = hasPermission('events:read');
  const canAdmin = hasPermission('events:admin');
  const canPublish = hasPermission('events:publish');
  const { range, refresh, setRange, setRefresh } = useRangeAndRefresh();
  const [publishing, setPublishing] = useState<EventCatalogItem | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { ref, width } = useWidth<HTMLDivElement>();

  const entry = useApi(async () => {
    if (!canRead) return null;
    const answer = await getEventCatalog({ page: 1, size: 100, q: type });
    return answer.items.find(i => i.type === type) ?? null;
  }, [type, canRead]);
  const stats = useApi(() => (canAdmin ? serve<TypeStats>(getTypeStats(type)) : Promise.resolve({ kind: 'unsupported' as const })), [type, canAdmin]);
  // The type's own answer holds the last hour; only a longer range asks the history (which has the busiest types only)
  const history = useApi(() => (canAdmin && range === '24h' ? serve(getEventStatsHistory({ ...rangeWindow(range, Date.now()), type })) : Promise.resolve({ kind: 'unsupported' as const })), [type, range, canAdmin]);
  const reacting = useApi(async () => {
    if (!canAdmin) return null;
    try {
      return await getEventSubscribers({ type, size: 500 });
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }, [type, canAdmin]);
  usePoll(() => { setTick(n => n + 1); return Promise.all([stats.refresh(), history.refresh(), reacting.refresh()]); }, refresh, canAdmin);

  const item = entry.data ?? null;
  const subscribers: EventSubscriber[] = reacting.data?.items ?? NONE;
  const model = buildMap([item ?? { type, source: '' }], subscribers, { q: '', source: '', kind: '', live: false, system: true, single: true });
  const live = valueOf(stats.data);
  // The history route has the busiest types only; any other type has the last hour in its own answer
  const rangePoints: { points: StatsPoint[]; step: number } | null = (() => {
    const h = valueOf(history.data);
    if (h) return { points: h.points, step: h.step };
    return live ? { points: cutLast(live.points, rangeSeconds(range)), step: live.step } : null;
  })();
  const chart = rangePoints ? rateChart(rangePoints.points, rangePoints.step, { published: t('eventsStats.published'), delivered: t('eventsStats.delivered'), failed: t('eventsStats.failed') }, ['published', 'delivered']) : null;

  if (!canRead) return <div><PageHeader title={t('nav.events')} /><div className="p-4 sm:p-6"><NoAccessState permission="events:read" /></div></div>;
  if (entry.loading && !entry.data && !entry.error) return <SkeletonPage label={type} />;
  if (entry.error && !entry.data) return <div><PageHeader title={type} /><div className="p-4 sm:p-6"><ErrorState title={t('eventsStats.typeFailed')} error={entry.error} onRetry={entry.refetch} /></div></div>;

  const narrow = width > 0 && width < MIN_DIAGRAM_WIDTH;
  const audience = audienceText(item?.audience, t);
  const known = !!item || !!live;
  const patternReactors = subscribers.length;
  return (
    <div>
      <PageHeader title={type} subtitle={item?.description} actions={<>
        {canPublish && item && <button type="button" className={`${BUTTON} disabled:opacity-50`} disabled={!item.publishable} aria-describedby={item.publishable ? undefined : 'publish-why'} onClick={() => setPublishing(item)}>{t('eventsAdmin.publishTest')}</button>}
        <Link to={`/events?${new URLSearchParams({ tab: 'catalog', cq: type, ctype: type })}`} className={BUTTON}>{t('eventsAdmin.mapOpenType')}</Link>
      </>} />
      <div className="p-4 sm:p-6 space-y-4 min-w-0">
        <Breadcrumb from={from} current={type} />
        {canPublish && item && !item.publishable && <p id="publish-why" className="text-xs text-muted">{t('eventsQueues.publishNotAllowed')}</p>}
        {note && <div role="status" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{note}</div>}
        {!known && stats.data?.kind !== 'unsupported' && <EmptyState message={t('eventsStats.typeUnknown', { type })} />}
        {!item && <p className="text-xs text-muted">{t('eventsStats.typeNotDeclared')}</p>}

        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-xs">
          {item?.source !== undefined && <div><dt className="text-subtle">{t('eventsStats.publishedBy')}</dt><dd className="font-mono text-text"><SourceName name={item.source} /></dd></div>}
          {audience && <div><dt className="text-subtle">{t('eventsAdmin.whoMaySee')}</dt><dd className="text-text">{audience}</dd></div>}
          {item?.group && <div><dt className="text-subtle">{t('eventsAdmin.colGroup')}</dt><dd className="text-text">{item.group}</dd></div>}
          <div className="flex flex-wrap items-center gap-1.5 self-end">
            {item?.local && <Badge variant="neutral">{t('eventsAdmin.local')}</Badge>}
            {item?.publishable && <Badge variant="info">{t('eventsAdmin.publishable')}</Badge>}
            {item?.triggers === false && <Badge variant="warning">{t('eventsAdmin.noTrigger')}</Badge>}
            {item?.history === false && <Badge variant="neutral">{t('eventsAdmin.noHistory')}</Badge>}
            {item?.custom && <Badge variant="success">{t('eventsAdmin.custom')}</Badge>}
          </div>
        </dl>

        {canAdmin && (
          <>
            <div className="flex flex-wrap items-center justify-end gap-2"><RangeControl value={range} onChange={setRange} /><RefreshControl value={refresh} onChange={setRefresh} /></div>
            {stats.data && stats.data.kind !== 'ok' && <div role="note" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t(stats.data.kind === 'off' ? 'eventsStats.off' : 'eventsStats.unsupportedType')}</div>}
            {live && (
              <div data-testid="type-tiles" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Tile label={t('eventsStats.published')} value={formatCount(live.published, formatNumber)} hint={t('eventsStats.sinceStart')} />
                <Tile label={t('eventsStats.delivered')} value={formatCount(live.delivered, formatNumber)} hint={t('eventsStats.deliveredHint')} />
                <Tile label={t('eventsStats.rate')} value={formatRate(live.rate, formatNumber)} hint={t('eventsStats.publishedPerSecond')} />
                <Tile label={t('eventsStats.lastPublished')} value={live.lastPublishedAt ? formatDate(live.lastPublishedAt, { timeStyle: 'short' }) : '—'} hint={live.lastPublishedAt ? formatDate(live.lastPublishedAt, { dateStyle: 'medium' }) : t('eventsStats.neverPublished')} />
              </div>
            )}
            {live && <StatsChart title={t('eventsStats.chartTypeRates')} data={chart} loading={history.loading || stats.loading} empty={t('eventsStats.chartEmpty')} height={160} />}
          </>
        )}

        <Panel title={t('eventsStats.bindings')} actions={<span className="text-xs text-subtle">{t('eventsStats.bindingsCount', { count: patternReactors })}</span>}>
          <div ref={ref}>
            {!canAdmin ? (
              <p className="text-xs text-muted">{t('eventsStats.bindingsNeedAdmin')}</p>
            ) : reacting.loading && !reacting.data ? null : reacting.data === null && !reacting.error ? (
              <p className="text-xs text-muted">{t('eventsStats.bindingsUnavailable')}</p>
            ) : reacting.error && !reacting.data ? (
              <ErrorState compact title={t('eventsAdmin.reactsFailed')} error={reacting.error} onRetry={reacting.refetch} />
            ) : narrow ? (
              <MapList model={model} />
            ) : (
              <div className="overflow-x-auto"><MapDiagram model={model} width={width} current={type} /></div>
            )}
            {reacting.data?.incomplete && <p className="text-xs text-warning mt-2">{t('eventsAdmin.mapIncomplete')}</p>}
          </div>
        </Panel>

        {(item?.schema || item?.sample !== undefined) && (
          <div className="grid gap-3 grid-cols-1 lg:grid-cols-2 items-start">
            {item?.schema && <div className={`${CARD} p-4`}><Fields schema={item.schema} /></div>}
            {item?.sample !== undefined && <Panel title={t('eventsAdmin.sample')}><MonoPanel lines={(JSON.stringify(item.sample, null, 2) ?? '').split('\n')} className="max-h-48" /></Panel>}
          </div>
        )}
        {item && !item.schema && item.sample === undefined && item.audience !== undefined && item.audience !== 'internal' && <p className="text-xs text-muted">{t('eventsAdmin.fieldsHidden')}</p>}

        <ScheduledList key={type} type={type} refreshKey={tick} />

        <RecentEvents type={type} title={t('eventsStats.latestEvents')} refreshKey={tick} />
      </div>
      {publishing && <PublishDialog item={publishing} onClose={() => setPublishing(null)} onPublished={info => { setPublishing(null); setNote(info?.scheduledFor ? t('eventsQueues.scheduledAs', { when: formatDate(info.scheduledFor, { dateStyle: 'medium', timeStyle: 'medium' }) }) : t('eventsAdmin.publishDone')); setTick(n => n + 1); stats.refresh(); }} />}
    </div>
  );
}
