import { useMemo } from 'react';
import {
  Badge, ButtonGroup, DataTable, EmptyState, ErrorState, SkeletonTable, formatBytes, useAsync, useStoredState,
} from '@qodalis/console-kit';
import { getContainers, getStats, type Container, type Stats } from './api';
import { useContainerActions } from './ContainerActions';
import ContainerDetail from './ContainerDetail';
import { useApi, useDocker, usePolling, type Go } from './DockerContext';
import { NONE, filterContainers, healthVariant, portsText, stateVariant } from './format';
import { useI18n } from './i18n';
import { INPUT, LINK, Toolbar } from './ui';

const REFRESH_MS = 5000;

/** Containers: the list, or one container's detail when `?container=` names it. */
export default function ContainersTab({ container, view, go }: { container: string | null; view: string | null; go: Go }) {
  return container ? <ContainerDetail id={container} view={view} go={go} /> : <ContainerList go={go} />;
}

function ContainerList({ go }: { go: Go }) {
  const { t, formatNumber } = useI18n();
  const api = useApi();
  const { host } = useDocker();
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
  const statsOf = (c: Container) => byId.get(c.id);

  if (list.loading && !list.data) return <SkeletonTable rows={6} columns={7} label={t('docker.loading')} />;
  if (list.error && !list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const open = (c: Container) => go({ container: c.id });

  return (
    <div className="space-y-3">
      <Toolbar>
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
      <DataTable
        data={rows}
        keyExtractor={c => c.id}
        defaultSort={{ key: 'name', direction: 'asc' }}
        emptyMessage={<EmptyState message={(list.data?.containers.length ?? 0) === 0 ? t('docker.noContainers') : t('docker.noMatch')} />}
        columns={[
          {
            key: 'name',
            header: t('docker.col.name'),
            sortValue: c => c.name,
            render: c => (
              <div className="min-w-0">
                <button type="button" onClick={() => open(c)} className={`${LINK} font-medium text-left`}>{c.name}</button>
                {c.protected && <span className="ml-2 align-middle"><Badge variant="info">{t('docker.protected')}</Badge></span>}
              </div>
            ),
          },
          { key: 'image', header: t('docker.col.image'), sortValue: c => c.image, render: c => <span className="text-xs break-words min-w-[9rem] inline-block">{c.image}</span> },
          { key: 'state', header: t('docker.col.state'), sortValue: c => c.state, render: c => <Badge variant={stateVariant(c.state)} dot>{t(`docker.state.${c.state}`)}</Badge> },
          { key: 'status', header: t('docker.col.status'), render: c => <span className="text-xs text-muted whitespace-nowrap">{c.status}</span> },
          {
            key: 'health',
            header: t('docker.col.health'),
            render: c => (c.health ? <Badge variant={healthVariant(c.health)}>{t(`docker.health.${c.health}`)}</Badge> : <span className="text-subtle">{NONE}</span>),
          },
          { key: 'ports', header: t('docker.col.ports'), render: c => <span className="text-xs font-mono break-all">{portsText(c.ports) || NONE}</span> },
          {
            key: 'stack',
            header: t('docker.col.stack'),
            sortValue: c => c.stack,
            render: c => (c.stack ? (
              <button type="button" onClick={() => go({ tab: 'stacks', stack: c.stack ?? undefined })} className={`${LINK} text-xs`}>{c.stack}</button>
            ) : <span className="text-subtle">{NONE}</span>),
          },
          {
            key: 'cpu',
            header: t('docker.col.cpu'),
            sortValue: c => statsOf(c)?.cpuPercent ?? null,
            render: c => <span className="tabular-nums text-xs">{statsOf(c) ? `${formatNumber(statsOf(c)!.cpuPercent, { maximumFractionDigits: 1 })}%` : NONE}</span>,
          },
          {
            key: 'memory',
            header: t('docker.col.memory'),
            sortValue: c => statsOf(c)?.memoryBytes ?? null,
            render: c => <span className="tabular-nums text-xs whitespace-nowrap">{statsOf(c) ? formatBytes(statsOf(c)!.memoryBytes, formatNumber) : NONE}</span>,
          },
          {
            key: 'actions',
            header: '',
            render: c => {
              const { items, overflow } = controls(c);
              if (items.length === 0 && overflow.length === 0) return null;
              return <ButtonGroup label={t('docker.actionsFor', { name: c.name })} items={items} overflow={overflow} />;
            },
          },
        ]}
      />
      {dialog}
    </div>
  );
}
