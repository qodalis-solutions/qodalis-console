import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  ButtonGroup, Chart, DataTable, EmptyState, ErrorState, ExtensionLink, PageHeader, SkeletonChartCard, SkeletonStatCards, SkeletonTable,
  useApi, useAsync, useConsole, useLiveReload, useQueryParams, type ReportChartOptions,
} from '@qodalis/console-kit';
import { getStats, listRuns, taskCount } from './api';
import { NONE } from './flowParts';
import type { Abilities } from './flowsView';
import { useI18n } from './i18n';
import { WaitingText } from './RunsTab';
import { formatDuration } from './runView';
import { failedRunsLink, failedShare, bucketChart, hasActivity, runsLink, seriesColorOf } from './statsModel';
import { startStatsLoader, type StatsLoader } from './statsLoader';
import { STATS_RANGES, WAIT_KINDS, type FlowStats, type StatsRange } from './types';
import { BUTTON } from './ui';

const CARD = 'bg-surface border border-border rounded-xl';
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const CHART_OPTIONS: ReportChartOptions = { yFormat: 'number' };
const DEFAULT_RANGE: StatsRange = '24h';

/** A card with a title and content that never grows wider than the card (the Events overview's panel). */
function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={`${CARD} p-4 min-w-0 space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** One number: a label, the value and a line of context; a link when `to` is set. */
function Tile({ label, value, hint, tone, to, title, testId }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'error' | 'warning'; to?: string; title?: string; testId: string }) {
  const color = tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-heading';
  const body = (
    <>
      <div className="text-xs text-muted truncate">{label}</div>
      <div data-testid="tile-value" className={`text-2xl font-semibold tabular-nums truncate ${color}`} title={title}>{value}</div>
      {hint !== undefined && <div className="text-[11px] text-subtle truncate">{hint}</div>}
    </>
  );
  const cls = `${CARD} p-3 min-w-0 block`;
  return to
    ? <ExtensionLink to={to} data-testid={testId} className={`${cls} hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>{body}</ExtensionLink>
    : <div data-testid={testId} className={cls}>{body}</div>;
}

const linkClass = 'font-mono text-xs text-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded';

/**
 * `/x/flows/overview` (spec 25.2): are the flows healthy, what runs now, what fails, what is slow. The range (`1h`, `24h`,
 * `7d`) is in the URL; the numbers reload on `flow:*` events (at most once per 10 s) and every 30 s, never overlapping.
 */
