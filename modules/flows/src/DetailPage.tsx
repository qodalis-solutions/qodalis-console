import { useMemo } from 'react';
import {
  ApiError, Badge, DataTable, EmptyState, ErrorState, ExtensionLink, PageHeader, SkeletonText,
  useApi, useAsync, useLiveReload, usePageContext, useQueryParams,
} from '@qodalis/console-kit';
import { getFlow, getVersion, listRuns } from './api';
import FlowGraph from './builder/FlowGraph';
import { LastRun, NONE, OriginBadge, StateBadge, TriggerCell, TriggerErrorPanel } from './flowParts';
import { useFlowActions } from './flowActions';
import type { Abilities } from './flowsView';
import { useI18n } from './i18n';
import RunDetail from './RunDetail';
import { runsLink } from './statsModel';
import RunsTab, { RunStatusBadge, VersionText, useRunParam } from './RunsTab';
import { durationOf, formatDuration } from './runView';
import type { FlowDefinition, FlowDetail } from './types';
import { BUTTON, RowActions, Tabs } from './ui';
import VersionsTab from './VersionsTab';

type TabId = 'overview' | 'versions' | 'runs';
const TABS: TabId[] = ['overview', 'versions', 'runs'];

function Note({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="note" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-text">
      <span className="min-w-0">{children}</span>
      {action && <span className="ml-auto flex gap-2">{action}</span>}
    </div>
  );
}

function Facts({ definition, flow }: { definition: FlowDefinition; flow: FlowDetail }) {
  const { t } = useI18n();
  const limits = definition.limits ?? {};
  const permissions = definition.permissions ?? [];
  return (
    <dl className="grid gap-3 sm:grid-cols-2 text-xs">
      <div><dt className="text-subtle">{t('flows.detail.trigger')}</dt><dd className="mt-0.5"><TriggerCell flow={flow} /></dd></div>
      <div><dt className="text-subtle">{t('flows.detail.lastRun')}</dt><dd className="mt-0.5"><LastRun flow={flow} /></dd></div>
      <div>
        <dt className="text-subtle">{t('flows.detail.permissions')}</dt>
        <dd className="mt-0.5 flex flex-wrap gap-1">
          {permissions.length === 0 ? <span className="text-muted">{t('flows.detail.noPermissions')}</span> : permissions.map(p => <Badge key={p} variant="neutral">{p}</Badge>)}
        </dd>
      </div>
      <div>
        <dt className="text-subtle">{t('flows.detail.limits')}</dt>
        <dd className="mt-0.5 text-muted">
          {limits.maxConcurrentRuns === undefined && limits.overlap === undefined && limits.maxQueued === undefined ? t('flows.detail.defaultLimits') : (
            <ul>
              {limits.maxConcurrentRuns !== undefined && <li>{t('flows.detail.limit.maxConcurrentRuns', { value: limits.maxConcurrentRuns })}</li>}
              {limits.overlap !== undefined && <li>{t('flows.detail.limit.overlap', { value: limits.overlap })}</li>}
              {limits.maxQueued !== undefined && <li>{t('flows.detail.limit.maxQueued', { value: limits.maxQueued })}</li>}
            </ul>
          )}
        </dd>
      </div>
      {flow.description && <div className="sm:col-span-2"><dt className="text-subtle">{t('flows.detail.description')}</dt><dd className="mt-0.5 text-text">{flow.description}</dd></div>}
    </dl>
  );
}

function LatestRuns({ flow }: { flow: FlowDetail }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const [, openRun] = useRunParam();
  const list = useAsync(() => listRuns(api, { flow: flow.id, size: 5 }), [api, flow.id]);
  useLiveReload('flow:run-*', list.refresh, { delay: 1000 });
  if (!list.data) return list.error ? <ErrorState title={t('flows.runs.loadFailed')} error={list.error} onRetry={list.refetch} /> : <SkeletonText lines={3} label={t('flows.loading')} />;
  return (
    <DataTable
      data={list.data.items}
      keyExtractor={r => r.id}
      onRowClick={r => openRun(r.id)}
      emptyMessage={<p className="py-3 text-xs text-muted">{t('flows.runs.empty')}</p>}
      columns={[
        { key: 'status', header: t('flows.runs.col.status'), render: r => <RunStatusBadge status={r.status} /> },
        { key: 'version', header: t('flows.runs.col.version'), render: r => <VersionText run={r} /> },
        { key: 'started', header: t('flows.runs.col.started'), render: r => { const at = r.startedAt ?? r.createdAt; return <span className="text-xs text-muted" title={formatDate(at)}>{formatRelative(at)}</span>; } },
        { key: 'duration', header: t('flows.runs.col.duration'), className: 'hidden sm:table-cell', render: r => { const ms = durationOf(r.startedAt, r.completedAt); return <span className="text-xs text-muted">{ms === null ? NONE : formatDuration(ms)}</span>; } },
      ]}
    />
  );
}

