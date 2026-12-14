import { useCallback, useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, FormField, Modal, Pagination, SkeletonTable, SubmitButton, formatBytes, required, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging } from '@qodalis/console-kit';
import { createVolume, getVolumes, pruneVolumes, removeVolume, type Volume } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { NONE } from './format';
import { useListSearch } from './listSearch';
import { useI18n, type MessageKey } from './i18n';
import { volumeRules } from './rules';
import VolumeDetail from './VolumeDetail';
import { ACTIONS_COL, BUTTON, INPUT, LINK, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** Volumes: the list, search, a detail panel, create (`docker:admin`), remove and prune. */
export default function VolumesTab({ go }: { go?: Go }) {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const paging = useQueryPaging();
  const search = useListSearch('docker.volumes.query', paging);
  const list = useAsync(() => getVolumes(api, host, { q: search.q, page: paging.page + 1, size: paging.pageSize }), [api, host, search.q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [creating, setCreating] = useState(false);
  const form = useForm({ initial: { name: '', driver: '' }, rules: { name: required() } });
  const [selected, setSelected] = useState<string | null>(null);
  const [usedBy, setUsedBy] = useState<Record<string, number>>({});
  const onUsedBy = useCallback((volume: string, count: number) => setUsedBy(prev => (prev[volume] === count ? prev : { ...prev, [volume]: count })), []);

  const rows = list.data?.items ?? [];

  const create = async ({ name, driver }: { name: string; driver: string }) => {
    if (await run('create', () => createVolume(api, { name: name.trim(), ...(driver.trim() ? { driver: driver.trim() } : {}) }, host), t('docker.created', { name: name.trim() }), form.applyServerError)) {
      setCreating(false);
      form.reset();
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
    <div className="space-y-3 min-w-0">
      <Toolbar>
        {can.admin && <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('docker.createVolume')}</button>}
        <input type="search" aria-label={t('docker.lst.searchVolumes')} placeholder={t('docker.lst.searchVolumes')} value={search.text} onChange={e => search.setText(e.target.value)} className={`${INPUT} sm:max-w-xs`} autoComplete="off" spellCheck={false} />
        {can.admin && <button type="button" className={`${BUTTON} ml-auto`} disabled={busy !== null} onClick={prune}>{t('docker.pruneVolumes')}</button>}
      </Toolbar>
      {selected && <VolumeDetail key={selected} name={selected} go={go} onClose={() => setSelected(null)} onUsedBy={onUsedBy} />}
      <DataTable
        data={rows}
        keyExtractor={v => v.name}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={t(search.q ? 'docker.lst.noMatch' : 'docker.noVolumes')} />}
        columns={[
          {
            key: 'name',
            header: t('docker.col.name'),
            sortValue: v => v.name,
            render: v => (
              <div className="min-w-0">
                <button type="button" className={`${LINK} block text-left font-medium`} aria-label={t('docker.lst.details', { name: v.name })} onClick={() => setSelected(v.name)}>
                  <Trunc text={v.name} max="max-w-[12rem] sm:max-w-[14rem] xl:max-w-[16rem] 2xl:max-w-[24rem]" />
                </button>
                <MobileMeta><Badge variant={v.inUse ? 'success' : 'neutral'}>{v.inUse ? t('docker.inUse') : t('docker.unused')}</Badge><span>{v.driver}</span></MobileMeta>
              </div>
            ),
          },
          { key: 'driver', header: t('docker.col.driver'), className: 'hidden md:table-cell', sortValue: v => v.driver, render: v => v.driver },
          { key: 'inUse', header: t('docker.col.state'), className: 'hidden sm:table-cell', sortValue: v => String(v.inUse), render: v => <Badge variant={v.inUse ? 'success' : 'neutral'}>{v.inUse ? t('docker.inUse') : t('docker.unused')}</Badge> },
          { key: 'stack', header: t('docker.col.stack'), className: 'hidden lg:table-cell', render: v => v.stack ?? <span className="text-subtle">{NONE}</span> },
          { key: 'mountpoint', header: t('docker.col.mountpoint'), className: 'hidden xl:table-cell', render: v => <Trunc text={v.mountpoint || NONE} className="font-mono text-xs" max="max-w-[10rem] 2xl:max-w-[24rem]" /> },
          { key: 'created', header: t('docker.col.created'), className: 'hidden xl:table-cell', sortValue: v => (v.createdAt ? Date.parse(v.createdAt) : null), render: v => <span className="text-xs text-muted whitespace-nowrap">{v.createdAt ? formatDate(v.createdAt) : NONE}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: v => {
              if (!can.admin) return null;
              const rule = volumeRules(v, usedBy[v.name] ?? 0).remove;
              return <RowActions label={t('docker.actionsFor', { name: v.name })} items={[{ key: 'rm', label: t('docker.action.remove'), tone: 'danger', ariaLabel: `${t('docker.action.remove')} ${v.name}`, disabled: !rule.enabled || busy !== null, title: rule.why ? t(rule.why.key as MessageKey, rule.why.params) : undefined, onClick: () => remove(v) }]} />;
            },
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('docker.createVolume')}
        actions={
          <>
            <button type="button" className={BUTTON} onClick={() => setCreating(false)}>{t('docker.cancel')}</button>
            <SubmitButton form={form} labels={{ name: t('docker.col.name') }} className={PRIMARY_BUTTON} disabled={busy !== null}>{t('docker.create')}</SubmitButton>
          </>
        }
      >
        <form id={form.formId} onSubmit={form.handleSubmit(create)} noValidate className="space-y-3">
          <FormField form={form} name="name" label={t('docker.col.name')}>
            {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
          </FormField>
          <FormField form={form} name="driver" label={t('docker.col.driver')}>
            {p => <input {...p} placeholder={t('docker.eg', { value: 'local' })} className={INPUT} autoComplete="off" />}
          </FormField>
        </form>
      </Modal>
      {dialog}
    </div>
  );
}
