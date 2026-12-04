import { SkeletonStatCard, useAsync, useConsole } from '@qodalis/console-kit';
import { getContainers } from './api';
import { useApi } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';

/** Overview: running / total containers of the default host and how many are unhealthy; opens the page. */
export function ContainersCard() {
  const { t } = useI18n();
  const api = useApi();
  const { navigate } = useConsole();
  const { data, loading, error } = useAsync(() => getContainers(api, undefined, { all: true }), [api]);
  if (loading && !data) return <SkeletonStatCard label={t('docker.title')} />;
  const containers = data?.containers ?? [];
  const running = containers.filter(c => c.state === 'running').length;
  const unhealthy = containers.filter(c => c.health === 'unhealthy').length;
  const ok = !!data && !error;
  const summary = ok ? `${running} / ${containers.length}` : NONE;
  return (
    <button
      type="button"
      onClick={() => navigate('/')}
      aria-label={`${t('docker.openPage')}: ${ok ? t('docker.cardSummary', { running, total: containers.length, unhealthy }) : t('docker.cardError')}`}
      className="flex-1 min-w-[140px] w-full h-full text-left bg-surface border border-border rounded-xl p-4 hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <div className="text-[11px] text-subtle uppercase tracking-wide truncate">{t('docker.cardTitle')}</div>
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
