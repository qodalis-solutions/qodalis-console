import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SearchBox, Badge, ChartCard, ChipList, ChartLegend, ColumnChart, DataTable, ErrorState, PageHeader, Pagination, Select, SkeletonChartCard, SkeletonList,
  SkeletonStatCards, SkeletonTable, StatCard, API_PAGE_SIZES, spreadTicks, errorText, useApi, useAsync, useConsole, useClampPage, useLiveReload, useQueryPaging, useQueryParams, useUserOptions,
} from '@qodalis/console-kit';
import { auditToCsv, formatProperties, getAllAuditEntries, getAudit, getAuditPage, getAuditStats, type AuditStatsAnswer } from './api';
import type { AuditEntryDto } from './types';
import { useI18n, type MessageKey } from './i18n';
import {
  AUDIT_KINDS, AUDIT_KIND_COLORS, AUDIT_RANGES, auditAllWindow, auditBucketWindow, auditEntryKind, auditKindCounts, auditRangeStart, auditStats, auditStatsOfEvents,
  bucketAudit, matchesAuditFilters, matchesAuditText, topValues,
  type AuditKind, type AuditRange, type AuditStats,
} from './auditInsights';
import AuditEventFacts from './AuditEventFacts';
import { DETAILED_EVENTS } from './auditEventDetails';

/** Entries one request may return (the servers' maximum). */
const MAX_ENTRIES = 1000;
/** Typing in a filter asks the server once it pauses. */
const FILTER_DELAY = 400;

const KIND_VARIANT: Record<AuditKind, 'error' | 'warning' | 'info' | 'neutral'> = {
  failure: 'error',
  removal: 'warning',
  access: 'info',
  other: 'neutral',
};

const KIND_LABELS: Record<AuditKind, MessageKey> = {
  failure: 'audit.kindFailure',
  removal: 'audit.kindRemoval',
  access: 'audit.kindAccess',
  other: 'audit.kindOther',
};

const INPUT = 'px-2.5 py-1.5 text-xs bg-field border border-field-border rounded-lg text-text placeholder:text-subtle w-40 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';

const STATS_GRID = 'grid grid-cols-2 lg:grid-cols-4 gap-4';
/** Without the actors card (a server that does not count them). */
const STATS_GRID_THREE = 'grid grid-cols-1 sm:grid-cols-3 gap-4';

/** The server's statistics of the filtered log, with the entries recorded today. */
interface StatsLoad {
  mode: 'stats';
  loadedAt: number;
  total: number;
  today: number;
  buckets: { start: number; end: number; count: number; counts?: Record<AuditKind, number> }[];
  byEvent: AuditStatsAnswer['byEvent'];
  actors?: number;
  byActor?: AuditStatsAnswer['byActor'];
}
/** The newest entries of the range, counted here (servers without `/audit/stats`). */
interface EntriesLoad {
  mode: 'entries';
  entries: AuditEntryDto[];
  loadedAt: number;
  full: boolean;
}
/** A chart column; `counts` by kind only when the entries were counted here. */
interface ChartBucket {
  start: number;
  end: number;
  total: number;
  counts?: Record<AuditKind, number>;
}
type CardStats = Omit<AuditStats, 'actors'> & { actors?: number };

const isRange = (value: string | null): value is AuditRange => AUDIT_RANGES.includes(value as AuditRange);

