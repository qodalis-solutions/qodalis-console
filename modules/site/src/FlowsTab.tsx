import { useState } from 'react';
import { Badge, EmptyState, PluginRequired, ErrorState, Pagination, SkeletonTable, Switch, useApi, useAsync, useClampPage, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { getSiteFlows, setFlowEnabled } from './flowsApi';
import { flowEditorLink, goTo, runState, triggerWords, type SiteFlow } from './flowsView';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { ListTable, ListToolbar, NameCell, RelTime, Screen } from './layout';
import NewFlowDialog from './NewFlowDialog';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, PRIMARY_BUTTON, RowActions, Trunc } from './ui';

/** Automation → Flows: the flows of this site (made with the flows plugin, scoped to the site), a switch each, and New flow from starters. Shown only when the server has the flows plugin. */
export default function FlowsTab(props: TabProps) {
  const { t } = useI18n();
  if (props.flowsState === 'missing' || props.flowsState === 'noAccess') {
    return (
      <Screen width="list">
        <PluginRequired
          plugin="flows"
          name={t('site.nav.flows')}
          state={props.flowsState}
          title={t('site.flows.offerTitle')}
          text={t('site.flows.offerText')}
        />
      </Screen>
    );
  }
  return props.flowsState === 'ready' ? <FlowsList {...props} /> : null;
}

function FlowsList({ site, flowSteps, flowPermissions }: TabProps) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const paging = useQueryPaging();
  const list = useAsync(() => getSiteFlows(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const open = (id: string) => goTo(flowEditorLink(window.location.pathname, id));
  const viewRuns = (id: string) => goTo(flowEditorLink(window.location.pathname, id).replace(/\/edit$/, ''));

  const toggle = async (flow: SiteFlow, on: boolean) => {
    setBusy(flow.id);
    try {
      await setFlowEnabled(api, flow.id, on);
      notify(t(on ? 'site.flows.turnedOn' : 'site.flows.turnedOff', { name: flow.title || flow.name }), 'success');
      void list.refresh();
    } catch (err) {
      notify(`${t('site.flows.toggleFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.flows.loading')} />;
  if (!list.data) return <ErrorState title={t('site.flows.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const switchHint = (flow: SiteFlow) =>
    flow.origin === 'code' ? t('site.flows.codeFlow') : !flow.publishedVersion && !flow.enabled ? t('site.flows.needsPublish') : !flowPermissions.publish ? t('site.flows.needsPermission') : undefined;

  return (
    <Screen width="list">
      {flowPermissions.edit && (
        <ListToolbar>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.flows.new')}</button>
        </ListToolbar>
      )}
      <ListTable
        data={list.data.items}
        keyExtractor={f => f.id}
        emptyMessage={<EmptyState message={t('site.flows.empty')} detail={t('site.flows.emptyHint')} action={flowPermissions.edit ? <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('site.flows.new')}</button> : undefined} />}
        columns={[
          {
            key: 'name',
            header: t('site.flows.colName'),
            render: f => {
              const words = triggerWords(f.trigger);
              return (
                <NameCell meta={<span>{t(words.key, words.params)}</span>}>
                  <Trunc text={f.title || f.name} className="text-sm text-heading" max="max-w-[14rem] xl:max-w-[24rem]" />
                </NameCell>
              );
            },
          },
          {
            key: 'trigger',
            header: t('site.flows.colTrigger'),
            className: 'hidden sm:table-cell',
            render: f => {
              const words = triggerWords(f.trigger);
              return <Trunc text={t(words.key, words.params)} className="text-sm" max="max-w-[14rem] xl:max-w-[22rem]" />;
            },
          },
          {
            key: 'enabled',
            header: t('site.flows.colEnabled'),
            render: f => (
              <Switch
                checked={f.enabled}
                onChange={on => void toggle(f, on)}
                disabled={!flowPermissions.publish || busy === f.id || f.origin === 'code' || (!f.enabled && !f.publishedVersion)}
                aria-label={t('site.flows.switchFor', { name: f.title || f.name })}
                title={switchHint(f)}
              />
            ),
          },
          {
            key: 'last',
            header: t('site.flows.colLastRun'),
            className: 'hidden md:table-cell',
            render: f => {
              if (!f.lastRun) return <span className="text-xs text-muted">{t('site.flows.neverRun')}</span>;
              const state = runState(f.lastRun.status);
              return (
                <span className="inline-flex items-center gap-2">
                  <Badge variant={state.tone} dot>{t(state.key)}</Badge>
                  {f.lastRun.startedAt && <RelTime iso={f.lastRun.startedAt} />}
                </span>
              );
            },
          },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: f => (
              <RowActions
                label={t('site.flows.actionsFor', { name: f.title || f.name })}
                items={[{ key: 'open', label: t('site.flows.open'), onClick: () => open(f.id) }]}
                overflow={[
                  { key: 'runs', label: t('site.flows.viewRuns'), onSelect: () => viewRuns(f.id) },
                  ...(flowPermissions.publish && f.origin !== 'code' && (f.enabled || f.publishedVersion)
                    ? [{ key: 'toggle', label: f.enabled ? t('site.flows.turnOff') : t('site.flows.turnOn'), disabled: busy === f.id, onSelect: () => void toggle(f, !f.enabled) }]
                    : []),
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {creating && (
        <NewFlowDialog
          target={{ siteId: site.id, siteName: site.name }}
          steps={flowSteps}
          onClose={() => setCreating(false)}
          onCreated={id => {
            setCreating(false);
            open(id);
          }}
        />
      )}
    </Screen>
  );
}
