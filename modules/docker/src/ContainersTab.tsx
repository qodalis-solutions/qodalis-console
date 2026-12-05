import { useMemo, useState } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, SkeletonTable, formatBytes, useAsync, useStoredState,
} from '@qodalis/console-kit';
import { getContainers, getStats, type Container, type Stats } from './api';
import BulkBar from './BulkBar';
import { useContainerActions } from './ContainerActions';
import ContainerDetail from './ContainerDetail';
import ContainerForm, { formModeOf } from './ContainerForm';
import { useApi, useDocker, usePolling, type Go } from './DockerContext';
import { NONE, filterContainers, healthVariant, portsText, stateVariant } from './format';
import { useI18n } from './i18n';
import { INPUT, LINK, MobileMeta, PRIMARY_BUTTON, ACTIONS_COL, RowActions, SelectCheckbox, Toolbar, Trunc } from './ui';

const REFRESH_MS = 5000;

/** Containers: the list, or one container's detail when `?container=` names it. */
export default function ContainersTab({ container, view, form, image, go }: { container: string | null; view: string | null; form: string | null; image?: string | null; go: Go }) {
  const { can } = useDocker();
  const mode = can.admin ? formModeOf(form) : null;
  if (mode && (mode === 'create' || container)) return <ContainerForm mode={mode} id={container} image={image ?? null} go={go} />;
  return container ? <ContainerDetail id={container} view={view} go={go} /> : <ContainerList go={go} />;
}

