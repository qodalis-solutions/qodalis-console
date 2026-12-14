import { useCallback, useMemo, useState } from 'react';
import Select from '../../components/Select';
import { useSearchParams } from 'react-router';
import PageHeader from '../../components/PageHeader';
import { useApi } from '../../hooks/useApi';
import { ApiError } from '../../api/client';
import { getAllCommands, getCommandStats, getCommandsPage } from '../../api/commands';
import { useDebouncedParam } from '../../hooks/useDebouncedParam';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import type { CommandDescriptor, CommandStatsResponse, CommandUsage } from '../../types';
import { useI18n } from '../../i18n';
import { pageSlice, shortDuration } from '@qodalis/console-kit';
import CommandDetails, { AliasChips, PermissionChips } from './CommandDetails';
import { commandModule, hasCommandDetails, revealsSubCommands } from './commandInfo';
import { ChartCard, ChartLegend, EmptyState, ErrorState, Pagination, SkeletonChartCard, SkeletonTable } from '@qodalis/console-kit';

type CommandSort = 'name' | 'executions' | 'failures';

/** Usage since the server started, or null on servers without it (before 1.0.0-beta.19). */
async function loadUsage(): Promise<CommandStatsResponse | null> {
  try {
    const stats = await getCommandStats();
    return Array.isArray(stats?.commands) ? stats : null;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 501)) return null;
    throw err;
  }
}

