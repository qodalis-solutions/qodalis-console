import ErrorBoundary from '../../components/ErrorBoundary';
import Select from '../../components/Select';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import StatCard from '../../components/StatCard';
import PageHeader from '../../components/PageHeader';
import MonoPanel from '../../components/MonoPanel';
import { useApi } from '../../hooks/useApi';
import { flattenEvent, useWebSocket } from '../../context/WebSocketContext';

/** The event types `eventText` describes: the overview's activity follows these and nothing else. */
const ACTIVITY_PATTERNS = ['job:*', 'user:*', 'group:*', 'token:*', 'session:*', 'fs:changed', 'command:executed', 'audit:recorded', 'connected', 'access-changed', 'session-kicked', 'session-ended'];
import { useRestart } from '../../context/RestartContext';
import { getAttention, getStatus } from '../../api/status';
import { getCapabilities } from '../../api/status';
import type { CapabilitiesResponse } from '../../types';
import { getLogs } from '../../api/logs';
import { entryLogsPath } from '../logs/logFilters';
import { useStatusHistory } from './useStatusHistory';
import { systemMemoryNote } from './systemMemory';
import { eventText } from '../events/eventSummary';
import { extensionPath, extensionTitle } from '../../components/navItems';
import { useVisibleNavItems } from '../../hooks/useVisibleNavItems';
import ClickableCard from './ClickableCard';
import { AppCard, ServicesCard } from './ServerHealthCards';
import { usePolled } from './usePolled';
import { mergeAttention } from './attention';
import { cardsOf, ExtensionCard, PendingModuleCards, useModuleAttention, useOverviewModulesState } from './OverviewExtensions';

/**
 * The stat cards: two per row below 640px, three from 640px, four from 1280px (never more). Their 140px minimum width
 * is lifted here so cards and skeletons shrink with their column on very narrow screens.
 */
const STAT_GRID = 'grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 [&_.min-w-\\[140px\\]]:min-w-0';

/** Minutes of resource history the page can show. */
const HISTORY_RANGES = [60, 360, 1440] as const;
import { useI18n, type MessageKey, type MessageParams } from '../../i18n';
import { ErrorState, LineChart, Skeleton, SkeletonGroup, SkeletonList, SkeletonStatCards } from '@qodalis/console-kit';

type Translate = (key: MessageKey, params?: MessageParams) => string;

function formatUptime(seconds: number, t: Translate): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return t('overview.uptimeDays', { days, hours });
  if (hours > 0) return t('overview.uptimeHours', { hours, minutes });
  return t('overview.uptimeMinutes', { minutes });
}

function formatTimestamp(time: Date): string {
  return time.toISOString().replace('T', ' ').slice(0, 19);
}

/** Lines kept in the activity panel. */
const MAX_EVENT_LINES = 100;