/** The published graph (the draft when nothing is published) with the facts about the flow and its latest runs. */
function Overview({ flow, can }: { flow: FlowDetail; can: Abilities }) {
  const { t } = useI18n();
  const api = useApi();
  const published = (flow.publishedVersion ?? 0) > 0;
  const shown = useAsync<FlowDefinition>(
    () => (published ? getVersion(api, flow.id, flow.publishedVersion!).then(v => v.definition) : Promise.resolve(flow.definition)),
    // The draft matters only while nothing is published: a refreshed flow has a new definition object but the same published version
    [api, flow.id, flow.publishedVersion, published ? null : flow.definition, published],
  );
  const edit = can.edit ? <ExtensionLink to={`/${encodeURIComponent(flow.id)}/edit`} className={BUTTON}>{t('flows.action.edit')}</ExtensionLink> : undefined;
  return (
    <div className="space-y-4">
      {!published && <Note action={edit}>{t('flows.detail.notPublished')}</Note>}
      {published && flow.hasDraftChanges && <Note action={edit}>{t('flows.detail.unpublished')}</Note>}
      {shown.error ? (
        <ErrorState title={t('flows.versions.loadFailed')} error={shown.error} onRetry={shown.refetch} />
      ) : !shown.data ? (
        <SkeletonText lines={6} label={t('flows.loading')} />
      ) : (
        <>
          <Facts definition={shown.data} flow={flow} />
          <FlowGraph definition={shown.data} className="h-[26rem]" />
        </>
      )}
      <section aria-label={t('flows.detail.latestRuns')} className="space-y-2">
        <h4 className="text-sm font-medium text-heading">{t('flows.detail.latestRuns')}</h4>
        <LatestRuns flow={flow} />
        <ExtensionLink to={`/${encodeURIComponent(flow.id)}?tab=runs`} className="text-xs text-accent underline">{t('flows.detail.allRuns')}</ExtensionLink>
      </section>
    </div>
  );
}

/**
 * `/<id>`: the flow's header and actions (the list's, shared) over three tabs kept in `?tab=`: overview, versions and
 * runs. `?run=<id>` opens a run's detail over the page.
 */
const GONE = Symbol('gone');

export default function DetailPage({ id, can, open }: { id: string; can: Abilities; open: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [params, setParams] = useQueryParams();
  const [runId, openRun] = useRunParam();
  // A 404 is not an error to retry: the flow was deleted (the overview's rows link by flow id), its runs stay
  const detail = useAsync<FlowDetail | typeof GONE>(() => getFlow(api, id).catch(e => { if (e instanceof ApiError && e.status === 404) return GONE; throw e; }), [api, id]);
  useLiveReload('flow:*', detail.refresh, { delay: 1000 });
  const shown = detail.data && detail.data !== GONE ? detail.data : undefined;
  usePageContext(shown && {
    plugin: 'flows',
    kind: 'flow',
    id: shown.id,
    title: shown.title || shown.name,
    data: { name: shown.name, enabled: shown.enabled, publishedVersion: shown.publishedVersion ?? 0, hasDraftChanges: !!shown.hasDraftChanges },
  });
  const { actions, dialogs } = useFlowActions({
    can,
    open,
    refresh: detail.refresh,
    afterDelete: () => open('/'),
    afterDuplicate: (copy, name) => open(`/${encodeURIComponent(copy?.id ?? name)}`),
  });
  const tab: TabId = TABS.includes(params.get('tab') as TabId) ? (params.get('tab') as TabId) : 'overview';
  const tabs = useMemo(() => TABS.map(x => ({ id: x, label: t(`flows.tab.${x}`) })), [t]);

  if (detail.data === GONE) {
    return (
      <div className="p-4 sm:p-6 space-y-3" data-testid="flow-gone">
        <EmptyState message={t('flows.stats.gone')} />
        <div className="flex justify-center"><ExtensionLink to={runsLink({ flow: id })} className={BUTTON}>{t('flows.stats.goneRuns')}</ExtensionLink></div>
      </div>
    );
  }
  if (detail.error && !detail.data) return <div className="p-4 sm:p-6"><ErrorState title={t('flows.detail.loadFailed')} error={detail.error} onRetry={detail.refetch} /></div>;
  if (!detail.data) return <div className="p-4 sm:p-6"><SkeletonText lines={6} label={t('flows.loading')} /></div>;
  const flow = detail.data;
  const { items, overflow } = actions(flow, { edit: true });
  const setTab = (next: string) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next === 'overview') out.delete('tab');
    else out.set('tab', next);
    return out;
  });

  return (
    <>
      <PageHeader
        title={flow.title || flow.name}
        subtitle={flow.title ? flow.name : undefined}
        actions={
          <>
            <ExtensionLink to="/" className={BUTTON}>{t('flows.back')}</ExtensionLink>
            <RowActions label={t('flows.action.label', { name: flow.name })} items={items} overflow={overflow} />
          </>
        }
      />
      <div className="px-4 sm:px-6 pt-3 flex flex-wrap items-center gap-2">
        <StateBadge flow={flow} mark={false} />
        <OriginBadge flow={flow} />
      </div>
      <TriggerErrorPanel flow={flow} />
      <div className="px-4 sm:px-6 pt-2">
        <Tabs tabs={tabs} active={tab} onChange={setTab} label={t('flows.title')} />
      </div>
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="p-4 sm:p-6">
        {tab === 'overview' && <Overview flow={flow} can={can} />}
        {tab === 'versions' && <VersionsTab flow={flow} can={can} open={open} />}
        {tab === 'runs' && <RunsTab flowId={flow.id} />}
      </div>
      {runId && <RunDetail key={runId} id={runId} can={can} onClose={() => openRun(null)} showFlowLink={false} />}
      {dialogs}
    </>
  );
}
