import {
  DataTable, EmptyState, ErrorState, ExtensionLink, Pagination, SearchBox, Select, SkeletonTable,
  useApi, useAsync, useClampPage, useLiveReload, useQueryPaging,
} from '@qodalis/console-kit';
import { listFlows, taskCount } from './api';
import type { Abilities } from './flowsView';
import { LastRun, NONE, OriginBadge, StateBadge, TriggerCell } from './flowParts';
import { useFlowActions } from './flowActions';
import { useI18n } from './i18n';
import { BUTTON, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

export type Go = (patch: Record<string, string | undefined>) => void;

const FILTER_KEYS = ['q', 'enabled'] as const;

/**
 * The flows list: search and the enabled filter in the URL, paged by the server; a row opens the flow, and the actions
 * (Run, Enable or Disable, Duplicate, Export, Delete) depend on the permissions and on where the flow comes from.
 */
export default function ListPage({ params, go, can, open }: { params: URLSearchParams; go: Go; can: Abilities; open: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const filters = Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>;
  const filterKey = JSON.stringify(filters);
  const paging = useQueryPaging();
  const list = useAsync(
    () => listFlows(api, { q: filters.q, enabled: filters.enabled === '' ? undefined : filters.enabled === 'true', page: paging.page + 1, size: paging.pageSize }),
    [api, filterKey, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  // The list follows what happens to flows and their runs (a burst of events reloads once)
  useLiveReload('flow:*', list.refresh, { delay: 1000 });
  const set = (key: (typeof FILTER_KEYS)[number], value: string) => go({ [key]: value || undefined });
  const filtered = FILTER_KEYS.some(k => filters[k]);
  // The open tasks for the person (a server without them answers nothing: the button then shows no count)
  const tasks = useAsync(() => (can.tasks ? taskCount(api).catch(() => null) : Promise.resolve(null)), [api, can.tasks]);
  useLiveReload('flow:task-*', tasks.refresh, { delay: 1000 });
  const openTasks = tasks.data?.open ?? 0;
  const { actions, dialogs } = useFlowActions({ can, open, refresh: list.refresh });
  const rowActions = (flow: Parameters<typeof actions>[0]) => {
    const { items, overflow } = actions(flow);
    return <RowActions label={t('flows.action.label', { name: flow.name })} items={items} overflow={overflow} />;
  };

  const newButton = can.edit ? <button type="button" className={PRIMARY_BUTTON} onClick={() => open('/new')}>{t('flows.new')}</button> : undefined;

  return (
    <div className="space-y-3">
      <Toolbar>
        <button type="button" className={BUTTON} onClick={() => open('/overview')}>{t('flows.stats.button')}</button>
        {newButton}
        {can.edit && <button type="button" className={BUTTON} onClick={() => open('/import')}>{t('flows.import')}</button>}
        <button type="button" className={BUTTON} onClick={() => open('/runs')}>{t('flows.runs.all')}</button>
        {can.tasks && <button type="button" className={BUTTON} onClick={() => open('/tasks')}>{openTasks > 0 ? t('flows.tasks.buttonCount', { count: openTasks }) : t('flows.tasks.button')}</button>}
        <button type="button" className={BUTTON} onClick={() => open('/actions')}>{t('flows.actions.button')}</button>
        {can.admin && <button type="button" className={BUTTON} onClick={() => open('/sources')}>{t('flows.sources.button')}</button>}
        <SearchBox value={filters.q} onApply={v => set('q', v)} label={t('flows.filter.search')} />
        <Select<string>
          label={t('flows.filter.state')}
          placeholder={t('flows.filter.state')}
          value={filters.enabled || null}
          onChange={v => set('enabled', v)}
          onClear={() => set('enabled', '')}
          options={[{ value: 'true', label: t('flows.state.enabled') }, { value: 'false', label: t('flows.state.disabled') }]}
        />
        {filtered && <button type="button" className={BUTTON} onClick={() => go(Object.fromEntries(FILTER_KEYS.map(k => [k, undefined])))}>{t('flows.filter.clear')}</button>}
      </Toolbar>

      {list.loading && !list.data ? (
        <SkeletonTable rows={5} columns={5} label={t('flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('flows.list.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={f => f.id}
            onRowClick={f => open(`/${encodeURIComponent(f.id)}`)}
            emptyMessage={<EmptyState message={filtered ? t('flows.list.noMatch') : t('flows.list.empty')} action={filtered ? undefined : newButton} />}
            columns={[
              {
                key: 'name',
                header: t('flows.col.name'),
                render: f => (
                  <div className="min-w-0">
                    <ExtensionLink to={`/${encodeURIComponent(f.id)}`} onClick={e => e.stopPropagation()} className="font-mono text-sm font-medium text-heading hover:underline whitespace-nowrap">{f.name}</ExtensionLink>
                    <MobileMeta>
                      <StateBadge flow={f} />
                      <TriggerCell flow={f} />
                    </MobileMeta>
                  </div>
                ),
              },
              {
                key: 'title',
                header: t('flows.col.title'),
                className: 'hidden sm:table-cell',
                render: f => (
                  <div className="min-w-0">
                    {f.title ? <Trunc text={f.title} className="text-sm text-text" max="max-w-[14rem] 2xl:max-w-[22rem]" /> : <span className="text-xs text-subtle">{NONE}</span>}
                    {f.description && <Trunc text={f.description} className="text-xs text-subtle" max="max-w-[14rem] 2xl:max-w-[26rem]" />}
                  </div>
                ),
              },
              { key: 'trigger', header: t('flows.col.trigger'), className: 'hidden md:table-cell whitespace-nowrap', render: f => <TriggerCell flow={f} /> },
              { key: 'state', header: t('flows.col.state'), className: 'hidden sm:table-cell whitespace-nowrap', render: f => <StateBadge flow={f} /> },
              { key: 'origin', header: t('flows.col.origin'), className: 'hidden 2xl:table-cell whitespace-nowrap', render: f => <OriginBadge flow={f} /> },
              { key: 'lastRun', header: t('flows.col.lastRun'), className: 'hidden md:table-cell', render: f => <LastRun flow={f} /> },
              { key: 'actions', header: '', className: 'w-px whitespace-nowrap', render: f => <div onClick={e => e.stopPropagation()}>{rowActions(f)}</div> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {dialogs}
    </div>
  );
}
