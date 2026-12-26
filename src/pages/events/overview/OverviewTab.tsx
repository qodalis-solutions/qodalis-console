import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../../components/Badge';
import Select from '../../../components/Select';
import { getCopiesQuietly } from '../../../api/copies';
import DataTable from '../../../components/DataTable';
import { errorParts, getEventStats, getEventStatsHistory, getScheduledOrNull, subscriberPath, typePath, type EventStats, type EventTransportInfo, type StatsHistory, type SubscriberStatsRow, type TypeStatsRow } from '../../../api/events';
import { useApi } from '../../../hooks/useApi';
import { useI18n } from '../../../i18n';
import ProblemList from '../../copies/ProblemList';
import { copyNames } from '../../copies/model';
import { kindLabel } from '../map/subscriberText';
import SourceName from '../SourceName';
import { backlogChart, formatCount, formatRate, needsAttention, pendingByKey, rangeWindow, rateChart, type AttentionReason } from '../stats/model';
import { useRangeAndRefresh } from '../stats/refresh';
import { serve, valueOf, type Served } from '../stats/served';
import { usePoll } from '../stats/usePoll';
import { Panel, RangeControl, RefreshControl, StatsChart, Tile } from '../stats/ui';

/** The card of the events that wait for their time: how many and when the next is due; absent on a server (or transport) without delayed events. */
function ScheduledTile({ refreshKey }: { refreshKey: unknown }) {
  const { t, formatNumber, formatRelative } = useI18n();
  const scheduled = useApi(() => getScheduledOrNull({ page: 1, size: 1 }).then(answer => ({ answer })), [refreshKey]);
  const answer = scheduled.data?.answer;
  if (!answer) return null;
  const next = answer.items[0];
  return (
    <Tile
      label={t('eventsQueues.scheduledCard')}
      value={formatNumber(answer.total)}
      hint={next ? t('eventsQueues.scheduledNext', { when: formatRelative(next.notBefore) }) : t('eventsQueues.scheduledNone')}
      to="/events?tab=queues&view=scheduled"
      title={t('eventsQueues.scheduledTitle')}
    />
  );
}

const REASON_KEY: Record<AttentionReason, 'reasonDead' | 'reasonFailing' | 'reasonBacklog'> = { dead: 'reasonDead', failing: 'reasonFailing', backlog: 'reasonBacklog' };

/**
 * The Events Overview (`events:admin`), in the manner of RabbitMQ's: tiles of what is happening now, rates and backlog over a
 * range, the busiest types and the subscribers that need a look; every row opens its page. On a server without the numbers
 * (404) or with them off it shows the tiles the transport can fill and says so.
 */
