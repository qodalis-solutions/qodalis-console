import { EmptyState, ErrorState, SkeletonTable } from '@qodalis/console-kit';
import { useEffect } from 'react';
import Badge from '../../components/Badge';
import { getServiceHealth } from '../../api/status';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import type { ServiceHealth } from '../../types';

const ORDER: Record<ServiceHealth['state'], number> = { failing: 0, unknown: 1, ok: 2 };
const VARIANT: Record<ServiceHealth['state'], 'success' | 'error' | 'neutral'> = { ok: 'success', failing: 'error', unknown: 'neutral' };

/** Failing first, then the ones without a report yet, then the working ones; by name within each. */
export const sortHealth = (entries: readonly ServiceHealth[]): ServiceHealth[] =>
  [...entries].sort((a, b) => (ORDER[a.state] ?? 1) - (ORDER[b.state] ?? 1) || a.name.localeCompare(b.name));

/** Health tab: the entries the server reports (name, state, message, since), failing ones first. */
export default function HealthTab() {
  const { t, formatDate, formatNumber } = useI18n();
  const health = useApi(getServiceHealth, []);
  const refresh = health.refresh;
  useEffect(() => {
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [refresh]);
  if (health.loading && !health.data && !health.error) return <SkeletonTable rows={4} columns={3} />;
  if (health.error && !health.data) return <ErrorState title={t('system.healthFailed')} error={health.error} onRetry={health.refetch} />;
  if (!health.data) return <EmptyState message={t('system.healthUnsupported')} />;
  if (health.data.length === 0) return <EmptyState message={t('system.noHealth')} />;
  const label = { ok: t('overview.serviceOk'), failing: t('overview.serviceFailing'), unknown: t('overview.serviceUnknown') };
  const when = (iso: string) => formatDate(iso, { dateStyle: 'short', timeStyle: 'short' });
  return (
    <ul className="bg-surface border border-border rounded-xl divide-y divide-border/50" aria-label={t('system.tabHealth')}>
      {sortHealth(health.data).map(entry => {
        const failures = entry.failures24h ?? 0;
        return (
          <li key={entry.id} className="px-4 py-3 text-sm space-y-1" data-service={entry.id}>
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <span className="text-text font-medium break-all">{entry.name}</span>
              <Badge variant={VARIANT[entry.state] ?? 'neutral'}>{label[entry.state] ?? label.unknown}</Badge>
              {entry.since && <span className="text-xs text-subtle">{t('system.since', { time: when(entry.since) })}</span>}
            </div>
            {entry.state === 'failing' && entry.lastError ? <p className="text-xs text-error break-words">{entry.lastError}</p> : entry.description ? <p className="text-xs text-muted break-words">{entry.description}</p> : null}
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-subtle">
              {entry.lastOkAt && <span>{t('overview.serviceLastOk', { time: when(entry.lastOkAt) })}</span>}
              {entry.lastFailureAt && <span>{t('overview.serviceLastFailure', { time: when(entry.lastFailureAt) })}</span>}
              {failures > 0 && <span>{t('overview.serviceFailures24h', { failures: formatNumber(failures), checks: formatNumber(entry.checks24h ?? 0) })}</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