export default function OverviewPage() {
  const { t, formatDate, formatNumber, locale } = useI18n();
  const { data: status, loading: statusLoading } = useApi(getStatus, []);
  const { data: caps, loading: capsLoading, refetch: refetchCaps } = useApi(getCapabilities, []);
  // Cards and attention items of the plugins' modules (widgets: ["overview"])
  const { modules, loading: modulesLoading, pending: pendingModules } = useOverviewModulesState();
  const { items: moduleAttention, collectors, pending: attentionPending } = useModuleAttention(modules);

  // The server's own items (servers since 1.0.0-beta.49): absent on older servers
  const { data: serverAttention, loading: serverAttentionLoading } = usePolled(getAttention);
  const attentionRows = mergeAttention(moduleAttention, serverAttention, extension => extensionTitle(extension, locale), extensionPath);

  const [historyMinutes, setHistoryMinutes] = useState<(typeof HISTORY_RANGES)[number]>(60);
  const { history, failed: historyFailed } = useStatusHistory(historyMinutes);
  const sampleTimes = history?.samples.map(s => Date.parse(s.timestamp)) ?? [];

  // Needs attention: what the modules report, and the latest errors in the log (when the user may open the logs page)
  const visiblePaths = new Set(useVisibleNavItems().map(item => item.path));
  const canReadLogs = visiblePaths.has('/logs');
  // A built-in card opens its page only for a user who may open it (the sidebar's rules)
  const opens = (path: string) => (visiblePaths.has(path) ? path : undefined);
  const { data: errorLogs, loading: errorLogsLoading } = useApi(
    () => (canReadLogs ? getLogs({ level: 'ERROR', limit: 5 }) : Promise.resolve(null)),
    [canReadLogs],
  );
  // A server that does not filter sends every level: keep its errors
  const recentErrors = (Array.isArray(errorLogs?.entries) ? errorLogs.entries : []).filter(e => e.level === 'ERROR').slice(0, 5);

  // Activity: one readable line per event (log entries have their own page); described when shown, so a language
  // change applies to the lines already there
  const [events, setEvents] = useState<{ time: Date; event: Record<string, unknown> }[]>([]);
  const { subscribe } = useWebSocket();
  const { canRestart, requestRestart } = useRestart();

  useEffect(() => {
    // Only the types the activity lines describe
    const unsub = subscribe(ACTIVITY_PATTERNS, (event) => {
      setEvents(prev => [...prev.slice(-(MAX_EVENT_LINES - 1)), { time: new Date(), event: flattenEvent(event) }]);
    });
    return unsub;
  }, [subscribe]);
  const eventLines = events.map(({ time, event }) => {
    const line = eventText(event, t) ?? `${String(event.type ?? 'unknown')} ${JSON.stringify(event)}`;
    return `[${formatTimestamp(time)}] ${line}`;
  });

  const uptime = typeof status?.uptimeSeconds === 'number' ? formatUptime(status.uptimeSeconds, t) : '—';
  const commandCount = status ? formatNumber(status.registeredCommands) : '—';
  const wsClients = status ? formatNumber(status.activeWsConnections) : '—';
  const memoryNote = status ? systemMemoryNote(status, t, formatNumber) : null;


  return (
    <div>
      <PageHeader
        title={t('nav.overview')}
        subtitle={t('overview.subtitle')}
      />

      <div className="p-4 sm:p-6 space-y-6">
        {/* Stat Cards */}
        <div className={STAT_GRID}>
          {statusLoading && !status ? <SkeletonStatCards count={3} inRow /> : <>
          <ClickableCard to={opens('/logs')} label={t('overview.uptime')} className="flex">
            <StatCard
              label={t('overview.uptime')}
              value={uptime}
              sub={status ? t('overview.since', { date: formatDate(status.startedAt) }) : undefined}
            />
          </ClickableCard>
          <ClickableCard to={opens('/commands')} label={t('nav.commands')} className="flex">
            <StatCard
              label={t('nav.commands')}
              value={commandCount}
              sub={t('overview.registeredProcessors')}
            />
          </ClickableCard>
          <ClickableCard to={opens('/events')} label={t('overview.wsClients')} className="flex">
            <StatCard
              label={t('overview.wsClients')}
              value={wsClients}
              sub={t('overview.activeConnections')}
            />
          </ClickableCard>
          </>}
          {cardsOf(modules, 'stat').map(({ module, card }) => (
            <ExtensionCard key={`${module.extension.id}:${card.id}`} module={module} card={card} />
          ))}
        </div>
        {collectors}

        {/* Server Info Panel */}
        <ErrorBoundary label={t('overview.serverInfo')} resetKeys={[caps]}>
        <div className="bg-surface border border-border rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-heading">{t('overview.serverInfo')}</h3>
            <div className="flex items-center gap-3">
            <Link to="/plugins" className="text-xs text-accent hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {t('nav.plugins')} <span aria-hidden>→</span>
            </Link>
            {canRestart && (
              <button
                type="button"
                onClick={requestRestart}
                className="px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text inline-flex items-center gap-1.5"
              >
                <span aria-hidden>⟳</span>{t('restart.restartServer')}
              </button>
            )}
            </div>
          </div>
          {capsLoading && !caps ? (
            <SkeletonGroup className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3.5 py-0.5">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex justify-between gap-4">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </SkeletonGroup>
          ) : caps ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-subtle">{t('overview.os')}</span>
                <span className="text-text font-mono text-xs">{caps.os ?? status?.os ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('overview.platform')}</span>
                <span className="text-text font-mono text-xs">{caps.platform ?? status?.platform ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('overview.shell')}</span>
                <span className="text-text font-mono text-xs">{shellLabel(caps, t)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('overview.version')}</span>
                <span className="text-text font-mono text-xs">{caps.version ?? status?.platformVersion ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('overview.consoleVersion')}</span>
                <span className="text-text font-mono text-xs" data-testid="console-version">{__CONSOLE_VERSION__}</span>
              </div>
              {status && (
                <>
                  <div className="flex justify-between gap-4">
                    <span className="text-subtle">{t('overview.memory')}</span>
                    <span className="text-right">
                      <span className="text-text font-mono text-xs">{formatNumber(status.memoryUsageMb, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB</span>
                      {memoryNote && <span className="block text-[11px] text-subtle" data-testid="system-memory">{memoryNote}</span>}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-subtle">{t('overview.shellSessions')}</span>
                    <span className="text-text font-mono text-xs">{formatNumber(status.activeShellSessions)}</span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <ErrorState compact title={t('overview.serverInfoFailed')} onRetry={refetchCaps} />
          )}
        </div>
        </ErrorBoundary>

        <AppCard app={status?.app} />
        <ServicesCard />

        {/* Resources over time: its place is held (same height) until the first samples arrive */}
        {!history && !historyFailed && <ResourcesSkeleton />}
        {history && history.samples.length > 0 && (
          <ErrorBoundary label={t('overview.resources')} resetKeys={[history]}>
            <section className="bg-surface border border-border rounded-xl p-4">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-heading">{t('overview.resources')}</h3>
                  <div className="text-[11px] text-subtle mt-0.5">
                    {history.source === 'server' ? t('overview.resourcesNote') : t('overview.resourcesLocal')}
                  </div>
                </div>
                {history.source === 'server' && (
                  <Select
                    label={t('overview.resources')}
                    width="auto"
                    options={HISTORY_RANGES.map(m => ({ value: String(m), label: t(m === 60 ? 'common.range_1h' : m === 360 ? 'overview.range_6h' : 'common.range_24h') }))}
                    value={String(historyMinutes)}
                    onChange={m => setHistoryMinutes(Number(m) as (typeof HISTORY_RANGES)[number])}
                  />
                )}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {([
                  { key: 'memory', label: t('overview.memory'), values: history.samples.map(s => s.memoryMb), format: (v: number) => `${formatNumber(v, { maximumFractionDigits: v < 10 ? 1 : 0 })} MB`, minMax: 0 },
                  { key: 'cpu', label: t('overview.cpu'), values: history.samples.map(s => s.cpuPercent), format: (v: number) => `${formatNumber(v, { maximumFractionDigits: 1 })}%`, minMax: 10 },
                  { key: 'ws', label: t('overview.wsClients'), values: history.samples.map(s => s.activeWsConnections), format: (v: number) => formatNumber(v, { maximumFractionDigits: 0 }), minMax: 2 },
                ] as const).filter(chart => chart.values.some(v => v !== null && v !== undefined)).map(chart => {
                  const latest = [...chart.values].reverse().find(v => v !== null && v !== undefined);
                  return (
                    <div key={chart.key}>
                      <div className="flex items-baseline justify-between mb-1">
                        <span className="text-xs text-muted">{chart.label}</span>
                        <span className="text-sm font-semibold text-heading">{latest !== undefined && latest !== null ? chart.format(latest) : '—'}</span>
                      </div>
                      <LineChart
                        times={sampleTimes}
                        series={[{ key: chart.key, label: chart.label, color: 'var(--qcli-primary)', values: chart.values.map(v => v ?? null) }]}
                        formatValue={chart.format}
                        formatTime={time => formatDate(time, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        formatTick={time => formatDate(time, { hour: '2-digit', minute: '2-digit' })}
                        minMax={chart.minMax}
                        integer={chart.key === 'ws'}
                        height={100}
                        ariaLabel={chart.label}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          </ErrorBoundary>
        )}

        {/* Needs attention */}
        <ErrorBoundary label={t('overview.attention')} resetKeys={[attentionRows, errorLogs]}>
          <section className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <span className="text-sm font-medium text-heading">{t('overview.attention')}</span>
            </div>
            {attentionRows.length === 0 && recentErrors.length === 0 && (errorLogsLoading || modulesLoading || attentionPending || serverAttentionLoading) ? (
              <SkeletonList items={2} className="px-4 py-3.5" />
            ) : attentionRows.length === 0 && recentErrors.length === 0 ? (
              <div className="px-4 py-4 text-sm text-success flex items-center gap-2">
                <span aria-hidden>✓</span>{t('overview.allClear')}
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {attentionRows.slice(0, 10).map(row => {
                  const className = 'flex items-center gap-3 px-4 py-2.5 hover:bg-control text-sm min-w-0';
                  const content = (
                    <>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${row.level === 'error' ? 'bg-error' : 'bg-warning'}`} aria-hidden />
                      <span className="text-text truncate">{row.title}{row.count && row.count > 1 ? ` (${formatNumber(row.count)})` : ''}</span>
                      {row.detail && <span className={`text-xs truncate ${row.level === 'error' ? 'text-error' : 'text-warning'}`}>{row.detail}</span>}
                      <span className="ml-auto text-xs text-subtle whitespace-nowrap">
                        {row.origin}
                        {row.time ? ` · ${formatDate(row.time, { hour: '2-digit', minute: '2-digit' })}` : ''}
                      </span>
                    </>
                  );
                  return (
                    <li key={row.key}>
                      {!row.href ? (
                        <div className={className}>{content}</div>
                      ) : row.external ? (
                        <a href={row.href} target="_blank" rel="noopener noreferrer" className={className}>{content}</a>
                      ) : (
                        <Link to={row.href} className={className}>{content}</Link>
                      )}
                    </li>
                  );
                })}
                {recentErrors.map((entry, i) => (
                  <li key={`${entry.timestamp}-${i}`}>
                    <Link to={entryLogsPath(entry)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-control text-sm">
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-error/15 text-error shrink-0">ERROR</span>
                      <span className="text-text truncate">{entry.message}</span>
                      <span className="ml-auto text-xs text-subtle whitespace-nowrap">{formatDate(entry.timestamp, { hour: '2-digit', minute: '2-digit' })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </ErrorBoundary>

        {/* The modules' panels: half cards two by two on wide screens, full cards across */}
        {(cardsOf(modules, 'half').length > 0 || cardsOf(modules, 'full').length > 0 || pendingModules > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[...cardsOf(modules, 'full'), ...cardsOf(modules, 'half')].map(({ module, card }) => (
              <ExtensionCard key={`${module.extension.id}:${card.id}`} module={module} card={card} />
            ))}
            <PendingModuleCards count={pendingModules} />
          </div>
        )}

        {/* Live Events */}
        <MonoPanel
          title={t('overview.liveEvents')}
          lines={eventLines.length > 0 ? eventLines : [t('overview.waitingForEvents')]}
          maxLines={MAX_EVENT_LINES}
        />
      </div>
    </div>
  );
}

/** Place of the resource charts (header and three 100px charts) while the first samples load. */
function ResourcesSkeleton() {
  return (
    <SkeletonGroup className="bg-surface border border-border rounded-xl p-4">
      <Skeleton className="h-3.5 w-36" />
      <Skeleton className="h-2.5 w-56 max-w-full mt-1.5 mb-4" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[0, 1, 2].map(i => (
          <div key={i}>
            <div className="flex justify-between mb-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3.5 w-12" />
            </div>
            <Skeleton className="h-[100px] w-full rounded-md" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

function shellLabel(caps: CapabilitiesResponse, t: Translate): string {
  if (caps.shell === false || caps.shell == null) return t('common.disabled');
  const path = typeof caps.shell === 'string' ? caps.shell : caps.shellPath ?? t('common.enabled');
  return caps.shellAuth ? `${path} (${caps.shellAuth})` : path;
}
