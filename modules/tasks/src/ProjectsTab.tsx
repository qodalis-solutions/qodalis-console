import { useEffect, useMemo, useState } from 'react';
import {
  EmptyState, ErrorState, FormDialog, FormField, Pagination, SkeletonTable, maxLength, pattern, required, useApi, useAsync, useClampPage, useConsole, useForm, useLiveReload, useQueryPaging, Badge,
} from '@qodalis/console-kit';
import { createProject, listProjects } from './api';
import { useTasks } from './context';
import { KEY_PATTERN, suggestKey } from './taskView';
import { useI18n } from './i18n';
import { BUTTON, INPUT, PRIMARY_BUTTON, Toolbar } from './ui';

/** Projects: the list with its counts and the account's role, a new project, and a project's settings on click. */
export default function ProjectsTab() {
  const { t } = useI18n();
  const api = useApi();
  const { can, go, reloadProjects, params, setQuery, version } = useTasks();
  const paging = useQueryPaging();
  const archived = params.get('archived') === '1';
  const [creating, setCreating] = useState(false);
  const list = useAsync(
    () => listProjects(api, { archived: archived ? 'all' : 'false', page: paging.page + 1, size: paging.pageSize }),
    [api, archived, paging.page, paging.pageSize, version],
  );
  useClampPage(paging, list.data?.total);
  useLiveReload('task:project-changed', list.refresh, { delay: 1000 });

  return (
    <div className="space-y-3">
      <Toolbar>
        {can.use && <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('tasks.project.new')}</button>}
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={archived} onChange={e => setQuery({ archived: e.target.checked ? '1' : undefined, page: undefined })} className="h-4 w-4 accent-[var(--qcli-primary)]" />
          {t('tasks.project.showArchived')}
        </label>
      </Toolbar>
      {list.loading && !list.data ? (
        <SkeletonTable rows={4} columns={5} label={t('tasks.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('tasks.projects.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          message={t('tasks.projects.empty')}
          detail={t('tasks.projects.emptyHint')}
          action={can.use ? <button type="button" className={PRIMARY_BUTTON} onClick={() => setCreating(true)}>{t('tasks.project.new')}</button> : undefined}
        />
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.data.items.map(p => (
              <li key={p.id} className="flex flex-col rounded-xl border border-border bg-surface p-4">
                <div className="flex items-start gap-2">
                  <span className="rounded-md bg-control px-1.5 py-0.5 font-mono text-xs font-semibold text-heading">{p.key}</span>
                  <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-heading" title={p.name}>{p.name}</h3>
                  {p.archived && <Badge variant="neutral">{t('tasks.project.archived')}</Badge>}
                  {p.private && <Badge variant="info">{t('tasks.project.private')}</Badge>}
                </div>
                <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-xs text-muted">{p.description || t('tasks.project.noDescription')}</p>
                <p className="mt-2 text-xs text-subtle">{t('tasks.project.counts', { open: p.openCount ?? 0, total: p.taskCount ?? 0 })} · {t(`tasks.role.${p.role}` as const)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={BUTTON} onClick={() => go(`/board?project=${encodeURIComponent(p.key)}`)}>{t('tasks.tab.board')}</button>
                  <button type="button" className={BUTTON} onClick={() => go(`/list?project=${encodeURIComponent(p.key)}`)}>{t('tasks.tab.list')}</button>
                  <button type="button" className={BUTTON} onClick={() => go(`/projects/${encodeURIComponent(p.key)}`)}>{p.role === 'admin' ? t('tasks.project.settings') : t('tasks.project.details')}</button>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} onCreated={key => { reloadProjects(); setCreating(false); go(`/projects/${encodeURIComponent(key)}`); }} />}
    </div>
  );
}

function NewProject({ onClose, onCreated }: { onClose: () => void; onCreated: (key: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [keyEdited, setKeyEdited] = useState(false);
  const form = useForm({
    initial: { name: '', key: '', description: '', private: false },
    rules: {
      name: [required(), maxLength(100)],
      key: [required(), pattern(KEY_PATTERN, t('tasks.project.keyHint'))],
      description: maxLength(5000),
    },
  });
  const suggested = useMemo(() => suggestKey(form.values.name), [form.values.name]);
  useEffect(() => {
    if (!keyEdited) form.setValue('key', suggested);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested, keyEdited]);
  return (
    <FormDialog
      title={t('tasks.project.new')}
      form={form}
      onClose={onClose}
      submitLabel={t('tasks.project.create')}
      labels={{ name: t('tasks.project.name'), key: t('tasks.project.key') }}
      onSubmit={async v => {
        const created = await createProject(api, { key: v.key, name: v.name.trim(), description: v.description, private: v.private });
        notify(t('tasks.project.created', { key: created.key }), 'success');
        onCreated(created.key);
      }}
    >
      <FormField form={form} name="name" label={t('tasks.project.name')} required>{p => <input {...p} autoFocus className={INPUT} />}</FormField>
      <FormField form={form} name="key" label={t('tasks.project.key')} hint={t('tasks.project.keyHint')} required>
        {p => <input {...p} onChange={e => { setKeyEdited(true); p.onChange((e.target as HTMLInputElement).value.toUpperCase()); }} className={`${INPUT} font-mono`} maxLength={10} />}
      </FormField>
      <FormField form={form} name="description" label={t('tasks.project.description')}>{p => <textarea {...p} rows={3} className={INPUT} />}</FormField>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" checked={form.values.private} onChange={e => form.setValue('private', e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--qcli-primary)]" />
        <span><span className="text-text">{t('tasks.project.private')}</span><br />{t('tasks.project.privateHint')}</span>
      </label>
    </FormDialog>
  );
}
