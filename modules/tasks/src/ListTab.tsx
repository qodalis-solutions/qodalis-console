import { useMemo, useState } from 'react';
import {
  EmptyState, ErrorState, Pagination, SearchBox, Select, SkeletonTable, useApi, useAsync, useClampPage, useLiveReload, useQueryPaging,
} from '@qodalis/console-kit';
import BulkDialog from './BulkDialog';
import { getProject, listTasks } from './api';
import { useTasks } from './context';
import { useI18n } from './i18n';
import { DEFAULT_SORT, filtersFrom, hasFilters, nextSort, sortFrom, type FilterKey } from './listModel';
import { AvatarStack, DueText, LabelChip, PriorityBadge, StatusText } from './parts';
import { usePeopleOptions } from './usePeopleOptions';
import { BUTTON, PRIMARY_BUTTON, Toolbar } from './ui';
import { DUE_FILTERS, PRIORITIES, type Task, type TaskSort } from './types';

/** List: every task the account sees, with the filters of `GET /tasks` in the URL, sortable columns, a pager and a bulk bar. */
export default function ListTab() {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const { projects, params, setQuery, openTask, version, go } = useTasks();
  const filters = useMemo(() => filtersFrom(params), [params]);
  const sort = sortFrom(params);
  const paging = useQueryPaging();
  const [bulk, setBulk] = useState(false);

  const filterKey = JSON.stringify(filters);
  const list = useAsync(
    () => listTasks(api, { ...filters, sort: sort.text === DEFAULT_SORT ? undefined : sort.text, page: paging.page + 1, size: paging.pageSize }),
    [api, filterKey, sort.text, paging.page, paging.pageSize, version],
  );
  useClampPage(paging, list.data?.total);
  useLiveReload('task:*', list.refresh, { delay: 1200, paused: bulk });
  // A new page or another filter starts from no selection: the selection belongs to the view it was made in
  const view = `${filterKey}|${sort.text}|${paging.page}|${paging.pageSize}`;
  const [selection, setSelection] = useState<{ view: string; refs: Set<string> }>({ view, refs: new Set() });
  const selected = selection.view === view ? selection.refs : new Set<string>();
  const setSelected = (next: Set<string> | ((prev: Set<string>) => Set<string>)) => setSelection({ view, refs: typeof next === 'function' ? next(selected) : next });

  const projectKey = filters.project;
  const detailAnswer = useAsync(() => (projectKey ? getProject(api, projectKey).catch(() => null) : Promise.resolve(null)), [api, projectKey]);
  const detail = detailAnswer.data;

  const set = (patch: Partial<Record<FilterKey | 'sort', string | undefined>>) => setQuery({ ...patch, page: undefined, task: undefined });
  const clear = () => setQuery({ project: undefined, status: undefined, category: undefined, assignee: undefined, reporter: undefined, label: undefined, priority: undefined, due: undefined, q: undefined, page: undefined });
  const people = usePeopleOptions(projectKey ?? '', []);

  const rows = list.data?.items ?? [];
  const everyRow = rows.length > 0 && rows.every(r => selected.has(r.ref));
  const toggle = (ref: string) => setSelected(prev => { const next = new Set(prev); if (next.has(ref)) next.delete(ref); else next.add(ref); return next; });
  const chosen = rows.filter(r => selected.has(r.ref));

  const sortable = (field: TaskSort, label: string) => {
    const on = sort.field === field;
    return (
      <button type="button" onClick={() => set({ sort: nextSort(sort, field) === DEFAULT_SORT ? undefined : nextSort(sort, field) })} title={t('tasks.list.sortBy', { column: label })} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-text ${on ? 'text-text' : ''}`}>
        {label}
        <span aria-hidden className={`text-[9px] ${on ? '' : 'opacity-30'}`}>{on && sort.desc ? '▼' : '▲'}</span>
      </button>
    );
  };
  const aria = (field: TaskSort) => (sort.field === field ? (sort.desc ? ('descending' as const) : ('ascending' as const)) : undefined);
  const head = 'px-3 py-3 text-left text-xs font-medium text-subtle';

  const statusOptions = (detail?.statuses ?? []).map(s => ({ value: s.name, label: s.name }));
  const labelOptions = (detail?.labels ?? []).map(l => ({ value: l.name, label: l.name }));
  const personOptions = [{ value: 'me', label: t('tasks.filter.me') }, ...people.options.map(o => ({ value: o.label, label: o.label }))];

  const filterSelect = (key: FilterKey, label: string, options: { value: string; label: string }[], disabled = false) => (
    <Select<string>
      label={label}
      placeholder={label}
      value={filters[key] ?? null}
      onChange={v => set({ [key]: v })}
      onClear={() => set({ [key]: undefined })}
      options={options}
      disabled={disabled}
    />
  );

  return (
    <div className="space-y-3">
      <Toolbar>
        <SearchBox value={filters.q ?? ''} onApply={v => set({ q: v || undefined })} label={t('tasks.filter.search')} />
        {filterSelect('project', t('tasks.filter.project'), (projects ?? []).map(p => ({ value: p.key, label: `${p.key} · ${p.name}` })))}
        {projectKey ? filterSelect('status', t('tasks.filter.status'), statusOptions) : filterSelect('category', t('tasks.filter.category'), (['todo', 'active', 'done'] as const).map(c => ({ value: c, label: t(`tasks.category.${c}` as const) })))}
        {filterSelect('assignee', t('tasks.filter.assignee'), personOptions)}
        {filterSelect('priority', t('tasks.filter.priority'), PRIORITIES.map(p => ({ value: p, label: t(`tasks.priority.${p}` as const) })))}
        {filterSelect('due', t('tasks.filter.due'), DUE_FILTERS.map(d => ({ value: d, label: t(`tasks.due.${d}` as const) })))}
        {projectKey && filterSelect('label', t('tasks.filter.label'), labelOptions)}
        {hasFilters(filters) && <button type="button" className={BUTTON} onClick={clear}>{t('tasks.filter.clear')}</button>}
      </Toolbar>

      {selected.size > 0 && (
        <div role="region" aria-label={t('tasks.bulk.bar')} className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-popover px-3 py-2 shadow-md">
          <span className="text-sm font-medium text-heading">{t('tasks.bulk.selected', { count: selected.size })}</span>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setBulk(true)}>{t('tasks.bulk.change')}</button>
          <button type="button" className={BUTTON} onClick={() => setSelected(new Set())}>{t('tasks.bulk.clear')}</button>
        </div>
      )}

      {list.loading && !list.data ? (
        <SkeletonTable rows={6} columns={6} label={t('tasks.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('tasks.list.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className={`${head} w-10`}>
                    <input
                      type="checkbox"
                      aria-label={t('tasks.list.selectAll')}
                      checked={everyRow}
                      onChange={() => setSelected(everyRow ? new Set() : new Set(rows.map(r => r.ref)))}
                      disabled={rows.length === 0}
                      className="h-4 w-4 accent-[var(--qcli-primary)]"
                    />
                  </th>
                  <th className={head} aria-sort={aria('number')}>{sortable('number', t('tasks.list.col.ref'))}</th>
                  <th className={head} aria-sort={aria('title')}>{sortable('title', t('tasks.list.col.title'))}</th>
                  <th className={head}>{t('tasks.list.col.status')}</th>
                  <th className={head} aria-sort={aria('priority')}>{sortable('priority', t('tasks.list.col.priority'))}</th>
                  <th className={`${head} hidden md:table-cell`}>{t('tasks.list.col.assignees')}</th>
                  <th className={head} aria-sort={aria('due')}>{sortable('due', t('tasks.list.col.due'))}</th>
                  <th className={`${head} hidden lg:table-cell`} aria-sort={aria('updated')}>{sortable('updated', t('tasks.list.col.updated'))}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(task => <Row key={task.id} task={task} checked={selected.has(task.ref)} onToggle={() => toggle(task.ref)} onOpen={() => openTask(task.ref)} formatRelative={formatRelative} formatDate={formatDate} />)}
              </tbody>
            </table>
            {rows.length === 0 && (
              hasFilters(filters)
                ? <EmptyState message={t('tasks.list.noMatch')} detail={t('tasks.list.noMatchHint')} action={<button type="button" className={BUTTON} onClick={clear}>{t('tasks.filter.clear')}</button>} />
                : <EmptyState message={t('tasks.list.empty')} detail={t('tasks.list.emptyHint')} action={<button type="button" className={BUTTON} onClick={() => go('/board')}>{t('tasks.tab.board')}</button>} />
            )}
          </div>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {bulk && <BulkDialog tasks={chosen} onClose={() => setBulk(false)} onDone={() => { setSelected(new Set()); void list.refresh(); }} />}
    </div>
  );
}

function Row({ task, checked, onToggle, onOpen, formatDate }: { task: Task; checked: boolean; onToggle: () => void; onOpen: () => void; formatRelative: (v: string) => string; formatDate: (v: string, o?: Intl.DateTimeFormatOptions) => string }) {
  const { t } = useI18n();
  const cell = 'px-3 py-2.5 align-middle';
  return (
    <tr className="cursor-pointer border-b border-border last:border-b-0 hover:bg-control/60" onClick={onOpen}>
      <td className={cell} onClick={e => e.stopPropagation()}>
        <input type="checkbox" aria-label={t('tasks.list.select', { ref: task.ref })} checked={checked} onChange={onToggle} className="h-4 w-4 accent-[var(--qcli-primary)]" />
      </td>
      <td className={`${cell} whitespace-nowrap font-mono text-xs text-muted`}>{task.ref}</td>
      <td className={`${cell} max-w-[22rem]`}>
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onOpen(); }}
          className="block max-w-full truncate text-left font-medium text-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          title={task.title}
        >
          {task.title}
        </button>
        {task.labels.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{task.labels.slice(0, 3).map(l => <LabelChip key={l.id} label={l} />)}</div>}
      </td>
      <td className={`${cell} whitespace-nowrap text-xs`}><StatusText status={task.status} /></td>
      <td className={cell}><PriorityBadge priority={task.priority} showNone /></td>
      <td className={`${cell} hidden md:table-cell`}><AvatarStack people={task.assignees} /></td>
      <td className={`${cell} whitespace-nowrap`}>{task.dueAt ? <DueText task={task} /> : <span className="text-xs text-subtle">—</span>}</td>
      <td className={`${cell} hidden whitespace-nowrap text-xs text-muted lg:table-cell`}>{formatDate(task.updatedAt, { dateStyle: 'medium' })}</td>
    </tr>
  );
}
