import { Chart, ErrorState, SkeletonChartCard, formatBytes, type AsyncResult } from '@qodalis/console-kit';
import type { DiskUsage } from '../api';
import type { Go } from '../DockerContext';
import { useI18n } from '../i18n';
import { LINK } from '../ui';
import { diskChart, reclaimableBytes } from './model';
import { Panel } from './Panel';

/** Disk usage by kind (images, writable layers, volumes, build cache), what can be reclaimed, and the way to the prune actions. */
export default function DiskPanel({ disk, go }: { disk: AsyncResult<DiskUsage>; go: Go }) {
  const { t, formatNumber } = useI18n();
  const title = t('docker.ov.diskTitle');
  const df = disk.data;
  const chart = df ? diskChart(df, { images: t('docker.sys.imagesUsage'), containers: t('docker.sys.containersUsage'), volumes: t('docker.sys.volumesUsage'), buildCache: t('docker.sys.buildCache') }) : null;
  const empty = !df || (chart?.total ?? 0) === 0;
  return (
    <Panel title={title}>
      {disk.loading && !df ? (
        <SkeletonChartCard height={180} label={t('docker.loading')} />
      ) : disk.error && !df ? (
        <ErrorState compact title={t('docker.loadFailed')} error={disk.error} onRetry={disk.refetch} />
      ) : (
        <>
          {chart && !empty ? <Chart data={chart} options={{ yFormat: 'bytes' }} height={180} ariaLabel={title} /> : <p role="status" className="px-4 py-6 text-center text-sm text-subtle">{t('docker.ov.diskEmpty')}</p>}
          {df && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span data-testid="reclaimable" className="text-text">{t('docker.ov.reclaimableTotal', { size: formatBytes(reclaimableBytes(df), formatNumber) })}</span>
              <button type="button" onClick={() => go({ tab: 'system' })} className={`${LINK} text-xs`}>{t('docker.ov.pruneLink')}</button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