function CommandRow({ cmd, depth = 0, usage, search = '' }: {
  cmd: CommandDescriptor; depth?: number; usage?: Map<string, CommandUsage>; search?: string;
}) {
  const { t, formatNumber } = useI18n();
  const reveal = revealsSubCommands(cmd, search);
  const [expanded, setExpanded] = useState(reveal);
  const [revealed, setRevealed] = useState(reveal);
  const hasDetails = hasCommandDetails(cmd);
  // A search for a sub-command's permission (aws:write) opens the rows down to the sub-commands that need it
  if (reveal !== revealed) {
    setRevealed(reveal);
    if (reveal) setExpanded(true);
  }
  const indent = depth * 16;

  return (
    <>
      <tr
        className={`border-b border-border/50 last:border-0 ${hasDetails ? 'cursor-pointer hover:bg-control' : ''}`}
        onClick={() => hasDetails && setExpanded(!expanded)}
      >
        <td className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2" style={{ paddingLeft: `${indent}px` }}>
            {hasDetails ? (
              // The row toggles on click; this button makes it reachable by keyboard and tells screen readers
              <button
                type="button"
                onClick={e => { e.stopPropagation(); setExpanded(!expanded); }}
                aria-expanded={expanded}
                className="inline-flex items-center gap-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <span aria-hidden className={`text-subtle transition-transform text-xs ${expanded ? 'rotate-90' : ''}`}>▶</span>
                {cmd.icon && <span aria-hidden>{cmd.icon}</span>}
                <span className="font-mono text-sm text-accent">{cmd.command}</span>
              </button>
            ) : (
              <>
                <span className="w-[0.6rem]" aria-hidden />
                {cmd.icon && <span aria-hidden>{cmd.icon}</span>}
                <span className="font-mono text-sm text-accent">{cmd.command}</span>
              </>
            )}
            <AliasChips command={cmd.command} aliases={cmd.aliases} />
          </div>
        </td>
        <td className="px-4 py-3 text-sm text-muted">{cmd.description || '—'}</td>
        <td className="px-4 py-3 text-xs text-subtle font-mono">
          {commandModule(cmd) ?? '—'}
        </td>
        <td className="px-4 py-3 text-xs text-subtle text-center">
          {formatNumber(cmd.parameters?.length ?? 0)}
        </td>
        <td className="px-4 py-3 text-xs">
          <PermissionChips command={cmd.command} permissions={cmd.requiredPermissions} />
        </td>
        {usage && depth === 0 && (() => {
          const used = usage.get(cmd.command.toLowerCase());
          return (
            <>
              <td className="px-4 py-3 text-xs text-right tabular-nums text-text">{used ? formatNumber(used.executions) : '—'}</td>
              <td className={`px-4 py-3 text-xs text-right tabular-nums ${used?.failures ? 'text-error' : 'text-subtle'}`}>{used ? formatNumber(used.failures) : '—'}</td>
            </>
          );
        })()}
        {usage && depth > 0 && <><td /><td /></>}
      </tr>
      {expanded && hasDetails && (
        <tr className="border-b border-border/50">
          <td colSpan={usage ? 7 : 5} className="px-4 py-3 bg-surface/50">
            {/* On a phone the table scrolls sideways: the text stays in view, as wide as the screen */}
            <div className="sticky left-4 max-w-[calc(100vw-4.5rem)] md:static md:max-w-none">
              <CommandDetails cmd={cmd} />
            </div>
            {cmd.processors && cmd.processors.length > 0 && (
              <div>
                <div className="text-[10px] text-subtle uppercase tracking-wider font-medium mb-1.5">{t('commands.subCommands')}</div>
                <div className="bg-surface/75 border border-border/75 rounded-lg overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-border/75">
                        <th className="px-3 py-2 text-left text-[10px] text-subtle uppercase tracking-wide font-medium">{t('commands.colCommand')}</th>
                        <th className="px-3 py-2 text-left text-[10px] text-subtle uppercase tracking-wide font-medium">{t('commands.colDescription')}</th>
                        <th className="px-3 py-2 text-left text-[10px] text-subtle uppercase tracking-wide font-medium">{t('commands.colModule')}</th>
                        <th className="px-3 py-2 text-left text-[10px] text-subtle uppercase tracking-wide font-medium text-center">{t('commands.colParams')}</th>
                        <th className="px-3 py-2 text-left text-[10px] text-subtle uppercase tracking-wide font-medium">{t('commands.colPermissions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cmd.processors.map(sub => (
                        <CommandRow key={sub.command} cmd={sub} depth={1} search={search} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

export default function CommandsPage() {
  const { data: stats, loading: statsLoading, refetch: refetchStats } = useApi(loadUsage, []);
  const [params, setParams] = useSearchParams();
  const { text: searchText, setText: setSearchText, value: search } = useDebouncedParam('q');
  const sort = (['executions', 'failures'] as const).find(s => s === params.get('sort')) ?? 'name';
  const paging = useSearchPaging();
  const { page, pageSize } = paging;
  const { t, formatNumber, formatDate, formatRelative } = useI18n();

  const setParam = (name: string, value: string | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value) next.set(name, value);
    else next.delete(name);
    // A new search or sort starts on the first page
    next.delete('page');
    return next;
  }, { replace: true });

  const usage = stats ? new Map(stats.commands.map(c => [c.command.toLowerCase(), c])) : undefined;
  const used = (cmd: CommandDescriptor, field: 'executions' | 'failures') => usage?.get(cmd.command.toLowerCase())?.[field] ?? 0;

  // By name the server pages (and searches) the commands; by runs or failures, which only the usage stats know, every
  // match is loaded (pages of 100), sorted here and cut to the page
  const sortByUsage = sort !== 'name' && !!usage;
  const load = useCallback(
    () => sortByUsage
      ? getAllCommands(search).then(rows => ({ rows, total: rows.length, all: true }))
      : getCommandsPage({ page: page + 1, size: pageSize, q: search }).then(answer => ({ rows: answer.items, total: answer.total, all: false })),
    [sortByUsage, search, page, pageSize],
  );
  const { data, loading, error, refetch } = useApi(load, [load]);
  useClampSearchPage(paging, data?.total);
  const filtered = useMemo(() => {
    if (!data) return [];
    if (!data.all) return data.rows;
    const field = sort as Exclude<CommandSort, 'name'>;
    const ordered = [...data.rows].sort((a, b) => used(b, field) - used(a, field) || a.command.localeCompare(b.command));
    return pageSlice(ordered, page, pageSize);
    // `used` reads `usage`, which is in the deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sort, usage, page, pageSize]);

  const top = stats ? stats.commands.filter(c => c.executions > 0).slice(0, 8) : [];
  const totalRuns = stats ? stats.commands.reduce((sum, c) => sum + c.executions, 0) : 0;
  const totalFailures = stats ? stats.commands.reduce((sum, c) => sum + c.failures, 0) : 0;

  return (
    <div>
      <PageHeader
        title={t('nav.commands')}
        subtitle={data ? t('commands.subtitle', { count: data.total }) : t('common.loading')}
        actions={
          <button
            onClick={() => { refetch(); refetchStats(); }}
            className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
          >
            {t('common.refresh')}
          </button>
        }
      />

      <div className="p-4 sm:p-6 space-y-4">
        {statsLoading && !stats && <SkeletonChartCard height={150} />}
        {stats && (
          <ChartCard
            title={t('commands.usage')}
            note={t('commands.usageSince', { time: formatDate(stats.since) })}
            legend={<ChartLegend items={[
              { label: t('commands.succeeded'), color: 'var(--qcli-primary)', value: formatNumber(totalRuns - totalFailures) },
              { label: t('commands.failed'), color: 'var(--qcli-error)', value: formatNumber(totalFailures) },
            ]} />}
          >
            {top.length === 0 ? (
              <div className="text-sm text-subtle">{t('commands.noUsage')}</div>
            ) : (
              <ul className="space-y-2">
                {top.map(c => (
                  <li key={c.command}>
                    <button
                      onClick={() => setParam('q', c.command)}
                      className="w-full grid grid-cols-[minmax(80px,160px)_1fr_auto] items-center gap-3 text-xs group"
                      title={`${c.command}: ${formatNumber(c.executions)} · ${t('commands.failed')} ${formatNumber(c.failures)} · ${shortDuration(c.avgDuration)}${c.lastExecutedAt ? ` · ${formatRelative(c.lastExecutedAt)}` : ''}`}
                    >
                      <span className="font-mono text-left truncate text-accent group-hover:underline">{c.command}</span>
                      <span className="flex h-3 gap-[2px]" aria-hidden>
                        <span className="h-full rounded-l-sm bg-primary" style={{ width: `${((c.executions - c.failures) / top[0].executions) * 100}%` }} />
                        {c.failures > 0 && <span className="h-full rounded-r-sm bg-error" style={{ width: `${(c.failures / top[0].executions) * 100}%` }} />}
                      </span>
                      <span className="tabular-nums text-muted text-right w-24">
                        {formatNumber(c.executions)}{c.failures > 0 && <span className="text-error"> · {formatNumber(c.failures)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            placeholder={t('commands.searchPlaceholder')}
            aria-label={t('commands.searchPlaceholder')}
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
            className="w-full max-w-sm px-3 py-2 text-sm bg-control border border-border rounded-lg text-text placeholder-subtle focus:outline-none focus:border-primary/50"
          />
          {usage && (
            <Select
              label={t('commands.sort')}
              size="md"
              options={[
                { value: 'name', label: t('commands.sortName') },
                { value: 'executions', label: t('commands.sortExecutions') },
                { value: 'failures', label: t('commands.sortFailures') },
              ]}
              value={sort}
              onChange={s => setParam('sort', s === 'name' ? null : s)}
            />
          )}
        </div>

        {loading && !data && <SkeletonTable rows={8} columns={stats ? 7 : 5} label={t('commands.loadingCommands')} />}
        {error && <ErrorState error={error} onRetry={refetch} />}

        {data && !error && (
          <div className="bg-surface border border-border rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/75">
                  <th className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colCommand')}</th>
                  <th className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colDescription')}</th>
                  <th className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colModule')}</th>
                  <th className="px-4 py-3 text-center text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colParams')}</th>
                  <th className="px-4 py-3 text-left text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colPermissions')}</th>
                  {usage && (
                    <>
                      <th className="px-4 py-3 text-right text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.colRuns')}</th>
                      <th className="px-4 py-3 text-right text-xs text-subtle font-medium uppercase tracking-wide">{t('commands.failed')}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map(cmd => (
                  <CommandRow key={cmd.command} cmd={cmd} usage={usage} search={search} />
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && <EmptyState message={search ? t('commands.noMatch') : t('commands.noCommands')} />}
          </div>
        )}
        {data && !error && (
          <Pagination page={page} pageSize={pageSize} total={data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        )}
      </div>
    </div>
  );
}
