import { useMemo, useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Modal, SkeletonTable, useAsync, useConfirm, useConsole, useStoredState } from '@qodalis/console-kit';
import { createNetwork, getNetworks, pruneNetworks, removeNetwork, type Network } from './api';
import { useAction, useApi, useDocker, type Go } from './DockerContext';
import { NONE } from './format';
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
  const list = useAsync(() => getNetworks(api, host), [api, host]);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [driver, setDriver] = useState('');
  const [subnet, setSubnet] = useState('');
  const [internal, setInternal] = useState(false);
  const [query, setQuery] = useStoredState<string>('docker.networks.query', v => v, () => '');
  const [selected, setSelected] = useState<string | null>(null);

  const all = list.data?.networks;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (all ?? []).filter(n => !q || [n.name, n.driver, n.stack ?? '', ...n.subnets].some(x => x.toLowerCase().includes(q)));
  }, [all, query]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { name: name.trim(), ...(driver.trim() ? { driver: driver.trim() } : {}), ...(internal ? { internal: true } : {}), ...(subnet.trim() ? { subnet: subnet.trim() } : {}) };
    if (await run('create', () => createNetwork(api, body, host), t('docker.created', { name: name.trim() }))) {
      setCreating(false);
      setName('');
      setDriver('');
      setSubnet('');
      setInternal(false);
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
        <input type="search" aria-label={t('docker.lst.searchNetworks')} placeholder={t('docker.lst.searchNetworks')} value={query} onChange={e => setQuery(e.target.value)} className={`${INPUT} sm:max-w-xs`} autoComplete="off" spellCheck={false} />
        {can.admin && <button type="button" className={`${BUTTON} ml-auto`} disabled={busy !== null} onClick={prune}>{t('docker.pruneNetworks')}</button>}
      </Toolbar>
      {selected && <NetworkDetail key={selected} id={selected} go={go} onClose={() => setSelected(null)} onChanged={list.refresh} />}
      <DataTable
        data={rows}
        keyExtractor={n => n.id}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={t((all?.length ?? 0) === 0 ? 'docker.noNetworks' : 'docker.lst.noMatch')} />}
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
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('docker.createNetwork')}
        actions={
          <>
            <button type="button" className={BUTTON} onClick={() => setCreating(false)}>{t('docker.cancel')}</button>
            <button type="submit" form="docker-network-form" className={PRIMARY_BUTTON} disabled={busy !== null || !name.trim()}>{t('docker.create')}</button>
          </>
        }
      >
        <form id="docker-network-form" onSubmit={create} className="space-y-3">
          <label className="block text-xs text-muted space-y-1">
            {t('docker.col.name')}
            <input value={name} onChange={e => setName(e.target.value)} className={INPUT} autoFocus autoComplete="off" required />
          </label>
          <label className="block text-xs text-muted space-y-1">
            {t('docker.col.driver')}
            <input value={driver} onChange={e => setDriver(e.target.value)} placeholder={t('docker.eg', { value: 'bridge' })} className={INPUT} autoComplete="off" />
          </label>
          <label className="block text-xs text-muted space-y-1">
            {t('docker.subnet')}
            <input value={subnet} onChange={e => setSubnet(e.target.value)} placeholder={t('docker.eg', { value: '172.30.0.0/16' })} className={INPUT} autoComplete="off" />
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} />
            {t('docker.internalNetwork')}
          </label>
        </form>
      </Modal>
      {dialog}
    </div>
  );
}
