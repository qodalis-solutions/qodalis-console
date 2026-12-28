import {
  ChoiceSelect, DataTable, EmptyState, ErrorState, ExtensionLink, NoAccessState, PageHeader, Pagination, Select, SkeletonTable,
  useApi, useAsync, useClampPage, useConsole, useLiveReload, useQueryPaging,
} from '@qodalis/console-kit';
import { listTasks } from '../api';
import { NONE } from '../flowParts';
import type { Abilities } from '../flowsView';
import { useI18n } from '../i18n';
import { TASK_STATUSES, type TaskStatus } from '../types';
import { BUTTON, Toolbar, Trunc } from '../ui';
import { TaskStateBadge, personName } from './taskParts';

type Go = (patch: Record<string, string | undefined>) => void;

/**
 * `/x/flows/tasks`: the tasks waiting for the person (open ones whose actors match them, and those they claimed), paged
 * by the server; the state and the flow filter in the URL; `flows:admin` may switch to every task. A row opens the task.
 */
export default function TasksPage({ params, go, can, open }: { params: URLSearchParams; go: Go; can: Abilities; open: (to: string) => void }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const { user } = useConsole();
  void user;
  const status = (params.get('state') ?? '') as TaskStatus | '';
  const flow = params.get('flow') ?? '';
  const all = params.get('scope') === 'all' && can.admin;
  const paging = useQueryPaging();
  const list = useAsync(
    () => listTasks(api, { status: status || undefined, flow: flow || undefined, scope: all ? 'all' : undefined, page: paging.page + 1, size: paging.pageSize }),
    [api, status, flow, all, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  useLiveReload('flow:task-*', list.refresh, { delay: 1000 });
  if (!can.tasks) return <NoAccessState permission="flows:tasks" />;
  const filtered = !!(status || flow);

  return (
    <>
      <PageHeader title={t('flows.tasks.title')} subtitle={t('flows.tasks.subtitle')} actions={<ExtensionLink to="/" className={BUTTON}>{t('flows.back')}</ExtensionLink>} />
      <div className="p-4 sm:p-6 space-y-3">
        <Toolbar>
          {can.admin && (
            <Select<string>
              label={t('flows.tasks.scope.label')}
              value={all ? 'all' : 'mine'}
              onChange={v => go({ scope: v === 'all' ? 'all' : undefined })}
              options={[{ value: 'mine', label: t('flows.tasks.scope.mine') }, { value: 'all', label: t('flows.tasks.scope.all') }]}
            />
          )}
          <Select<string>
            label={t('flows.tasks.filter.status')}
            placeholder={t('flows.tasks.filter.status')}
            value={status || null}
            onChange={v => go({ state: v })}
            onClear={() => go({ state: undefined })}
            options={TASK_STATUSES.map(s => ({ value: s, label: t(`flows.tasks.status.${s}` as const) }))}
          />
          <ChoiceSelect provider="flows" size="sm" width="responsive" label={t('flows.tasks.filter.flow')} placeholder={t('flows.tasks.filter.flow')} value={flow} onChange={v => go({ flow: v || undefined })} fallbackToText allowCustom />
          {filtered && <button type="button" className={BUTTON} onClick={() => go({ state: undefined, flow: undefined })}>{t('flows.filter.clear')}</button>}
        </Toolbar>
        {list.loading && !list.data ? (
          <SkeletonTable rows={5} columns={5} label={t('flows.loading')} />
        ) : !list.data ? (
          <ErrorState title={t('flows.tasks.list.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <DataTable
              data={list.data.items}
              keyExtractor={task => task.id}
              onRowClick={task => open(`/tasks/${encodeURIComponent(task.id)}`)}
              emptyMessage={<EmptyState message={filtered ? t('flows.tasks.list.noMatch') : t('flows.tasks.list.empty')} />}
              columns={[
                {
                  key: 'task',
                  header: t('flows.tasks.col.task'),
                  render: task => (
                    <div className="min-w-0">
                      <ExtensionLink to={`/tasks/${encodeURIComponent(task.id)}`} onClick={e => e.stopPropagation()} className="text-sm font-medium text-heading hover:underline"><Trunc text={task.title} max="max-w-[18rem] xl:max-w-[30rem]" /></ExtensionLink>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted sm:hidden"><TaskStateBadge task={task} /><span className="font-mono">{task.flowName}</span></div>
                    </div>
                  ),
                },
                { key: 'flow', header: t('flows.tasks.col.flow'), className: 'hidden sm:table-cell', render: task => <span className="font-mono text-xs text-muted">{task.flowName}</span> },
                { key: 'status', header: t('flows.tasks.col.status'), className: 'hidden sm:table-cell whitespace-nowrap', render: task => <TaskStateBadge task={task} /> },
                { key: 'claimedBy', header: t('flows.tasks.col.claimedBy'), className: 'hidden md:table-cell', render: task => <span className="text-xs text-muted">{personName(task.claimedBy) ?? NONE}</span> },
                { key: 'due', header: t('flows.tasks.col.due'), className: 'hidden md:table-cell whitespace-nowrap', render: task => (task.dueAt ? <span className="text-xs text-muted" title={formatDate(task.dueAt)}>{formatRelative(task.dueAt)}</span> : <span className="text-xs text-subtle">{NONE}</span>) },
                { key: 'created', header: t('flows.tasks.col.created'), className: 'hidden lg:table-cell whitespace-nowrap', render: task => <span className="text-xs text-muted" title={formatDate(task.createdAt)}>{formatRelative(task.createdAt)}</span> },
              ]}
            />
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
    </>
  );
}
