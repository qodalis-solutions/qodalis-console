import { Link } from 'react-router';
import { usePolled } from './usePolled';
import { getServiceHealth } from '../../api/status';
import { useI18n } from '../../i18n';
import type { AppInfo, ServiceHealth } from '../../types';
import ErrorBoundary from '../../components/ErrorBoundary';

const DOT: Record<ServiceHealth['state'], string> = { ok: 'bg-success', failing: 'bg-error', unknown: 'bg-subtle' };

/** The app's name, version, build time and start (when `/status` has `app`). Nothing when the server sends none. */
export function AppCard({ app }: { app?: AppInfo | null }) {
  const { t, formatDate } = useI18n();
  if (!app || (!app.name && !app.version && !app.builtAt)) return null;
  const rows: Array<[string, string | undefined, boolean]> = [
    [t('overview.app'), app.name ?? undefined, false],
    [t('overview.version'), app.version ?? undefined, true],
    [t('overview.appBuilt'), app.builtAt ? formatDate(app.builtAt) : undefined, false],
    [t('overview.appStarted'), app.startedAt ? formatDate(app.startedAt) : undefined, false],
  ];
  return (
    <ErrorBoundary label={t('overview.app')}>
      <section className="bg-surface border border-border rounded-xl p-5" data-testid="app-card">
        <h3 className="text-sm font-semibold text-heading mb-3">{t('overview.app')}</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
          {rows.filter(([, value]) => value).map(([label, value, mono]) => (
            <div key={label} className="flex justify-between gap-4 min-w-0">
              <dt className="text-subtle shrink-0">{label}</dt>
              <dd className={`text-text text-xs text-right truncate ${mono ? 'font-mono' : ''}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </ErrorBoundary>
  );
}

/** The outside services with their state. Hidden when the registry is empty or the server has none (404). */
export function ServicesCard() {
  const { t, formatDate, formatNumber } = useI18n();
  const { data: services } = usePolled(getServiceHealth);
  if (!services || services.length === 0) return null;
  const stateLabel = { ok: t('overview.serviceOk'), failing: t('overview.serviceFailing'), unknown: t('overview.serviceUnknown') };
  const when = (iso: string) => formatDate(iso, { dateStyle: 'short', timeStyle: 'short' });
  return (
    <ErrorBoundary label={t('overview.outsideServices')}>
      <section className="bg-surface border border-border rounded-xl overflow-hidden" data-testid="services-card">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-heading">{t('overview.outsideServices')}</h3>
          <Link to="/system/health" className="text-xs text-primary hover:underline">{t('system.allHealth')}</Link>
        </div>
        <ul className="divide-y divide-border">
          {services.map(service => {
            const checks = service.checks24h ?? 0;
            const failures = service.failures24h ?? 0;
            return (
              <li key={service.id} className="px-4 py-2.5 text-sm" data-service={service.id}>
                <div className="flex items-center gap-3 min-w-0">
                  <span role="img" aria-label={stateLabel[service.state]} className={`w-2 h-2 rounded-full shrink-0 ${DOT[service.state] ?? DOT.unknown}`} />
                  <span className="text-text truncate" title={service.description ?? undefined}>{service.name}</span>
                  <span className={`ml-auto text-xs whitespace-nowrap ${service.state === 'failing' ? 'text-error' : 'text-subtle'}`}>{stateLabel[service.state] ?? stateLabel.unknown}</span>
                </div>
                <div className="mt-1 pl-5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-subtle">
                  {service.state === 'unknown' && !service.lastOkAt && !service.lastFailureAt ? (
                    <span>{t('overview.serviceUnknown')}</span>
                  ) : (
                    <>
                      {service.lastOkAt && <span>{t('overview.serviceLastOk', { time: when(service.lastOkAt) })}</span>}
                      {service.lastFailureAt && <span>{t('overview.serviceLastFailure', { time: when(service.lastFailureAt) })}</span>}
                      <span>{failures > 0 ? t('overview.serviceFailures24h', { failures: formatNumber(failures), checks: formatNumber(checks) }) : t('overview.serviceNoFailures24h')}</span>
                    </>
                  )}
                </div>
                {service.state === 'failing' && service.lastError && (
                  <div className="mt-1 pl-5 text-[11px] text-error break-words line-clamp-2">{service.lastError}</div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </ErrorBoundary>
  );
}
