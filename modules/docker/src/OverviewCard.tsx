import { SkeletonStatCard, createApi, createTranslations, sparklinePath, useAsync, useConsole, type AttentionItem, type ConsoleExtensionContext } from '@qodalis/console-kit';
import { getAllContainers, getContainers, getEventsSummary, getStatsHistory, type StatsHistory } from './api';
import { useApi } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { messages } from './messages';
import { restartRows } from './overview/model';

const HOUR = 3600;

/** Overview: running / total containers of the default host, CPU and memory of the last hour, unhealthy and restarting ones; opens the page. */
export function ContainersCard() {
  const { t } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  // The total is a count (size 1); only the running ones are read, for the unhealthy count
  const { data, loading, error } = useAsync(async () => {
    const now = Math.floor(Date.now() / 1000);
    const [all, running, restarting, history] = await Promise.all([
      getContainers(api, undefined, { all: true, page: 1, size: 1 }),
      getAllContainers(api, undefined, { all: true, state: 'running' }),
      getContainers(api, undefined, { all: true, state: 'restarting', page: 1, size: 1 }),
      // The trend is a bonus: an older server without it, or a failing sampler route, leaves the card without sparklines
      getStatsHistory(api, undefined, { from: now - HOUR, to: now }).catch((): StatsHistory | null => null),
    ]);
    return { total: all.total, running: running.length, unhealthy: running.filter(c => c.health === 'unhealthy').length, restarting: restarting.total, history };
  }, [api]);
  if (loading && !data) return <SkeletonStatCard label={t('docker.title')} />;
  const { running = 0, unhealthy = 0, total = 0, restarting = 0, history = null } = data ?? {};
  const ok = !!data && !error;
  const summary = ok ? `${running} / ${total}` : NONE;
  const totals = history?.enabled ? history.totals : [];
  const cpu = sparklinePath(totals.map(p => p[1]));
  const mem = sparklinePath(totals.map(p => p[2]));
  return (
    <button
      type="button"
      onClick={() => navigate('/')}
      aria-label={`${t('docker.openPage')}: ${ok ? t('docker.cardSummary', { running, total, unhealthy, restarting }) : t('docker.cardError')}`}
      className="flex-1 min-w-[140px] w-full h-full text-left bg-surface border border-border rounded-xl p-4 hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="text-[11px] text-subtle uppercase tracking-wide truncate">{t('docker.title')}</div>
      <div className="text-2xl font-semibold text-heading mt-1 tabular-nums">{summary}</div>
      {ok ? (
        <>
          <div className="text-[11px] mt-0.5 flex flex-wrap gap-x-2">
            <span className={unhealthy > 0 ? 'text-error' : 'text-subtle'}>{unhealthy > 0 ? t('docker.cardUnhealthy', { count: unhealthy }) : t('docker.cardRunning')}</span>
            {restarting > 0 && <span className="text-warning">{t('docker.cardRestarting', { count: restarting })}</span>}
          </div>
          {(cpu || mem) && (
            <div data-testid="card-trends" className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-subtle">
              {([['docker.cardCpu', cpu, 'text-info'], ['docker.cardMemory', mem, 'text-success']] as const).map(([key, path, tone]) => (
                <div key={key} className="min-w-0">
                  <div className="truncate">{t(key)} · {t('docker.cardLastHour')}</div>
                  <svg viewBox="0 0 96 28" preserveAspectRatio="none" className={`w-full h-6 ${tone}`} role="img" aria-label={`${t(key)} · ${t('docker.cardLastHour')}`}>
                    <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                  </svg>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="text-[11px] mt-0.5 text-error truncate" title={error ?? undefined}>{t('docker.cardError')}</div>
      )}
    </button>
  );
}

/** "Needs attention": unhealthy containers and the ones killed for memory in the last 24 hours, each linking to the container. */
export async function dockerAttention(context: ConsoleExtensionContext): Promise<AttentionItem[]> {
  const api = createApi(context.fetch);
  const { t } = createTranslations(messages, context.language);
  const [running, summary] = await Promise.all([
    getAllContainers(api, undefined, { all: true, state: 'running' }),
    getEventsSummary(api, undefined, 24).catch(() => null),
  ]);
  const path = (id: string) => `/?${new URLSearchParams({ tab: 'containers', container: id })}`;
  const unhealthy: AttentionItem[] = running
    .filter(c => c.health === 'unhealthy')
    .map(c => ({ id: `unhealthy:${c.id}`, level: 'error' as const, title: c.name, detail: t('docker.attention.unhealthy'), path: path(c.id) }));
  const killed: AttentionItem[] = (summary ? restartRows(summary, 20) : [])
    .filter(c => c.oom > 0)
    .map(c => ({ id: `oom:${c.id}`, level: 'warning' as const, title: c.name, detail: t('docker.attention.oom', { count: c.oom }), path: path(c.id) }));
  return [...unhealthy, ...killed].slice(0, 10);
}
