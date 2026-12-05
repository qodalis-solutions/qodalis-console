import { useEffect } from 'react';
import { Badge, ErrorState, useAsync } from '@qodalis/console-kit';
import { getVolume } from './api';
import { useApi, useDocker, type Go } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { BUTTON, CARD, KeyValue, LINK } from './ui';

/** A volume's details: driver, mount point, labels, creation time and the containers that use it. */
export default function VolumeDetail({ name, go, onClose, onUsedBy }: { name: string; go?: Go; onClose: () => void; onUsedBy: (name: string, count: number) => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const detail = useAsync(() => getVolume(api, name, host), [api, name, host]);
  const used = detail.data?.containers;
  useEffect(() => {
    if (used) onUsedBy(name, used.length);
  }, [used, name, onUsedBy]);

  return (
    <section aria-label={t('docker.lst.details', { name })} className={`${CARD} p-4 space-y-3 min-w-0`}>
      <div className="flex items-center gap-2">
        <h3 className="font-medium text-heading truncate min-w-0" title={name}>{name}</h3>
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onClose}>{t('docker.lst.close')}</button>
      </div>
      {!detail.data ? (
        detail.error ? <ErrorState compact title={t('docker.loadFailed')} error={detail.error} onRetry={detail.refetch} /> : <p className="text-sm text-muted">{t('docker.loading')}</p>
      ) : (
        <>
          <KeyValue
            items={[
              [t('docker.col.driver'), detail.data.volume.driver],
              [t('docker.col.mountpoint'), <span key="m" className="font-mono text-xs">{detail.data.volume.mountpoint || NONE}</span>],
              [t('docker.col.created'), detail.data.volume.createdAt ? formatDate(detail.data.volume.createdAt) : NONE],
              [t('docker.col.stack'), detail.data.volume.stack ?? NONE],
              [t('docker.lst.labels'), Object.keys(detail.data.volume.labels ?? {}).length === 0 ? NONE : (
                <span key="l" className="flex flex-wrap gap-1">{Object.entries(detail.data.volume.labels).map(([k, v]) => <Badge key={k} variant="neutral">{`${k}=${v}`}</Badge>)}</span>
              )],
            ]}
          />
          <div>
            <h4 className="text-xs text-subtle uppercase tracking-wide mb-1">{t('docker.lst.usedBy')}</h4>
            {detail.data.containers.length === 0 ? (
              <p className="text-sm text-muted">{t('docker.lst.notUsed')}</p>
            ) : (
              <ul className="text-sm space-y-0.5">
                {detail.data.containers.map(c => (
                  <li key={c.id}>
                    {go ? <button type="button" className={LINK} onClick={() => go({ tab: 'containers', container: c.id })}>{c.name}</button> : c.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
