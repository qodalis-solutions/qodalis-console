import { useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, FormField, Modal, Pagination, SkeletonTable, SubmitButton, required, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging } from '@qodalis/console-kit';
import { createNetwork, getNetworks, pruneNetworks, removeNetwork, type Network } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { NONE } from './format';
import { useListSearch } from './listSearch';
import { useI18n, type MessageKey } from './i18n';
import NetworkDetail from './NetworkDetail';
import { networkRules } from './rules';
import { ACTIONS_COL, BUTTON, INPUT, LINK, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** Networks: the list, search, a detail panel (connect and disconnect containers), create (`docker:admin`), remove and prune. */
export default function NetworksTab({ go }: { go?: Go }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const paging = useQueryPaging();
  const search = useListSearch('docker.networks.query', paging);
  const list = useAsync(() => getNetworks(api, host, { q: search.q, page: paging.page + 1, size: paging.pageSize }), [api, host, search.q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [creating, setCreating] = useState(false);
  const form = useForm({ initial: { name: '', driver: '', subnet: '', internal: false }, rules: { name: required() } });
  const [selected, setSelected] = useState<string | null>(null);

  const rows = list.data?.items ?? [];

  const create = async ({ name, driver, subnet, internal }: { name: string; driver: string; subnet: string; internal: boolean }) => {
    const body = { name: name.trim(), ...(driver.trim() ? { driver: driver.trim() } : {}), ...(internal ? { internal: true } : {}), ...(subnet.trim() ? { subnet: subnet.trim() } : {}) };
    if (await run('create', () => createNetwork(api, body, host), t('docker.created', { name: name.trim() }), form.applyServerError)) {
      setCreating(false);
      form.reset();
      list.refresh();
    }
  };

  const remove = (n: Network) =>
    void confirm({
      title: t('docker.removeNetworkTitle', { name: n.name }),
      message: t('docker.removeNetworkMessage'),
      confirmLabel: t('docker.action.remove'),
      tone: 'danger',
      onConfirm: async () => {
        if (await run(`rm:${n.id}`, () => removeNetwork(api, n.id, host), t('docker.removed', { name: n.name }))) list.refresh();
      },
    });

  const prune = () =>
    void confirm({
      title: t('docker.pruneNetworksTitle'),
      message: t('docker.pruneNetworksMessage'),
      confirmLabel: t('docker.prune'),
      tone: 'danger',
      onConfirm: async () => {
        let removed = 0;
        if (await run('prune', async () => void (removed = (await pruneNetworks(api, host)).removed.length))) {
          notify(t('docker.prunedCount', { count: removed }), 'success');
          list.refresh();
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={6} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3 min-w-0">
      <Toolbar>
        {can.admin && <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('docker.createNetwork')}</button>}
        <input type="search" aria-label={t('docker.lst.searchNetworks')} placeholder={t('docker.lst.searchNetworks')} value={search.text} onChange={e => search.setText(e.target.value)} className={`${INPUT} sm:max-w-xs`} autoComplete="off" spellCheck={false} />
        {can.admin && <button type="button" className={`${BUTTON} ml-auto`} disabled={busy !== null} onClick={prune}>{t('docker.pruneNetworks')}</button>}
      </Toolbar>
      {selected && <NetworkDetail key={selected} id={selected} go={go} onClose={() => setSelected(null)} onChanged={list.refresh} />}
      <DataTable
        data={rows}
        keyExtractor={n => n.id}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={t(search.q ? 'docker.lst.noMatch' : 'docker.noNetworks')} />}
        columns={[
          {
            key: 'name',
            header: t('docker.col.name'),
            sortValue: n => n.name,
            render: n => (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={`${LINK} block text-left font-medium`} aria-label={t('docker.lst.details', { name: n.name })} onClick={() => setSelected(n.id)}>
                  <Trunc text={n.name} max="max-w-[12rem] sm:max-w-[16rem] xl:max-w-[24rem]" />
                </button>
                {n.builtin && <Badge variant="info">{t('docker.builtin')}</Badge>}
                {n.internal && <Badge variant="neutral">{t('docker.internal')}</Badge>}
                <MobileMeta><span>{n.driver}</span><span>{t('docker.col.containers')}: {n.containers}</span></MobileMeta>
              </div>
            ),
          },
          { key: 'driver', header: t('docker.col.driver'), className: 'hidden sm:table-cell', sortValue: n => n.driver, render: n => n.driver },
          { key: 'scope', header: t('docker.col.scope'), className: 'hidden xl:table-cell', render: n => n.scope },
          { key: 'subnets', header: t('docker.col.subnets'), className: 'hidden md:table-cell', render: n => <Trunc text={n.subnets.join(', ') || NONE} className="font-mono text-xs" /> },
          { key: 'containers', header: t('docker.col.containers'), className: 'hidden sm:table-cell', sortValue: n => n.containers, render: n => <span className="tabular-nums">{n.containers}</span> },
          { key: 'stack', header: t('docker.col.stack'), className: 'hidden md:table-cell', render: n => n.stack ?? <span className="text-subtle">{NONE}</span> },
          { key: 'created', header: t('docker.col.created'), className: 'hidden xl:table-cell', render: n => <span className="text-xs text-muted whitespace-nowrap">{n.createdAt ? formatDate(n.createdAt) : NONE}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: n => {
              if (!can.admin) return null;
              const rule = networkRules(n).remove;
              return <RowActions label={t('docker.actionsFor', { name: n.name })} items={[{ key: 'rm', label: t('docker.action.remove'), tone: 'danger', ariaLabel: `${t('docker.action.remove')} ${n.name}`, disabled: !rule.enabled || busy !== null, title: rule.why ? t(rule.why.key as MessageKey, rule.why.params) : undefined, onClick: () => remove(n) }]} />;
            },
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('docker.createNetwork')}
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
            {p => <input {...p} placeholder={t('docker.eg', { value: 'bridge' })} className={INPUT} autoComplete="off" />}
          </FormField>
          <FormField form={form} name="subnet" label={t('docker.subnet')}>
            {p => <input {...p} placeholder={t('docker.eg', { value: '172.30.0.0/16' })} className={INPUT} autoComplete="off" />}
          </FormField>
          <label className="inline-flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={form.values.internal} onChange={e => form.setValue('internal', e.target.checked)} />
            {t('docker.internalNetwork')}
          </label>
        </form>
      </Modal>
      {dialog}
    </div>
  );
}
