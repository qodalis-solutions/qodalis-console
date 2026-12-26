import { ErrorState, SkeletonTable } from '@qodalis/console-kit';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import Badge from '../../components/Badge';
import { getCacheStatsOptional } from '../../api/cache';
import { getCopies } from '../../api/copies';
import { getEventTransport } from '../../api/events';
import { getCapabilities, getServerVersion, getStatus } from '../../api/status';
import { useApi } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import CopiesSection from './CopiesSection';
import { formatMemorySize, formatUptime, systemMemoryNote } from '../overview/systemMemory';

const KINDS: Record<string, string> = { node: 'Node.js', dotnet: '.NET', python: 'Python' };

interface Row { label: string; value: ReactNode; mono?: boolean }

function Section({ title, rows }: { title: string; rows: Array<Row | null> }) {
  const shown = rows.filter((r): r is Row => r !== null);
  if (shown.length === 0) return null;
  return (
    <section aria-label={title} className="bg-surface border border-border rounded-xl p-5">
      <h3 className="text-sm font-semibold text-heading mb-3">{title}</h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
        {shown.map(r => (
          <div key={r.label} className="flex justify-between gap-4 min-w-0">
            <dt className="text-subtle shrink-0">{r.label}</dt>
            <dd className={`text-text text-xs text-right break-all ${r.mono ? 'font-mono' : ''}`}>{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A value the server did not send is not a row. */
const row = (label: string, value: ReactNode | null | undefined, mono = false): Row | null => (value === null || value === undefined || value === '' ? null : { label, value, mono });

/**
 * Server tab: what this server is, read only. Everything comes from routes that exist (status, version, capabilities, the
 * events transport, the cache stats); a field the server does not send, or a route it does not have, leaves its row out.
 */
export default function ServerTab() {
  const { t, formatNumber } = useI18n();
  const info = useApi(async () => {
    const status = await getStatus();
    const [version, capabilities, transport, cache, copies] = await Promise.all([
      getServerVersion().catch(() => null),
      getCapabilities().catch(() => null),
      getEventTransport().catch(() => null),
      getCacheStatsOptional().catch(() => null),
      // A server without the route (404) or a person without admin:access has no section
      getCopies().catch(() => null),
    ]);
    return { status, version: version ?? capabilities?.version ?? null, transport, cache, copies };
  }, []);
  const refresh = info.refresh;
  useEffect(() => {
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (info.loading && !info.data) return <SkeletonTable rows={6} columns={2} />;
  if (!info.data) return <ErrorState title={t('system.serverFailed')} error={info.error} onRetry={info.refetch} />;
  const { status, version, transport, cache, copies } = info.data;
  const main = cache?.stores?.find(s => s.id === 'main');
  const cacheKind = main?.kind ?? cache?.backend;
  const cacheShared = main?.shared ?? cache?.shared;
  const memoryNote = systemMemoryNote(status, t, formatNumber);
  return (
    <div className="space-y-4" data-testid="system-server">
      <Section
        title={t('system.sectionServer')}
        rows={[
          row(t('system.name'), status.app?.name),
          row(t('system.version'), version, true),
          row(t('system.kind'), status.platform ? (KINDS[status.platform] ?? status.platform) : null),
          row(t('system.instanceId'), status.instanceId, true),
          row(t('system.deploymentId'), status.deploymentId, true),
        ]}
      />
      <Section
        title={t('system.sectionRuntime')}
        rows={[
          row(t('system.os'), status.os),
          row(t('system.runtime'), status.platformVersion, true),
          row(t('system.uptime'), typeof status.uptimeSeconds === 'number' ? formatUptime(status.uptimeSeconds, t) : null),
          row(t('system.memory'), typeof status.memoryUsageMb === 'number' ? `${formatMemorySize(status.memoryUsageMb, formatNumber)}${memoryNote ? ` · ${memoryNote}` : ''}` : null),
          row(t('system.cpu'), typeof status.cpuUsagePercent === 'number' ? `${formatNumber(status.cpuUsagePercent, { maximumFractionDigits: 1 })} %` : null),
        ]}
      />
      <Section
        title={t('system.sectionServices')}
        rows={[
          row(t('system.eventTransport'), transport ? <span className="inline-flex flex-wrap items-center justify-end gap-2"><span className="font-mono">{transport.name}</span><Badge variant={transport.durable ? 'success' : 'neutral'}>{transport.durable ? t('system.durable') : t('system.notDurable')}</Badge></span> : null),
          row(t('system.copies'), transport && typeof transport.instances === 'number' ? formatNumber(transport.instances) : null),
          row(t('system.cacheStore'), cacheKind ? <span className="inline-flex flex-wrap items-center justify-end gap-2"><span className="font-mono">{cacheKind}</span>{typeof cacheShared === 'boolean' && <Badge variant={cacheShared ? 'success' : 'neutral'}>{cacheShared ? t('cache.shared') : t('cache.notShared')}</Badge>}</span> : null),
        ]}
      />
      {copies && <CopiesSection answer={copies} />}
    </div>
  );
}
