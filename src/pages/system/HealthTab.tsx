import { EmptyState, ErrorState, SkeletonTable } from '@qodalis/console-kit';
import { usePoll } from '../events/stats/usePoll';
import Badge from '../../components/Badge';
import { getCopiesQuietly } from '../../api/copies';
import { getServiceHealth } from '../../api/status';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import type { ServiceHealth } from '../../types';
import { copyNames } from '../copies/model';
import { sortHealth } from './healthModel';

const VARIANT: Record<ServiceHealth['state'], 'success' | 'error' | 'neutral'> = { ok: 'success', failing: 'error', unknown: 'neutral' };

/** Health tab: the entries the server reports (name, state, message, since), failing ones first. */
export default function HealthTab() {
  const { t, formatDate, formatNumber } = useI18n();
  const health = useApi(getServiceHealth, []);
  const copies = useApi(getCopiesQuietly, []);
  usePoll(() => Promise.all([health.refresh(), copies.refresh()]), 10);
  if (health.loading && !health.data && !health.error) return <SkeletonTable rows={4} columns={3} />;
  if (health.error && !health.data) return <ErrorState title={t('system.healthFailed')} error={health.error} onRetry={health.refetch} />;
  if (!health.data) return <EmptyState message={t('system.healthUnsupported')} />;
  const names = copyNames(copies.data?.items ?? []);
  // This copy's own failing entries are in the list above already; the others' are listed with the copy's name
  const remote = (copies.data?.items ?? []).filter(c => !c.self).flatMap(c => (c.health ?? []).map(h => ({ copy: names.get(c.instanceId) ?? c.host, id: c.instanceId, entry: h })));
  if (health.data.length === 0 && remote.length === 0) return <EmptyState message={t('system.noHealth')} />;
  const label = { ok: t('overview.serviceOk'), failing: t('overview.serviceFailing'), unknown: t('overview.serviceUnknown') };
  const when = (iso: string) => formatDate(iso, { dateStyle: 'short', timeStyle: 'short' });
  // Over all copies: this copy's entries, plus the failing entries the other copies report (they list only those).
  // Raw numbers: `t` formats them itself and picks the plural from them; an entry in no known state is not checked yet
  const own = health.data.length;
  const ok = health.data.filter(e => e.state === 'ok').length;
  const failing = health.data.filter(e => e.state === 'failing').length + remote.length;
  const count = own + remote.length;
  const unknown = count - ok - failing;
  const numbers = { count, failing, unknown, ok };
  const summary = failing > 0
    ? { text: t('system.healthFailing', numbers), tone: 'text-error' }
    : unknown > 0
      ? { text: t('system.healthSomeUnknown', numbers), tone: 'text-muted' }
      : { text: t('system.healthAllOk', numbers), tone: 'text-text' };
  return (
    <div className="space-y-4">
    {count > 0 && <p role="status" data-testid="health-summary" className={`text-sm ${summary.tone}`}>{summary.text}</p>}
    <ul className="bg-surface border border-border rounded-xl divide-y divide-border" aria-label={t('system.tabHealth')}>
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
    {remote.length > 0 && (
      <section aria-label={t('copies.healthTitle')} className="bg-surface border border-border rounded-xl p-4 space-y-2" data-testid="health-copies">
        <h3 className="text-sm font-semibold text-heading">{t('copies.healthTitle')}</h3>
        <ul className="divide-y divide-border">
          {remote.map(r => (
            <li key={`${r.id}:${r.entry.id}`} className="py-2 text-sm space-y-0.5" data-copy-entry={`${r.id}:${r.entry.id}`}>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-text font-medium break-all">{r.entry.name}</span>
                <Badge variant="error">{label.failing}</Badge>
                <Badge variant="neutral">{t('copies.inCopy', { copy: r.copy })}</Badge>
              </div>
              {r.entry.error && <p className="text-xs text-error break-words">{r.entry.error}</p>}
            </li>
          ))}
        </ul>
      </section>
    )}
    </div>
  );
}
