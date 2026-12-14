import { SkeletonStatCard, useAsync, useConsole } from '@qodalis/console-kit';
import { getAllContainers, getContainers } from './api';
import { useApi } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';

/** Overview: running / total containers of the default host and how many are unhealthy; opens the page. */
export function ContainersCard() {
  const { t } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  // The total is a count (size 1); only the running ones are read, for the unhealthy count
  const { data, loading, error } = useAsync(async () => {
    const [all, running] = await Promise.all([getContainers(api, undefined, { all: true, page: 1, size: 1 }), getAllContainers(api, undefined, { all: true, state: 'running' })]);
    return { total: all.total, running: running.length, unhealthy: running.filter(c => c.health === 'unhealthy').length };
  }, [api]);
  if (loading && !data) return <SkeletonStatCard label={t('docker.title')} />;
  const { running = 0, unhealthy = 0, total = 0 } = data ?? {};
  const ok = !!data && !error;
  const summary = ok ? `${running} / ${total}` : NONE;
  return (
    <button
      type="button"
      onClick={() => navigate('/')}
      aria-label={`${t('docker.openPage')}: ${ok ? t('docker.cardSummary', { running, total, unhealthy }) : t('docker.cardError')}`}
      className="flex-1 min-w-[140px] w-full h-full text-left bg-surface border border-border rounded-xl p-4 hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <div className="text-[11px] text-subtle uppercase tracking-wide truncate">{t('docker.title')}</div>
      <div className="text-2xl font-semibold text-heading mt-1 tabular-nums">{summary}</div>
      {ok ? (
        <div className={`text-[11px] mt-0.5 truncate ${unhealthy > 0 ? 'text-error' : 'text-subtle'}`}>
          {unhealthy > 0 ? t('docker.cardUnhealthy', { count: unhealthy }) : t('docker.cardRunning')}
        </div>
      ) : (
        <div className="text-[11px] mt-0.5 text-error truncate" title={error ?? undefined}>{t('docker.cardError')}</div>
      )}
    </button>
  );
}
