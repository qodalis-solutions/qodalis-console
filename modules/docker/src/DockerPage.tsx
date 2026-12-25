import { useCallback, useMemo } from 'react';
import { ErrorState, PageHeader, Select, SkeletonPage, useAsync, useConsole, useQueryParams } from '@qodalis/console-kit';
import { getHosts } from './api';
import { DockerProvider, abilities, useApi, usePolling, type DockerState } from './DockerContext';
import { useI18n } from './i18n';
import { needsProtectedServer, configHref } from './format';
import { Tabs } from './ui';
import ContainersTab from './ContainersTab';
import StacksTab from './StacksTab';
import ImagesTab from './ImagesTab';
import VolumesTab from './VolumesTab';
import NetworksTab from './NetworksTab';
import SystemTab from './SystemTab';
import RegistriesTab from './RegistriesTab';
import OverviewTab from './overview/OverviewTab';

export const TABS = ['overview', 'containers', 'stacks', 'images', 'volumes', 'networks', 'registries', 'system'] as const;
export type TabId = (typeof TABS)[number];
const PAGING_KEYS = ['page', 'size', 'regpage', 'regsize', 'evpage', 'evsize'];
const isTab = (value: string | null): value is TabId => !!value && (TABS as readonly string[]).includes(value);

/**
 * The tab a URL opens: `?tab=` when it names an allowed tab; without it the Overview, except for the links from before
 * the Overview existed: `container`, `view`, `form` or `image` open Containers, `stack` opens Stacks.
 */
export function tabOf(params: URLSearchParams, allowed: readonly TabId[] = TABS): TabId {
  const wanted = params.get('tab');
  if (isTab(wanted) && allowed.includes(wanted)) return wanted;
  if (['container', 'view', 'form', 'image'].some(key => params.has(key))) return 'containers';
  if (params.has('stack')) return 'stacks';
  return 'overview';
}

/** The Docker page (`/x/docker`): the selected host in `?host=`, the tab in `?tab=`, a container or stack in `?container=` / `?stack=`. */
export default function DockerPage() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const hosts = useAsync(() => getHosts(api), [api]);
  usePolling(hosts.refresh, 30_000);

  const hostParam = params.get('host') || undefined;
  const list = useMemo(() => hosts.data?.hosts ?? [], [hosts.data]);
  const defaultHost = list.find(h => h.default);
  const hostInfo = hostParam ? list.find(h => h.name === hostParam) : defaultHost;
  const readOnly = hosts.data?.readOnly ?? false;
  const state: DockerState = useMemo(
    () => ({ host: hostParam, hostInfo, readOnly, can: abilities(hasPermission, readOnly) }),
    [hostParam, hostInfo, readOnly, hasPermission],
  );
  const tabs = TABS.filter(id => id !== 'registries' || hasPermission('docker:admin'));
  const tab = tabOf(params, tabs);

  const go = useCallback(
    (patch: Record<string, string | undefined>) =>
      setParams(prev => {
        const next = new URLSearchParams(prev);
        // An old link without `?tab=` opens Containers or Stacks: make that explicit before its `container` / `stack` goes away
        if (!next.has('tab') && !('tab' in patch)) {
          const opened = tabOf(next);
          if (opened !== 'overview') next.set('tab', opened);
        }
        // Another tab or host is another list: it starts from its first page and the default size
        if ('tab' in patch || 'host' in patch) for (const key of PAGING_KEYS) next.delete(key);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }),
    [setParams],
  );

  const tabItems = tabs.map(id => ({ id, label: t(`docker.tab.${id}`) }));

  const picker =
    list.length > 1 ? (
      <Select
        label={t('docker.host')}
        value={hostInfo?.name ?? null}
        onChange={name => go({ host: name === defaultHost?.name ? undefined : name, container: undefined, stack: undefined })}
        options={list.map(h => ({
          value: h.name,
          label: h.reachable ? h.name : `${h.name} · ${t('docker.unreachableShort')}`,
          description: h.endpoint,
        }))}
      />
    ) : null;

  let body;
  if (hosts.loading && !hosts.data) body = <SkeletonPage label={t('docker.loading')} />;
  else if (needsProtectedServer(hosts.error)) {
    body = (
      <div data-testid="unprotected" role="alert" className="rounded-xl border border-warning/30 bg-warning/[0.06] p-6 space-y-3 max-w-2xl">
        <h3 className="text-base font-semibold text-heading">{t('docker.unprotectedTitle')}</h3>
        <p className="text-sm text-text font-mono break-words">{hosts.error}</p>
        <p className="text-sm text-muted">{t('docker.unprotectedHint')}</p>
        {hasPermission('config:read') && <a href={configHref()} className="inline-block text-sm text-accent hover:underline">{t('docker.openSettings')} ↗</a>}
      </div>
    );
  } else if (hosts.error || !hosts.data) body = <ErrorState title={t('docker.loadFailed')} error={hosts.error} onRetry={hosts.refetch} />;
  else if (hostParam && !hostInfo) body = <ErrorState title={t('docker.unknownHost', { host: hostParam })} onRetry={() => go({ host: undefined })} />;
  else if (hostInfo && !hostInfo.reachable) {
    body = (
      <div data-testid="host-unreachable">
        <ErrorState title={t('docker.unreachable', { host: hostInfo.name })} error={hostInfo.error} onRetry={hosts.refetch} />
      </div>
    );
  } else {
    body = (
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} key={`${hostParam ?? ''}:${tab}`}>
        {tab === 'overview' && <OverviewTab range={params.get('range')} chart={params.get('chart')} go={go} />}
        {tab === 'containers' && <ContainersTab container={params.get('container')} view={params.get('view')} form={params.get('form')} image={params.get('image')} go={go} />}
        {tab === 'stacks' && <StacksTab stack={params.get('stack')} go={go} />}
        {tab === 'images' && <ImagesTab go={go} />}
        {tab === 'volumes' && <VolumesTab go={go} />}
        {tab === 'networks' && <NetworksTab go={go} />}
        {tab === 'registries' && <RegistriesTab />}
        {tab === 'system' && <SystemTab />}
      </div>
    );
  }

  return (
    <DockerProvider value={state}>
      <PageHeader
        title={t('docker.title')}
        subtitle={hostInfo?.version ? t('docker.subtitle', { version: hostInfo.version, endpoint: hostInfo.endpoint }) : t('docker.subtitleShort')}
        actions={
          <>
            {readOnly && <span className="text-[11px] px-2 py-0.5 rounded-full border border-warning/30 bg-warning/15 text-warning">{t('docker.readOnly')}</span>}
            {picker}
          </>
        }
      />
      {!needsProtectedServer(hosts.error) && <Tabs tabs={tabItems} active={tab} label={t('docker.title')} onChange={id => go({ tab: id === 'overview' ? undefined : id, container: undefined, stack: undefined, view: undefined, image: undefined, form: undefined })} />}
      <div className="p-4 sm:p-6 space-y-4">{body}</div>
    </DockerProvider>
  );
}
