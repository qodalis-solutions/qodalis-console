import { useMemo, useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, SkeletonTable, formatBytes, useAsync, useConfirm, useConsole } from '@qodalis/console-kit';
import { getImages, pruneImages, pullImage, removeImage, type Image } from './api';
import { useAction, useApi, useDocker } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { OperationsPanel, useOperations } from './operations';
import { BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** Images: the list, pull (with the operation's progress), remove and prune. */
export default function ImagesTab() {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const list = useAsync(() => getImages(api, host), [api, host]);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [image, setImage] = useState('');
  const { operations, track } = useOperations(['pull'], list.refresh);

  const images = useMemo(() => list.data?.images ?? [], [list.data]);

  const pull = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = image.trim();
    if (!name) return;
    if (await run('pull', async () => track((await pullImage(api, name, host)).operation))) setImage('');
  };

  const remove = (img: Image) => {
    const name = img.tags[0] ?? img.shortId;
    void confirm({
      title: t('docker.removeImageTitle', { name }),
      message: img.containers > 0 ? t('docker.removeImageUsed', { count: img.containers }) : t('docker.removeImageMessage'),
      confirmLabel: t('docker.action.remove'),
      tone: 'danger',
      onConfirm: async () => {
        // An image used by containers needs force (the server answers 409 otherwise, and says so)
        if (await run(`rm:${img.id}`, () => removeImage(api, img.id, host, img.containers > 0), t('docker.removed', { name }))) list.refresh();
      },
    });
  };

  const prune = (all: boolean) =>
    void confirm({
      title: t(all ? 'docker.pruneImagesAllTitle' : 'docker.pruneImagesTitle'),
      message: t(all ? 'docker.pruneImagesAllMessage' : 'docker.pruneImagesMessage'),
      confirmLabel: t('docker.prune'),
      tone: 'danger',
      onConfirm: async () => {
        let result: Awaited<ReturnType<typeof pruneImages>> | undefined;
        if (await run('prune', async () => void (result = await pruneImages(api, host, all)))) {
          notify(t('docker.pruned', { count: result?.removed.length ?? 0, size: formatBytes(result?.reclaimedBytes ?? 0, formatNumber) }), 'success');
          list.refresh();
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={5} columns={6} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.manage && (
          <form onSubmit={pull} className="flex flex-1 min-w-[16rem] gap-2">
            <input aria-label={t('docker.pullImage')} placeholder={t('docker.pullPlaceholder')} value={image} onChange={e => setImage(e.target.value)} className={`${INPUT} sm:max-w-sm`} autoComplete="off" spellCheck={false} />
            <button type="submit" className={PRIMARY_BUTTON} disabled={busy !== null || !image.trim()}>{t('docker.pull')}</button>
          </form>
        )}
        {can.admin && (
          <div className="flex gap-2 ml-auto">
            <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => prune(false)}>{t('docker.pruneDangling')}</button>
            <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => prune(true)}>{t('docker.pruneUnused')}</button>
          </div>
        )}
      </Toolbar>
      <OperationsPanel operations={operations} />
      {list.error && <ErrorState compact title={t('docker.refreshFailed')} error={list.error} />}
      <DataTable
        data={images}
        keyExtractor={i => i.id}
        defaultSort={{ key: 'created', direction: 'desc' }}
        emptyMessage={<EmptyState message={t('docker.noImages')} />}
        columns={[
          {
            key: 'tags',
            header: t('docker.col.image'),
            sortValue: i => i.tags[0] ?? null,
            render: i => (
              <div className="space-y-0.5">
                {i.tags.length === 0 ? <span className="text-subtle">{'<none>'}</span> : i.tags.map(tag => <Trunc key={tag} text={tag} className="text-sm" max="max-w-[16rem] xl:max-w-[28rem]" />)}
                {i.dangling && <Badge variant="warning">{t('docker.dangling')}</Badge>}
                <MobileMeta><span className="tabular-nums">{formatBytes(i.sizeBytes, formatNumber)}</span><span>{t('docker.col.usedBy')}: {i.containers}</span></MobileMeta>
              </div>
            ),
          },
          { key: 'id', header: t('docker.col.id'), className: 'hidden md:table-cell', render: i => <span className="font-mono text-xs">{i.shortId}</span> },
          { key: 'size', header: t('docker.col.size'), className: 'hidden sm:table-cell', sortValue: i => i.sizeBytes, render: i => <span className="tabular-nums text-xs whitespace-nowrap">{formatBytes(i.sizeBytes, formatNumber)}</span> },
          { key: 'created', header: t('docker.col.created'), className: 'hidden md:table-cell', sortValue: i => (i.createdAt ? Date.parse(i.createdAt) : null), render: i => <span className="text-xs text-muted whitespace-nowrap">{i.createdAt ? formatDate(i.createdAt) : NONE}</span> },
          { key: 'used', header: t('docker.col.usedBy'), className: 'hidden sm:table-cell', sortValue: i => i.containers, render: i => <span className="tabular-nums">{i.containers}</span> },
          {
            key: 'actions',
            header: '',
            render: i =>
              can.admin ? (
                <RowActions
                  label={t('docker.actionsFor', { name: i.tags[0] ?? i.shortId })}
                  items={[{ key: 'rm', label: t('docker.action.remove'), tone: 'danger', ariaLabel: `${t('docker.action.remove')} ${i.tags[0] ?? i.shortId}`, disabled: busy !== null, onClick: () => remove(i) }]}
                />
              ) : null,
          },
        ]}
      />
      {dialog}
    </div>
  );
}