function ContainerList({ go }: { go: Go }) {
  const { t, formatNumber } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const [query, setQuery] = useStoredState<string>('docker.containers.query', v => v, () => '');
  const [showStopped, setShowStopped] = useStoredState<boolean>('docker.containers.showStopped', v => v === 'true', () => true);
  const list = useAsync(() => getContainers(api, host, { all: true }), [api, host]);
  // Stats are optional: a failure leaves the CPU and memory cells empty, not the list failed
  const stats = useAsync(() => getStats(api, host).catch(() => null), [api, host]);
  usePolling(() => {
    list.refresh();
    stats.refresh();
  }, REFRESH_MS);
  const { controls, dialog } = useContainerActions(list.refresh);

  const byId = useMemo(() => new Map<string, Stats>((stats.data?.stats ?? []).map(s => [s.id, s])), [stats.data]);
  const rows = useMemo(() => filterContainers(list.data?.containers ?? [], query, showStopped), [list.data, query, showStopped]);
  // The selection is by id, so the polling refresh keeps it; only the visible rows count
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = useMemo(() => rows.filter(c => picked.has(c.id)), [rows, picked]);
  const toggle = (id: string, on: boolean) => setPicked(prev => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const toggleAll = (on: boolean) => setPicked(prev => {
    const next = new Set(prev);
    for (const c of rows) { if (on) next.add(c.id); else next.delete(c.id); }
    return next;
  });
  const statsOf = (c: Container) => byId.get(c.id);

  if (list.loading && !list.data) return <SkeletonTable rows={6} columns={7} label={t('docker.loading')} />;
  if (list.error && !list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const open = (c: Container) => go({ container: c.id });
  /** What the columns hidden below 2xl hold: status, stack and published ports. */
  const detail = (c: Container) => [c.status, c.stack, portsText(c.ports)].filter(Boolean).join(' · ');

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.admin && <button type="button" className={PRIMARY_BUTTON} onClick={() => go({ form: 'new' })}>{t('docker.form.new')}</button>}
        <input
          type="search"
          aria-label={t('docker.search')}
          placeholder={t('docker.search')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          className={`${INPUT} sm:max-w-xs`}
        />
        <label className="inline-flex items-center gap-2 text-xs text-muted min-h-8">
          <input type="checkbox" role="switch" checked={showStopped} onChange={e => setShowStopped(e.target.checked)} />
          {t('docker.showStopped')}
        </label>
        <span className="text-xs text-subtle ml-auto">{t('docker.containerCount', { count: rows.length })}</span>
      </Toolbar>
      {list.error && <ErrorState compact title={t('docker.refreshFailed')} error={list.error} />}
      <BulkBar selected={selected} onClear={() => setPicked(new Set())} onDone={list.refresh} />
      <DataTable
        data={rows}
        keyExtractor={c => c.id}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={(list.data?.containers.length ?? 0) === 0 ? t('docker.noContainers') : t('docker.noMatch')} />}
        columns={[
          ...(can.manage ? [{
            key: 'select',
            header: t('docker.bulk.header'),
            className: 'w-10',
            headerContent: (
              <SelectCheckbox
                label={t('docker.bulk.selectAll')}
                checked={rows.length > 0 && selected.length === rows.length}
                indeterminate={selected.length > 0 && selected.length < rows.length}
                disabled={rows.length === 0}
                onChange={toggleAll}
              />
            ),
            render: (c: Container) => <SelectCheckbox label={t('docker.bulk.select', { name: c.name })} checked={picked.has(c.id)} onChange={on => toggle(c.id, on)} />,
          }] : []),
          {
            key: 'name',
            header: t('docker.col.name'),
            sortValue: c => c.name,
            render: c => (
              <div className="min-w-0">
                <button type="button" onClick={() => open(c)} className={`${LINK} font-medium text-left whitespace-nowrap`}>{c.name}</button>
                {c.protected && <span className="ml-2 align-middle"><Badge variant="info">{t('docker.protected')}</Badge></span>}
                <div className="hidden sm:block 2xl:hidden text-xs text-muted truncate max-w-[18rem] xl:max-w-[22rem]" title={detail(c)}>{detail(c)}</div>
                <MobileMeta>
                  <Badge variant={stateVariant(c.state)} dot>{t(`docker.state.${c.state}`)}</Badge>
                  {c.health && <Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge>}
                  <span className="basis-full truncate max-w-[12rem]" title={c.image}>{c.image}</span>
                  {statsOf(c) && <span className="tabular-nums">{formatNumber(statsOf(c)!.cpuPercent, { maximumFractionDigits: 1 })}% · {formatBytes(statsOf(c)!.memoryBytes, formatNumber)}</span>}
                </MobileMeta>
              </div>
            ),
          },
          { key: 'image', header: t('docker.col.image'), className: 'hidden sm:table-cell', sortValue: c => c.image, render: c => <Trunc text={c.image} className="text-xs" max="max-w-[10rem] xl:max-w-[14rem] 2xl:max-w-[22rem]" /> },
          { key: 'state', header: t('docker.col.state'), className: 'hidden sm:table-cell', sortValue: c => c.state, render: c => (<div className="flex flex-col items-start gap-1"><Badge variant={stateVariant(c.state)} dot>{t(`docker.state.${c.state}`)}</Badge>{c.health && <span className="2xl:hidden"><Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge></span>}</div>) },
          { key: 'status', header: t('docker.col.status'), className: 'hidden 2xl:table-cell', render: c => <span className="text-xs text-muted whitespace-nowrap">{c.status}</span> },
          {
            key: 'health',
            header: t('docker.col.health'),
            className: 'hidden 2xl:table-cell',
            render: c => (c.health ? <Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge> : <span className="text-subtle">{NONE}</span>),
          },
          { key: 'ports', header: t('docker.col.ports'), className: 'hidden 2xl:table-cell', render: c => <Trunc text={portsText(c.ports) || NONE} className="text-xs font-mono" max="max-w-[12rem]" /> },
          {
            key: 'stack',
            header: t('docker.col.stack'),
            className: 'hidden 2xl:table-cell',
            sortValue: c => c.stack,
            render: c => (c.stack ? (
              <button type="button" onClick={() => go({ tab: 'stacks', stack: c.stack ?? undefined })} className={`${LINK} text-xs whitespace-nowrap`}>{c.stack}</button>
            ) : <span className="text-subtle">{NONE}</span>),
          },
          {
            key: 'cpu',
            header: t('docker.col.cpu'),
            className: 'hidden xl:table-cell',
            sortValue: c => statsOf(c)?.cpuPercent ?? null,
            render: c => <span className="tabular-nums text-xs">{statsOf(c) ? `${formatNumber(statsOf(c)!.cpuPercent, { maximumFractionDigits: 1 })}%` : NONE}</span>,
          },
          {
            key: 'memory',
            header: t('docker.col.memory'),
            className: 'hidden xl:table-cell',
            sortValue: c => statsOf(c)?.memoryBytes ?? null,
            render: c => <span className="tabular-nums text-xs whitespace-nowrap">{statsOf(c) ? formatBytes(statsOf(c)!.memoryBytes, formatNumber) : NONE}</span>,
          },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: c => {
              const { items, overflow } = controls(c, go);
              return <RowActions label={t('docker.actionsFor', { name: c.name })} items={items} overflow={overflow} />;
            },
          },
        ]}
      />
      {dialog}
    </div>
  );
}
