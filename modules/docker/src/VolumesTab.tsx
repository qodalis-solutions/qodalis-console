import { useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Modal, SkeletonTable, formatBytes, useAsync, useConfirm, useConsole } from '@qodalis/console-kit';
import { createVolume, getVolumes, pruneVolumes, removeVolume, type Volume } from './api';
import { useAction, useApi, useDocker } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** Volumes: the list, create (`docker:admin`), remove and prune. */
export default function VolumesTab() {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const list = useAsync(() => getVolumes(api, host), [api, host]);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [driver, setDriver] = useState('');

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run('create', () => createVolume(api, { name: name.trim(), ...(driver.trim() ? { driver: driver.trim() } : {}) }, host), t('docker.created', { name: name.trim() }))) {
      setCreating(false);
      setName('');
      setDriver('');
      list.refresh();
    }
  };

  const remove = (v: Volume) =>
    void confirm({
      title: t('docker.removeVolumeTitle', { name: v.name }),
      message: v.inUse ? t('docker.removeVolumeInUse') : t('docker.removeVolumeMessage'),
      confirmLabel: t('docker.action.remove'),
      tone: 'danger',
      onConfirm: async () => {
        if (await run(`rm:${v.name}`, () => removeVolume(api, v.name, host), t('docker.removed', { name: v.name }))) list.refresh();
      },
    });

  const prune = () =>
    void confirm({
      title: t('docker.pruneVolumesTitle'),
      message: t('docker.pruneVolumesMessage'),
      confirmLabel: t('docker.prune'),
      tone: 'danger',
      onConfirm: async () => {
        let result: Awaited<ReturnType<typeof pruneVolumes>> | undefined;
        if (await run('prune', async () => void (result = await pruneVolumes(api, host)))) {
          notify(t('docker.pruned', { count: result?.removed.length ?? 0, size: formatBytes(result?.reclaimedBytes ?? 0, formatNumber) }), 'success');
          list.refresh();
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={5} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      {can.admin && (
        <Toolbar>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('docker.createVolume')}</button>
          <button type="button" className={`${BUTTON} ml-auto`} disabled={busy !== null} onClick={prune}>{t('docker.pruneVolumes')}</button>
        </Toolbar>
      )}
      <DataTable
        data={list.data.volumes}
        keyExtractor={v => v.name}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={t('docker.noVolumes')} />}
        columns={[
          { key: 'name', header: t('docker.col.name'), sortValue: v => v.name, render: v => (<div><Trunc text={v.name} className="font-medium" max="max-w-[14rem] xl:max-w-[24rem]" /><MobileMeta><Badge variant={v.inUse ? 'success' : 'neutral'}>{v.inUse ? t('docker.inUse') : t('docker.unused')}</Badge><span>{v.driver}</span></MobileMeta></div>) },
          { key: 'driver', header: t('docker.col.driver'), className: 'hidden sm:table-cell', sortValue: v => v.driver, render: v => v.driver },
          { key: 'inUse', header: t('docker.col.state'), className: 'hidden sm:table-cell', sortValue: v => String(v.inUse), render: v => <Badge variant={v.inUse ? 'success' : 'neutral'}>{v.inUse ? t('docker.inUse') : t('docker.unused')}</Badge> },
          { key: 'stack', header: t('docker.col.stack'), className: 'hidden md:table-cell', render: v => v.stack ?? <span className="text-subtle">{NONE}</span> },
          { key: 'mountpoint', header: t('docker.col.mountpoint'), className: 'hidden lg:table-cell', render: v => <Trunc text={v.mountpoint || NONE} className="font-mono text-xs" /> },
          { key: 'created', header: t('docker.col.created'), className: 'hidden lg:table-cell', sortValue: v => (v.createdAt ? Date.parse(v.createdAt) : null), render: v => <span className="text-xs text-muted whitespace-nowrap">{v.createdAt ? formatDate(v.createdAt) : NONE}</span> },
          {
            key: 'actions',
            header: '',
            render: v => can.admin ? <RowActions label={t('docker.actionsFor', { name: v.name })} items={[{ key: 'rm', label: t('docker.action.remove'), tone: 'danger', ariaLabel: `${t('docker.action.remove')} ${v.name}`, disabled: busy !== null, onClick: () => remove(v) }]} /> : null,
          },
        ]}
      />
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('docker.createVolume')}
        actions={
          <>
            <button type="button" className={BUTTON} onClick={() => setCreating(false)}>{t('docker.cancel')}</button>
            <button type="submit" form="docker-volume-form" className={PRIMARY_BUTTON} disabled={busy !== null || !name.trim()}>{t('docker.create')}</button>
          </>
        }
      >
        <form id="docker-volume-form" onSubmit={create} className="space-y-3">
          <label className="block text-xs text-muted space-y-1">
            {t('docker.col.name')}
            <input value={name} onChange={e => setName(e.target.value)} className={INPUT} autoFocus autoComplete="off" required />
          </label>
          <label className="block text-xs text-muted space-y-1">
            {t('docker.col.driver')}
            <input value={driver} onChange={e => setDriver(e.target.value)} placeholder="local" className={INPUT} autoComplete="off" />
          </label>
        </form>
      </Modal>
      {dialog}
    </div>
  );
}