export default function OverviewTab({ transport }: { transport: EventTransportInfo | null }) {
  const { t, formatNumber, formatDate } = useI18n();
  const { range, refresh, setRange, setRefresh } = useRangeAndRefresh();
  // The pending counts of the last answer, to tell a backlog that grows from one that stays (read in the fetch, never while rendering)
  const lastPending = useRef<ReadonlyMap<string, number> | undefined>(undefined);
  // `copy` in the URL: one copy's own numbers instead of the sum over the copies (29.1); a copy that is gone falls back to all of them
  const [params, setParams] = useSearchParams();
  const copy = params.get('copy') ?? '';
  // `systypes=1` in the URL: the system (internal) types are listed among the busiest too
  const showSystem = params.get('systypes') === '1';
  const copies = useApi(getCopiesQuietly, []);
  const stats = useApi(async () => {
    let unknownCopy = false;
    // The server forgets a copy two minutes after its last heartbeat (404 `unknown_copy`): the numbers of everyone are shown, and the page says so
    const request = getEventStats({ types: 10, subscribers: 100, copy: copy || undefined, internal: showSystem ? undefined : false }).catch((error: unknown) => {
      if (!copy || errorParts(error).code !== 'unknown_copy') throw error;
      unknownCopy = true;
      return getEventStats({ types: 10, subscribers: 100, internal: showSystem ? undefined : false });
    });
    const served = await serve<EventStats>(request);
    const previous = lastPending.current;
    if (served.kind === 'ok') lastPending.current = pendingByKey(served.value.subscribers);
    return { served, previous, at: Date.now(), unknownCopy };
  }, [copy, showSystem]);
  const history = useApi<Served<StatsHistory>>(() => serve(getEventStatsHistory(rangeWindow(range, Date.now()))), [range]);
  const live = valueOf(stats.data?.served);
  usePoll(() => Promise.all([stats.refresh(), history.refresh(), copies.refresh()]), refresh);
  const setSystem = (next: boolean) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next) out.set('systypes', '1');
    else out.delete('systypes');
    return out;
  }, { replace: true });
  const setCopy = (next: string) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next) out.set('copy', next);
    else out.delete('copy');
    return out;
  }, { replace: true });
  const copyList = copies.data?.items ?? [];
  const names = copyNames(copyList);

  const attention = live && stats.data ? needsAttention(live.subscribers, stats.data.at, stats.data.previous).slice(0, 10) : [];
  const points = valueOf(history.data)?.points ?? [];
  const step = valueOf(history.data)?.step ?? 10;
  const rates = rateChart(points, step, { published: t('eventsStats.published'), delivered: t('eventsStats.delivered'), failed: t('eventsStats.failed') });
  const backlog = backlogChart(points, step, { pending: t('eventsStats.pending'), inFlight: t('eventsStats.inFlight'), dead: t('eventsStats.dead') });

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {copyList.length > 1 && (
        <Select
          label={t('copies.selectCopy')}
          width="auto"
          value={copyList.some(c => c.instanceId === copy) ? copy : ''}
          onChange={setCopy}
          options={[{ value: '', label: t('copies.allCopies') }, ...copyList.map(c => ({ value: c.instanceId, label: `${names.get(c.instanceId)}${c.self ? ` (${t('copies.thisCopy')})` : ''}` }))]}
        />
      )}
      {stats.data && <span className="text-[11px] text-subtle mr-auto sm:mr-2">{t('eventsStats.updated', { time: formatDate(stats.data.at, { timeStyle: 'medium' }) })}</span>}
      <RangeControl value={range} onChange={setRange} />
      <RefreshControl value={refresh} onChange={setRefresh} />
    </div>
  );

  if (stats.loading && !stats.data) {
    return <div className="space-y-4" data-testid="events-overview"><div className="flex justify-end">{controls}</div><SkeletonTable rows={4} columns={4} /></div>;
  }
  if (!stats.data) {
    return <ErrorState title={t('eventsStats.failedTitle')} error={stats.error} onRetry={stats.refetch} />;
  }

  const kind = stats.data.served.kind;
  const groups = transport?.groups ?? [];
  const sum = (pick: (g: (typeof groups)[number]) => number) => groups.reduce((n, g) => n + pick(g), 0);
  const count = (n: number) => formatCount(n, formatNumber);

  return (
    <div className="space-y-4 min-w-0" data-testid="events-overview">
      <div className="flex flex-wrap items-center justify-end gap-2">{controls}</div>
      {kind !== 'ok' && <div role="note" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t(kind === 'off' ? 'eventsStats.off' : 'eventsStats.unsupported')}</div>}
      {stats.data.unknownCopy && <div role="note" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t('copies.unknownCopy')}</div>}
      {live && typeof live.copies === 'number' && live.copies > 1 && <div role="note" data-testid="copies-sum-note" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{t('copies.summedNote', { copies: live.copies })}</div>}
      {live && typeof live.copies === 'number' && copy && !stats.data.unknownCopy && live.copies === 1 && <div role="note" data-testid="copies-one-note" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{t('copies.oneCopyNote', { copy: names.get(live.instanceId) ?? live.instanceId.slice(0, 8) })}</div>}
      {live && typeof live.copies !== 'number' && live.instances > 1 && <div role="note" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{t('eventsStats.copiesNote', { copies: live.instances })}</div>}

      <div data-testid="events-tiles" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {live ? (
          <>
            <Tile label={t('eventsStats.tilePublished')} value={formatRate(live.totals.rates.published, formatNumber)} hint={t('eventsStats.totalSince', { count: count(live.totals.published) })} />
            <Tile label={t('eventsStats.tileDelivered')} value={formatRate(live.totals.rates.delivered, formatNumber)} hint={t('eventsStats.totalSince', { count: count(live.totals.delivered) })} />
            <Tile label={t('eventsStats.tileFailing')} value={formatRate(live.totals.rates.failed, formatNumber)} hint={t('eventsStats.totalSince', { count: count(live.totals.failed) })} tone={live.totals.failed > 0 ? 'error' : undefined} />
            <Tile label={t('eventsStats.tileBacklog')} value={count(live.totals.pending + live.totals.inFlight)} hint={t('eventsStats.backlogHint', { pending: live.totals.pending, inFlight: live.totals.inFlight })} tone={live.totals.pending > 0 ? 'warning' : undefined} />
            <Tile label={t('eventsStats.tileDead')} value={count(live.totals.dead)} tone={live.totals.dead > 0 ? 'error' : undefined} to={live.totals.dead > 0 ? '/events?tab=queues' : undefined} hint={t('eventsStats.deadHint')} />
            <Tile label={t('eventsStats.tileConnections')} value={count(live.totals.connections)} hint={t('eventsStats.socketsHint', { sent: count(live.totals.socketsSent), dropped: count(live.totals.socketsDropped) })} to="/events?tab=connections" />
            <Tile label={t('eventsStats.tileCopies')} value={count(copyList.length > 0 ? copyList.length : live.instances)} hint={copyList.length > 0 ? t('copies.tileHint', { problems: copies.data?.problems.length ?? 0 }) : live.instanceId.slice(0, 8)} title={live.instanceId} tone={(copies.data?.problems.length ?? 0) > 0 ? 'warning' : undefined} to={copyList.length > 0 ? '/system/server' : undefined} />
            <Tile label={t('eventsStats.tileTransport')} value={transport?.name ?? '—'} hint={transport ? t(transport.durable ? 'eventsAdmin.durable' : 'eventsAdmin.notDurableBadge') : undefined} to={transport ? '/events?tab=queues' : undefined} />
            <ScheduledTile refreshKey={stats.data.at} />
          </>
        ) : (
          <>
            <Tile label={t('eventsStats.tileBacklog')} value={transport ? count(sum(g => g.pending + g.inFlight)) : '—'} hint={transport ? t('eventsStats.backlogHint', { pending: sum(g => g.pending), inFlight: sum(g => g.inFlight) }) : undefined} />
            <Tile label={t('eventsStats.tileDead')} value={transport ? count(sum(g => g.dead)) : '—'} tone={sum(g => g.dead) > 0 ? 'error' : undefined} to={transport && sum(g => g.dead) > 0 ? '/events?tab=queues' : undefined} />
            <Tile label={t('eventsStats.tileCopies')} value={copyList.length > 0 ? count(copyList.length) : transport?.instances !== undefined ? count(transport.instances) : '—'} to={copyList.length > 0 ? '/system/server' : undefined} />
            <Tile label={t('eventsStats.tileTransport')} value={transport?.name ?? '—'} hint={transport ? t(transport.durable ? 'eventsAdmin.durable' : 'eventsAdmin.notDurableBadge') : undefined} to={transport ? '/events?tab=queues' : undefined} />
            <ScheduledTile refreshKey={stats.data.at} />
          </>
        )}
      </div>

      {live && (
        <>
          <div className="grid gap-3 grid-cols-1 xl:grid-cols-2">
            <StatsChart title={t('eventsStats.chartRates')} data={rates} loading={history.loading} empty={history.error && !history.data ? t('eventsStats.historyFailed') : t('eventsStats.chartEmpty')} />
            <StatsChart title={t('eventsStats.chartBacklog')} data={backlog} loading={history.loading} empty={t('eventsStats.backlogEmpty')} />
          </div>
          <div className="grid gap-3 grid-cols-1 xl:grid-cols-2">
            <Panel title={t('eventsStats.busiestTypes')} actions={<div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs text-text">
                <input type="checkbox" checked={showSystem} onChange={e => setSystem(e.target.checked)} className="accent-primary" />
                {t('eventsStats.showSystemTypes')}
              </label>
              <Link to="/events?tab=catalog" className="text-xs text-accent hover:underline">{t('eventsStats.openCatalog')}</Link>
            </div>}>
              <DataTable<TypeStatsRow>
                plain
                data={showSystem ? live.types : live.types.filter(r => !r.internal)}
                keyExtractor={r => r.type}
                emptyMessage={<EmptyState message={t('eventsStats.typesEmpty')} />}
                columns={[
                  { key: 'type', header: t('eventsAdmin.colType'), className: 'whitespace-nowrap', render: r => <span className="inline-flex items-baseline gap-2"><Link to={typePath(r.type, 'overview')} className="font-mono text-xs text-accent hover:underline">{r.type}</Link>{r.internal && <Badge variant="info">{t('eventsAdmin.mapSystem')}</Badge>}</span> },
                  { key: 'published', header: t('eventsStats.published'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{count(r.published)}</span> },
                  { key: 'delivered', header: t('eventsStats.delivered'), className: 'text-right hidden sm:table-cell', render: r => <span className="tabular-nums text-xs">{count(r.delivered)}</span> },
                  { key: 'rate', header: t('eventsStats.rate'), className: 'text-right', render: r => <span className="tabular-nums text-xs whitespace-nowrap">{formatRate(r.rate, formatNumber)}</span> },
                  { key: 'last', header: t('eventsStats.lastPublished'), className: 'hidden 2xl:table-cell whitespace-nowrap', render: r => <span className="text-xs text-muted">{r.lastPublishedAt ? formatDate(r.lastPublishedAt, { timeStyle: 'medium' }) : '—'}</span> },
                ]}
              />
            </Panel>
            <Panel title={t('eventsStats.needsAttention')}>
              {(copies.data?.problems.length ?? 0) > 0 && <div data-testid="attention-copies" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3"><ProblemList problems={copies.data!.problems} /></div>}
              <DataTable<{ row: SubscriberStatsRow; reasons: AttentionReason[] }>
                plain
                data={attention}
                keyExtractor={r => r.row.key}
                emptyMessage={<EmptyState message={t('eventsStats.attentionNone')} />}
                columns={[
                  {
                    key: 'subscriber',
                    header: t('eventsStats.subscriber'),
                    render: r => (
                      <div className="min-w-0">
                        <Link to={subscriberPath(r.row.key, 'overview')} className="text-xs text-accent hover:underline break-all">{r.row.title ?? r.row.group ?? r.row.key}</Link>
                        <div className="text-[11px] text-subtle"><span>{kindLabel(r.row.kind, t)}</span> · <SourceName name={r.row.source} /></div>
                      </div>
                    ),
                  },
                  { key: 'why', header: t('eventsStats.why'), render: r => <div className="flex flex-wrap gap-1">{r.reasons.map(x => <Badge key={x} variant={x === 'backlog' ? 'warning' : 'error'}>{t(`eventsStats.${REASON_KEY[x]}`)}</Badge>)}</div> },
                  { key: 'dead', header: t('eventsStats.dead'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{count(r.row.dead)}</span> },
                  { key: 'failed', header: t('eventsStats.failed'), className: 'text-right hidden sm:table-cell', render: r => <span className="tabular-nums text-xs">{count(r.row.failed)}</span> },
                  { key: 'pending', header: t('eventsStats.pending'), className: 'text-right hidden sm:table-cell', render: r => <span className="tabular-nums text-xs">{count(r.row.pending)}</span> },
                ]}
              />
            </Panel>
          </div>
          <p className="text-[11px] text-subtle">{t(typeof live.copies === 'number' && live.copies > 1 ? 'copies.sinceSummed' : 'eventsStats.sinceNote', { since: formatDate(live.since, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
        </>
      )}
    </div>
  );
}