export default function StatsPage({ can }: { can: Abilities }) {
  const { t, formatNumber, formatDate, formatRelative } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  const [params, setParams] = useQueryParams();
  const asked = params.get('range');
  const range: StatsRange = STATS_RANGES.find(r => r === asked) ?? DEFAULT_RANGE;
  const setRange = (next: StatsRange) => setParams(prev => {
    const out = new URLSearchParams(prev);
    out.set('range', next);
    return out;
  });

  // `to` is the end of the last bucket, up to an hour ahead: "Updated" shows when the answer arrived
  const answer = useAsync(async () => ({ stats: await getStats(api, range), receivedAt: new Date(Date.now()).toISOString() }), [api, range]);
  const stats = { ...answer, data: answer.data?.stats ?? null };
  const receivedAt = answer.data?.receivedAt ?? null;
  const longest = useAsync(() => listRuns(api, { waitingFor: [...WAIT_KINDS], sort: 'waiting', page: 1, size: 5 }), [api]);
  // A server without the tasks routes answers nothing: the tile then shows a dash
  const tasks = useAsync(() => (can.tasks ? taskCount(api).catch(() => null) : Promise.resolve(null)), [api, can.tasks]);

  // The refresh of every part; one failing part slows the whole poll down
  const reload = async () => (await Promise.all([stats.refresh(), longest.refresh(), tasks.refresh()])).every(Boolean);
  const reloadRef = useRef(reload);
  useEffect(() => { reloadRef.current = reload; });
  const loaderRef = useRef<StatsLoader | null>(null);
  useEffect(() => {
    const loader = startStatsLoader(() => reloadRef.current());
    loaderRef.current = loader;
    return () => { loader.stop(); loaderRef.current = null; };
  }, [range]);
  // Events only poke the loader: it keeps the least wait between two asks
  useLiveReload('flow:*', () => loaderRef.current?.poke(), { delay: 300 });

  const data: FlowStats | null = stats.data && stats.data.range === range ? stats.data : null;
  const chart = useMemo(() => (data ? bucketChart(data, { started: t('flows.stats.series.started'), completed: t('flows.stats.series.completed'), failed: t('flows.stats.series.failed') }) : null), [data, t]);

  const header = <PageHeader title={t('flows.stats.title')} subtitle={t('flows.stats.subtitle')} actions={<ExtensionLink to="/" className={BUTTON}>{t('flows.stats.back')}</ExtensionLink>} />;
  const controls = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {data && receivedAt && <span className="text-[11px] text-subtle mr-auto sm:mr-2">{t('flows.stats.updated', { time: formatDate(receivedAt, { timeStyle: 'medium' }) })}</span>}
      <ButtonGroup
        label={t('flows.stats.range')}
        labels="always"
        items={STATS_RANGES.map(r => ({ key: r, label: t(`flows.stats.range.${r}`), pressed: range === r, onClick: () => setRange(r) }))}
      />
    </div>
  );

  if (!data && stats.loading) {
    return (
      <>
        {header}
        <div className="p-4 sm:p-6 space-y-4" data-testid="flows-overview">
          {controls}
          <SkeletonStatCards count={6} label={t('flows.loading')} />
          <SkeletonChartCard height={180} label={t('flows.loading')} />
          <SkeletonTable rows={4} columns={4} label={t('flows.loading')} />
        </div>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {header}
        <div className="p-4 sm:p-6 space-y-4" data-testid="flows-overview">
          {controls}
          <ErrorState title={t('flows.stats.failedTitle')} error={stats.error} onRetry={stats.refetch} />
        </div>
      </>
    );
  }

  const count = (n: number) => formatNumber(n);
  const share = failedShare(data.runs);
  const failedCount = data.runs.failed + data.runs.timedOut;
  const finished = data.runs.completed + failedCount + data.runs.cancelled;
  const duration = (ms: number | null) => (ms === null ? NONE : formatDuration(ms));
  const when = (iso: string | null) => (iso ? <time dateTime={iso} title={formatDate(iso)}>{formatRelative(iso)}</time> : NONE);
  const flowLink = (name: string, to: string) => <ExtensionLink to={to} onClick={e => e.stopPropagation()} className={linkClass}>{name}</ExtensionLink>;
  const openFlow = (id: string) => `/${encodeURIComponent(id)}`;

  return (
    <>
      {header}
      <div className="p-4 sm:p-6 space-y-4 min-w-0" data-testid="flows-overview">
        {controls}
        {stats.error && (
          <div role="alert" data-testid="overview-error" className="flex flex-wrap items-center gap-2 rounded-lg border border-error/30 bg-error/[0.06] px-3 py-2 text-xs text-error">
            <span className="min-w-0 break-words">{t('flows.stats.staleError', { error: stats.error })}</span>
            <button type="button" className={BUTTON} onClick={() => { void stats.refresh(); void longest.refresh(); void tasks.refresh(); }}>{t('flows.stats.retry')}</button>
          </div>
        )}

        <div data-testid="flows-tiles" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Tile testId="tile-enabled" label={t('flows.stats.tile.enabled')} value={count(data.flows.enabled)} hint={t('flows.stats.tile.enabledHint', { total: count(data.flows.total) })} to="/?enabled=true" />
          <Tile testId="tile-running" label={t('flows.stats.tile.running')} value={count(data.now.running)} hint={data.now.queued > 0 ? t('flows.stats.tile.queuedHint', { count: count(data.now.queued) }) : undefined} to={runsLink({ status: 'running' })} />
          <Tile
            testId="tile-waiting"
            label={t('flows.stats.tile.waiting')}
            value={count(data.now.waiting)}
            hint={data.now.waitingSince ? t('flows.stats.tile.waitingSince', { when: formatRelative(data.now.waitingSince) }) : undefined}
            title={data.now.waitingSince ? formatDate(data.now.waitingSince) : undefined}
            to={runsLink({ status: 'waiting' })}
          />
          <Tile testId="tile-runs" label={t('flows.stats.tile.runs')} value={count(data.runs.total)} hint={t('flows.stats.tile.runsHint', { active: count(data.runs.active) })} to={runsLink({ from: data.from, to: data.to })} />
          <Tile
            testId="tile-failed"
            label={t('flows.stats.tile.failed')}
            value={share === null ? NONE : formatNumber(share, { style: 'percent', maximumFractionDigits: 1 })}
            hint={share === null ? t('flows.stats.tile.failedNone') : t('flows.stats.tile.failedHint', { count: count(failedCount), finished: count(finished) })}
            tone={failedCount > 0 ? 'error' : undefined}
            to={failedRunsLink(data)}
          />
          <Tile
            testId="tile-duration"
            label={t('flows.stats.tile.duration')}
            value={duration(data.durationMs.avg)}
            hint={data.durationMs.p95 === null ? undefined : t('flows.stats.tile.durationHint', { value: formatDuration(data.durationMs.p95) })}
          />
          {can.tasks && <Tile testId="tile-tasks" label={t('flows.stats.tile.tasks')} value={tasks.data ? count(tasks.data.open) : NONE} to="/tasks" />}
        </div>

        <Panel title={t('flows.stats.chart.title')}>
          {chart && hasActivity(chart) ? (
            <Chart data={chart} options={CHART_OPTIONS} height={180} ariaLabel={t('flows.stats.chart.title')} timeZone={TIME_ZONE} colorOf={seriesColorOf} />
          ) : (
            <p data-testid="chart-empty" className="text-xs text-muted py-6 text-center">{t('flows.stats.chart.empty')}</p>
          )}
        </Panel>

        <div className="grid gap-3 grid-cols-1 xl:grid-cols-2">
          <Panel title={t('flows.stats.top.title')}>
            <DataTable<FlowStats['topFlows'][number]>
              plain
              data={data.topFlows}
              keyExtractor={r => r.flowId}
              onRowClick={r => navigate(openFlow(r.flowId))}
              emptyMessage={<EmptyState message={t('flows.stats.top.empty')} />}
              columns={[
                { key: 'flow', header: t('flows.stats.col.flow'), render: r => flowLink(r.flowName, openFlow(r.flowId)) },
                { key: 'runs', header: t('flows.stats.col.runs'), className: 'text-right', render: r => <span className="tabular-nums text-xs">{count(r.runs)}</span> },
                { key: 'failed', header: t('flows.stats.col.failed'), className: 'text-right', render: r => <span className={`tabular-nums text-xs ${r.failed > 0 ? 'text-error' : ''}`}>{count(r.failed)}</span> },
                { key: 'avg', header: t('flows.stats.col.avg'), className: 'text-right hidden sm:table-cell whitespace-nowrap', render: r => <span className="tabular-nums text-xs">{duration(r.avgMs)}</span> },
                { key: 'last', header: t('flows.stats.col.lastRun'), className: 'hidden md:table-cell whitespace-nowrap', render: r => <span className="text-xs text-muted">{when(r.lastRunAt)}</span> },
              ]}
            />
          </Panel>
          <Panel title={t('flows.stats.failing.title')}>
            <DataTable<FlowStats['failing'][number]>
              plain
              data={data.failing}
              keyExtractor={r => r.flowId}
              onRowClick={r => navigate(failedRunsLink(data, r.flowId))}
              emptyMessage={<EmptyState message={t('flows.stats.failing.empty')} />}
              columns={[
                { key: 'flow', header: t('flows.stats.col.flow'), render: r => flowLink(r.flowName, failedRunsLink(data, r.flowId)) },
                { key: 'failures', header: t('flows.stats.col.failures'), className: 'text-right', render: r => <span className="tabular-nums text-xs text-error">{count(r.failed)}</span> },
                { key: 'last', header: t('flows.stats.col.lastFailure'), className: 'whitespace-nowrap', render: r => <span className="text-xs text-muted">{when(r.lastFailedAt)}</span> },
                { key: 'error', header: t('flows.stats.col.lastError'), className: 'hidden sm:table-cell', render: r => (r.lastError ? <span className="font-mono text-xs text-error break-all">{r.lastError}</span> : <span className="text-xs text-subtle">{NONE}</span>) },
              ]}
            />
          </Panel>
        </div>

        <Panel title={t('flows.stats.longest.title')}>
          {longest.error && !longest.data ? (
            <ErrorState title={t('flows.runs.loadFailed')} error={longest.error} onRetry={longest.refetch} />
          ) : (
            <DataTable
              plain
              data={(longest.data?.items ?? []).slice(0, 5)}
              keyExtractor={r => r.id}
              onRowClick={r => navigate(`/runs?run=${encodeURIComponent(r.id)}`)}
              emptyMessage={<EmptyState message={t('flows.stats.longest.empty')} />}
              columns={[
                { key: 'run', header: t('flows.stats.col.run'), render: r => <ExtensionLink to={`/runs?run=${encodeURIComponent(r.id)}`} onClick={e => e.stopPropagation()} aria-label={t('flows.runs.open', { id: r.id })} className={linkClass}>{r.flowName}</ExtensionLink> },
                { key: 'waiting', header: t('flows.stats.col.waiting'), render: r => <WaitingText waiting={r.waitingFor} /> },
                { key: 'created', header: t('flows.stats.col.created'), className: 'hidden sm:table-cell whitespace-nowrap', render: r => <span className="text-xs text-muted">{when(r.createdAt)}</span> },
              ]}
            />
          )}
        </Panel>
      </div>
    </>
  );

}