/** Waits for `value` to stop changing. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** The audit log: activity over time, who and what is most frequent, filters kept in the URL, CSV export. */
export default function AuditPage() {
  const { t, formatDate, formatNumber } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const users = useUserOptions();
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  const exportRunning = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [params, setParams] = useQueryParams();
  const event = params.get('event') ?? '';
  const actor = params.get('actor') ?? '';
  const user = params.get('user') ?? '';
  const text = params.get('q') ?? '';
  const range: AuditRange = isRange(params.get('range')) ? params.get('range') as AuditRange : '7d';
  const at = Number(params.get('at')) || null;
  // The server pages the table; page and size are kept in the URL, and a new filter or range goes back to the first page
  const paging = useQueryPaging();
  const { page, pageSize, setPage, setPageSize } = paging;

  const setParam = (name: string, value: string | null) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(name, value);
      else next.delete(name);
      if (name === 'range') next.delete('at');
      next.delete('page');
      return next;
    });
  };
  const filtersSet = !!(event || actor || user || text || at);
  const clear = () => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      ['event', 'actor', 'user', 'q', 'at', 'page'].forEach(name => next.delete(name));
      return next;
    });
  };

  // The charts, statistics and top lists come from the server's statistics (`/audit/stats`, counted over the whole
  // range, filtered by event, user, actor and text). A server without them: counted here over the newest entries of
  // the range (at most MAX_ENTRIES): the server filters by event and user (exactly) and time; the text search runs
  // over what it sent
  const serverQuery = useSettled(JSON.stringify({ event, actor, username: user, range }), FILTER_DELAY);
  // One clock per query: the statistics and the table ask for the same range (`from`/`to`), so their totals agree.
  // It restarts on a new filter and on every reload (`renewClock`, called before the loads start); read in the loads.
  const clock = useRef({ key: '', now: 0 });
  const clockKey = `${serverQuery}|${text}`;
  const clockNow = () => {
    if (clock.current.key !== clockKey) clock.current = { key: clockKey, now: Date.now() };
    return clock.current.now;
  };
  const renewClock = () => { clock.current = { key: '', now: 0 }; };
  // Set once the server answered 404: the next loads count the entries here without asking again
  const statsMissing = useRef(false);
  const [legacy, setLegacy] = useState(false);
  /** Statistics of the range from the server; null when it has none. `all` time starts at the log's oldest entry. */
  async function loadStats(query: { event: string; actor: string; username: string; range: AuditRange }, now: number): Promise<StatsLoad | null> {
    const filters = { event: query.event, actor: query.actor, username: query.username, q: text };
    const iso = (time: number) => new Date(time).toISOString();
    let window: { from: number; to: number; buckets: number };
    if (query.range === 'all') {
      const count = await getAuditStats(api, { ...filters, from: iso(0), to: iso(now + 1), buckets: 1 });
      if (!count) return null;
      if (count.total === 0) return { mode: 'stats', loadedAt: now, total: 0, today: 0, buckets: [], byEvent: [], actors: count.actors, byActor: count.byActor };
      let oldest = typeof count.oldest === 'number' ? count.oldest : undefined;
      if (oldest === undefined) {
        // A server that does not answer the oldest entry: the log is newest first, so its last entry is the oldest
        const last = await getAuditPage(api, { ...filters, to: iso(now + 1), page: count.total, size: 1 });
        oldest = last.items[0]?.timestamp;
      }
      window = auditAllWindow(oldest ?? now - 30 * 60_000, now);
    } else {
      window = auditBucketWindow(query.range, now);
    }
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    const [stats, today] = await Promise.all([
      getAuditStats(api, { ...filters, from: iso(window.from), to: iso(window.to), buckets: window.buckets }),
      getAuditStats(api, { ...filters, from: iso(Math.min(midnight, now - 1)), to: iso(now), buckets: 1 }),
    ]);
    if (!stats) return null;
    return {
      mode: 'stats', loadedAt: now, total: stats.total, today: today?.total ?? 0,
      buckets: stats.buckets.map(b => ({
        start: Date.parse(b.start), end: Date.parse(b.end), count: b.count,
        counts: Array.isArray(b.byEvent) ? auditKindCounts(b.byEvent) : undefined,
      })),
      byEvent: stats.byEvent, actors: stats.actors, byActor: stats.byActor,
    };
  }

  const { data, loading, error, refetch, refresh } = useAsync<StatsLoad | EntriesLoad>(async () => {
    const query = JSON.parse(serverQuery) as { event: string; actor: string; username: string; range: AuditRange };
    const now = clockNow();
    if (!statsMissing.current) {
      const stats = await loadStats(query, now);
      if (stats) return stats;
      statsMissing.current = true;
      setLegacy(true);
    }
    const start = auditRangeStart(query.range, now);
    const entries = await getAudit(api, {
      event: query.event, actor: query.actor, username: query.username,
      from: start !== null ? new Date(start).toISOString() : undefined,
      limit: MAX_ENTRIES,
    });
    // Servers before 1.0.0-beta.19 ignore `from`
    return { mode: 'entries', entries: start !== null ? entries.filter(e => e.timestamp >= start) : entries, loadedAt: now, full: entries.length >= MAX_ENTRIES };
  }, [api, serverQuery, legacy ? '' : text]);

  const statsData = data?.mode === 'stats' ? data : null;
  const entryData = data?.mode === 'entries' ? data : null;
  const matching = useMemo(() => (entryData?.entries ?? []).filter(e => matchesAuditText(e, text)), [entryData, text]);
  const buckets = useMemo<ChartBucket[]>(() => {
    if (statsData) return statsData.buckets.map(b => ({ start: b.start, end: b.end, total: b.count, counts: b.counts }));
    return entryData ? bucketAudit(matching, range, entryData.loadedAt) : [];
  }, [statsData, entryData, matching, range]);
  const picked = at !== null ? buckets.find(b => b.start === at) ?? null : null;
  const shown = picked ? matching.filter(e => e.timestamp >= picked.start && e.timestamp < picked.end) : matching;

  // The table: the server's page of the filtered log (event, actor, user, text, the range or the picked column)
  const pickedStart = picked?.start ?? null;
  const listKey = JSON.stringify([serverQuery, text, pickedStart, page, pageSize]);
  /** The filters of the table's request (without the page): what the export covers too. */
  function filteredQuery() {
    const query = JSON.parse(serverQuery) as { event: string; actor: string; username: string; range: AuditRange };
    // The same window as the statistics' (`all` time has no bounds)
    const window = query.range === 'all' ? null : auditBucketWindow(query.range, clockNow());
    const from = picked ? picked.start : window?.from;
    const to = picked ? picked.end : window?.to;
    return {
      event: query.event, actor: query.actor, username: query.username, q: text,
      from: from !== undefined ? new Date(from).toISOString() : undefined,
      to: to !== undefined ? new Date(to).toISOString() : undefined,
    };
  }
  const { data: list, error: listError, refetch: refetchList, refresh: refreshList } = useAsync(async () => {
    // A picked column is known once the chart is: wait for it
    if (at !== null && !picked) return null;
    return getAuditPage(api, { ...filteredQuery(), page: page + 1, size: pageSize });
  }, [api, listKey]);
  useClampPage(paging, list?.total);
  // New entries of the filtered list: reload while the newest page is shown; on later pages the rows would shift
  // under the reader, so the reload waits until they return to the first page
  useLiveReload('audit:recorded', () => { renewClock(); refresh(); refreshList(); }, {
    filter: entry => matchesAuditFilters(entry, { event, actor, user }),
    paused: page > 0,
  });

  const pageEntries = list?.items ?? [];
  // Split by kind when the entries were counted here or every column of the server's answer came with its events
  const splitByKind = !statsData || (buckets.length > 0 && buckets.every(b => b.counts));
  const kindCounts = useMemo(() => {
    const counts: Record<AuditKind, number> = { failure: 0, removal: 0, access: 0, other: 0 };
    if (statsData) buckets.forEach(b => b.counts && AUDIT_KINDS.forEach(k => { counts[k] += b.counts![k]; }));
    else matching.forEach(e => counts[auditEntryKind(e)]++);
    return counts;
  }, [statsData, buckets, matching]);
  const topEvents = useMemo(
    () => (statsData ? statsData.byEvent.slice(0, 5).map(e => ({ value: e.event, count: e.count })) : topValues(matching, e => e.event)),
    [statsData, matching],
  );
  // Statistics from the server list the actors only when it counts them
  const topActors = useMemo(() => {
    if (!statsData) return topValues(matching, e => e.actor);
    return statsData.byActor ? statsData.byActor.slice(0, 5).map(a => ({ value: a.actor, count: a.count })) : null;
  }, [statsData, matching]);
  const stats = useMemo<CardStats | null>(() => {
    if (statsData) {
      return {
        events: statsData.total, today: statsData.today, actors: statsData.actors, topActor: statsData.byActor?.[0]?.actor,
        ...auditStatsOfEvents(statsData.byEvent),
      };
    }
    return entryData ? auditStats(matching, entryData.loadedAt) : null;
  }, [statsData, entryData, matching]);
  const knownEvents = useMemo(
    () => [...new Set(statsData ? statsData.byEvent.map(e => e.event) : (entryData?.entries ?? []).map(e => e.event))].sort(),
    [statsData, entryData],
  );

  const daily = range === '30d' || range === 'all';
  const tick = (time: number) => formatDate(time, daily ? { month: 'short', day: 'numeric' } : range === '7d' ? { weekday: 'short', hour: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const span = (start: number, end: number) => `${formatDate(start, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} – ${formatDate(end, daily ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })}`;

  function download(entries: AuditEntryDto[]) {
    const blob = new Blob([auditToCsv(entries)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** The whole filtered log, page by page; a server without the stats (entries loaded here) exports those. */
  async function exportCsv() {
    if (exportRunning.current) return;
    if (!statsData) { download(shown); return; }
    exportRunning.current = true;
    setExporting({ done: 0, total: list?.total ?? 0 });
    try {
      const result = await getAllAuditEntries(
        api, filteredQuery(),
        (done, total) => { if (mounted.current) setExporting({ done, total }); },
        () => !mounted.current,
      );
      if (!result) return;
      download(result.entries);
      if (result.total > result.entries.length) {
        notify(t('audit.exportCapped', { shown: formatNumber(result.entries.length), total: formatNumber(result.total) }), 'info');
      }
    } catch (err) {
      if (mounted.current) notify(errorText(err), 'error');
    } finally {
      exportRunning.current = false;
      if (mounted.current) setExporting(null);
    }
  }

  const columns = [
    {
      key: 'timestamp',
      header: t('audit.time'),
      sortValue: (e: AuditEntryDto) => e.timestamp,
      render: (e: AuditEntryDto) => <span className="text-xs text-muted whitespace-nowrap">{formatDate(e.timestamp)}</span>,
    },
    {
      key: 'event',
      header: t('audit.event'),
      sortValue: (e: AuditEntryDto) => e.event,
      render: (e: AuditEntryDto) => (
        <button onClick={() => setParam('event', e.event)} title={t('audit.filterBy', { value: e.event })}>
          <Badge variant={KIND_VARIANT[auditEntryKind(e)]}>{e.event}</Badge>
        </button>
      ),
    },
    {
      key: 'actor',
      header: t('audit.actor'),
      sortValue: (e: AuditEntryDto) => e.actor,
      render: (e: AuditEntryDto) => e.actor
        ? <button onClick={() => setParam('actor', e.actor!)} className="text-xs hover:text-accent" title={t('audit.filterBy', { value: e.actor })}>{e.actor}</button>
        : <span className="text-xs">—</span>,
    },
    {
      key: 'subject',
      header: t('audit.subject'),
      sortValue: (e: AuditEntryDto) => e.username || e.target,
      render: (e: AuditEntryDto) => (
        <span className="text-xs">
          {e.username ? <button onClick={() => setParam('user', e.username)} className="hover:text-accent">{e.username}</button> : null}
          {e.username && e.target ? ' · ' : null}
          {e.target ? <span className="font-mono text-muted">{e.target}</span> : null}
          {!e.username && !e.target ? '—' : null}
        </span>
      ),
    },
    {
      key: 'details',
      header: t('audit.details'),
      render: (e: AuditEntryDto) => {
        const values = formatProperties(e.properties);
        // Data queries and terminal links: their metadata says more than the details text (the source, the client)
        const known = DETAILED_EVENTS.includes(e.event);
        return (
          <div className="text-xs max-w-[360px]">
            {known ? <AuditEventFacts entry={e} /> : e.details && <div className="text-muted truncate" title={e.details}>{e.details}</div>}
            {values.length > 0 && (
              <ChipList
                items={values.map(v => ({ key: v, label: v, title: v }))}
                max={3}
                className="mt-0.5"
                label={t('audit.details')}
                title={t('audit.detailsOf', { event: e.event })}
                chipClassName="block font-mono text-[11px] bg-control px-1.5 py-0.5 rounded truncate max-w-[200px]"
              />
            )}
            {!known && !e.details && values.length === 0 && <span className="text-subtle">—</span>}
          </div>
        );
      },
    },
    {
      key: 'address',
      header: t('audit.address'),
      sortValue: (e: AuditEntryDto) => e.metadata?.remoteAddress,
      render: (e: AuditEntryDto) => <span className="text-xs font-mono text-subtle">{e.metadata?.remoteAddress ?? '—'}</span>,
    },
  ];

  const topList = (title: string, items: { value: string; count: number }[], param: string) => (
    <div className="bg-surface border border-border rounded-xl p-4">
      <h3 className="text-sm font-semibold text-heading mb-2">{title}</h3>
      {items.length === 0 ? <div className="text-xs text-subtle">—</div> : (
        <ul className="space-y-1.5">
          {items.map(item => (
            <li key={item.value}>
              <button onClick={() => setParam(param, item.value)} className="w-full flex items-center gap-2 text-xs group">
                <span className="truncate text-text group-hover:text-accent">{item.value}</span>
                <span className="flex-1 h-1.5 rounded-full bg-control overflow-hidden" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(item.count / items[0].count) * 100}%` }} />
                </span>
                <span className="tabular-nums text-muted w-10 text-right">{formatNumber(item.count)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div>
      <PageHeader
        title={t('audit.title')}
        subtitle={data ? t('audit.subtitleCount', { count: list?.total ?? statsData?.total ?? shown.length }) : t('audit.subtitle')}
        actions={
          <>
            <button onClick={exportCsv} disabled={!!exporting || (statsData ? pageEntries : shown).length === 0} aria-busy={!!exporting} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40">
              {exporting ? t('audit.exporting', { done: formatNumber(exporting.done), total: formatNumber(exporting.total) }) : t('audit.exportCsv')}
            </button>
            <button onClick={() => { renewClock(); refetch(); refetchList(); }} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors">
              {t('audit.refresh')}
            </button>
          </>
        }
      />
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={text} onApply={v => setParam('q', v || null)} label={t('audit.search')} delay={FILTER_DELAY} inputClassName="!text-xs !px-2.5 !border-field-border" />
          <input list="audit-events" aria-label={t('audit.filterEvent')} placeholder={t('audit.filterEvent')} className={INPUT}
            value={event} onChange={e => setParam('event', e.target.value || null)} />
          <datalist id="audit-events">{knownEvents.map(name => <option key={name} value={name} />)}</datalist>
          <input aria-label={t('audit.filterActor')} placeholder={t('audit.filterActor')} className={INPUT}
            value={actor} onChange={e => setParam('actor', e.target.value || null)} />
          {users.available ? (
            // The users plugin's users; the same name goes to the server as the typed text did
            <Select
              label={t('audit.filterUser')}
              placeholder={t('audit.filterUser')}
              options={users.options}
              value={user || null}
              onChange={name => setParam('user', name)}
              onClear={() => setParam('user', null)}
              onSearch={users.onSearch}
              loading={users.loading}
            />
          ) : (
            <input aria-label={t('audit.filterUser')} placeholder={t('audit.filterUser')} className={INPUT}
              value={user} onChange={e => setParam('user', e.target.value || null)} />
          )}
          <Select
            label={t('audit.range')}
            options={AUDIT_RANGES.map(r => ({ value: r, label: t(`audit.range_${r}`) }))}
            value={range}
            onChange={r => setParam('range', r === '7d' ? null : r)}
          />
          {filtersSet && (
            <button type="button" onClick={clear} className="text-xs text-accent hover:underline">{t('audit.clearFilters')}</button>
          )}
        </div>

        {loading && !data && (
          <>
            <div className={STATS_GRID}>
              <SkeletonStatCards count={4} inRow label={t('audit.statsLoading')} />
            </div>
            <SkeletonChartCard height={162} label={t('audit.loading')} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[0, 1].map(i => (
                <div key={i} className="bg-surface border border-border rounded-xl p-4">
                  <SkeletonList items={4} />
                </div>
              ))}
            </div>
            <SkeletonTable rows={6} columns={columns.length} />
          </>
        )}
        {(error ?? listError) && <ErrorState error={(error ?? listError)!} onRetry={() => { renewClock(); refetch(); refetchList(); }} />}

        {data && stats && (
          <>
            <section aria-label={t('audit.statistics')} className={stats.actors === undefined ? STATS_GRID_THREE : STATS_GRID}>
              <StatCard
                label={t('audit.statsEvents')}
                value={`${formatNumber(stats.events)}${entryData?.full ? '+' : ''}`}
                sub={t('audit.statsEventsSub', { range: t(`audit.range_${range}`), today: formatNumber(stats.today) })}
              />
              {stats.actors !== undefined && (
                <StatCard
                  label={t('audit.statsActors')}
                  value={formatNumber(stats.actors)}
                  sub={stats.topActor ? t('audit.statsTopActor', { name: stats.topActor }) : t('audit.statsNone')}
                />
              )}
              <StatCard
                label={t('audit.statsSignIns')}
                value={formatNumber(stats.signIns)}
                sub={stats.failedSignIns > 0 ? t('audit.statsFailed', { count: stats.failedSignIns }) : t('audit.statsNoneFailed')}
                subColor={stats.failedSignIns > 0 ? 'text-error' : undefined}
              />
              <StatCard
                label={t('audit.statsChanges')}
                value={formatNumber(stats.changes)}
                sub={stats.topChange ? t('audit.statsTopChange', { name: stats.topChange }) : t('audit.statsNoChanges')}
              />
            </section>

            <ChartCard
              title={t('audit.activity')}
              note={!splitByKind ? t('audit.activityNoteTotal') : <>
                {t('audit.activityNote')}
                {entryData?.full && <> · {t('audit.latestOnly', { shown: formatNumber(MAX_ENTRIES) })}</>}
              </>}
              legend={!splitByKind
                ? <ChartLegend items={[{ label: t('audit.statsEvents'), color: 'var(--qcli-primary)', value: formatNumber(statsData.total) }]} />
                : <ChartLegend items={AUDIT_KINDS.map(k => ({ label: t(KIND_LABELS[k]), color: AUDIT_KIND_COLORS[k], value: formatNumber(kindCounts[k]) }))} />}
            >
              <ColumnChart
                columns={buckets.map(b => {
                  const counts = b.counts;
                  // From the server's statistics a column is one total; counted here it is split by kind
                  if (!counts) {
                    return {
                      key: String(b.start),
                      segments: [{ key: 'events', value: b.total, color: 'var(--qcli-primary)' }],
                      title: span(b.start, b.end),
                      rows: b.total > 0 ? [{ label: t('audit.statsEvents'), value: formatNumber(b.total), color: 'var(--qcli-primary)' }] : [],
                      ariaLabel: `${span(b.start, b.end)}: ${b.total}`,
                    };
                  }
                  return {
                    key: String(b.start),
                    segments: AUDIT_KINDS.map(k => ({ key: k, value: counts[k], color: AUDIT_KIND_COLORS[k] })),
                    title: span(b.start, b.end),
                    rows: AUDIT_KINDS.filter(k => counts[k] > 0).map(k => ({ label: t(KIND_LABELS[k]), value: formatNumber(counts[k]), color: AUDIT_KIND_COLORS[k] })),
                    ariaLabel: t('audit.columnAria', { time: span(b.start, b.end), total: b.total, failures: counts.failure }),
                  };
                })}
                xTicks={spreadTicks(buckets.length, 6).map(i => ({ index: i, label: tick(buckets[i].start) }))}
                formatValue={v => formatNumber(v, { notation: 'compact' })}
                integer
                height={140}
                selectedKey={picked ? String(picked.start) : null}
                onSelect={key => setParam('at', key)}
                stale={loading}
                ariaLabel={t('audit.activity')}
              />
            </ChartCard>

            <div className={`grid grid-cols-1 gap-4 ${topActors ? 'lg:grid-cols-2' : ''}`}>
              {topList(t('audit.topEvents'), topEvents, 'event')}
              {topActors && topList(t('audit.topActors'), topActors, 'actor')}
            </div>

            {picked && (
              <div className="inline-flex items-center gap-2 text-xs text-muted bg-control rounded-lg px-2 py-1">
                {span(picked.start, picked.end)}
                <button onClick={() => setParam('at', null)} className="text-accent hover:underline">{t('audit.clearWindow')}</button>
              </div>
            )}
            {!error && !listError && <DataTable columns={columns} data={pageEntries} keyExtractor={e => e.id} />}

            {list && <Pagination page={page} pageSize={pageSize} total={list.total} onPage={setPage} onPageSize={setPageSize} sizes={API_PAGE_SIZES} />}
          </>
        )}
      </div>
    </div>
  );
}
