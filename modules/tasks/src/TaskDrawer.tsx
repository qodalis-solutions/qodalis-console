import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ErrorState, FormField, Select, Skeleton, SubmitButton, maxLength, required, useApi, useConfirm, useConsole, useForm, usePageContext, useServerEvents,
} from '@qodalis/console-kit';
import {
  conflictTask, createTask, deleteTask, errorCode, errorMessage, errorStatus, getProject, getTask, listTasks, markMentionsRead, setWatching, updateTask, type UpdateTaskBody,
} from './api';
import Comments from './Comments';
import { useTasks } from './context';
import Drawer from './Drawer';
import History from './History';
import { useI18n } from './i18n';
import { MarkdownEditor, MarkdownView } from './markdown';
import { LabelSelect, PeopleSelect } from './pickers';
import { DueText, PersonName, PriorityBadge, StatusDot, StatusText } from './parts';
import { consoleHref, dateInputValue, DUE_FORMAT, dueFromInput, projectAbilities } from './taskView';
import { BUTTON, DANGER_BUTTON, INPUT, PRIMARY_BUTTON, Tabs } from './ui';
import { PRIORITIES, type Label, type Priority, type Project, type Status, type Task } from './types';

type Patch = Omit<UpdateTaskBody, 'expectedVersion'>;

/** The task drawer (`?task=DEMO-3`): the task, its fields, its subtasks, comments and history, over whichever tab is open. */
export default function TaskDrawer({ taskRef }: { taskRef: string }) {
  const { t } = useI18n();
  const { closeTask } = useTasks();
  return (
    <Drawer title={taskRef} label={t('tasks.drawer.label', { ref: taskRef })} onClose={closeTask}>
      <DrawerBody key={taskRef} taskRef={taskRef} />
    </Drawer>
  );
}

function DrawerBody({ taskRef }: { taskRef: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { projects, openTask, closeTask, changed, refreshAttention, version } = useTasks();
  const { confirm, dialog } = useConfirm();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [detail, setDetail] = useState<Project | null>(null);
  const [conflict, setConflict] = useState<{ current?: Task; pending?: Patch } | null>(null);
  // Bumped to throw away the drafts of the title and the description (Reload after a conflict)
  const [resetKey, setResetKey] = useState(0);
  const [tab, setTab] = useState<'comments' | 'history'>('comments');
  const [activityVersion, setActivityVersion] = useState(0);
  const alive = useRef(true);

  const load = useCallback((quiet = false): Promise<void> =>
    getTask(api, taskRef).then(
      next => {
        if (!alive.current) return;
        setTask(prev => (quiet && prev && prev.version > next.version ? prev : next));
        setError(null);
      },
      e => {
        if (alive.current && !quiet) setError(e);
      },
    ), [api, taskRef]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; };
  }, [load]);

  // Reading a task writes nothing on the server: the mentions of the task the drawer opens are marked read here, once per open
  const markedRead = useRef(false);
  const loaded = task !== null;
  usePageContext(task ? {
    plugin: 'tasks',
    kind: 'task',
    id: task.ref,
    title: `${task.ref} ${task.title}`,
    data: { project: task.projectKey, priority: task.priority, status: task.status.name },
  } : undefined);
  useEffect(() => {
    if (!loaded || markedRead.current) return;
    markedRead.current = true;
    markMentionsRead(api, [taskRef]).then(() => alive.current && refreshAttention(), () => undefined);
  }, [loaded, api, taskRef, refreshAttention]);

  const projectKey = task?.projectKey;
  const loadDetail = useCallback(() => {
    if (!projectKey) return;
    getProject(api, projectKey).then(p => alive.current && setDetail(p), () => undefined);
  }, [api, projectKey]);
  useEffect(loadDetail, [loadDetail]);

  // Someone else changed this task, or the project's statuses and labels
  useServerEvents('task:*', () => {
    void load(true);
    setActivityVersion(v => v + 1);
  }, 600);
  useServerEvents('task:project-changed', loadDetail, 600);
  // The tab behind asked for a refresh
  useEffect(() => { if (version > 0) void load(true); }, [version, load]);

  const project = useMemo(() => projects?.find(p => p.key === projectKey) ?? detail ?? undefined, [projects, projectKey, detail]);
  const can = projectAbilities(project);

  /** Saves a change of fields at the version read; a 409 shows the conflict and keeps what was asked for. */
  const save = useCallback(async (patch: Patch): Promise<boolean> => {
    if (!task) return false;
    try {
      const next = await updateTask(api, task.ref, { ...patch, expectedVersion: task.version });
      setTask(prev => ({ ...next, watching: prev?.watching }));
      setConflict(null);
      setActivityVersion(v => v + 1);
      changed(next.ref);
      return true;
    } catch (e) {
      if (errorCode(e) === 'conflict' && errorStatus(e) === 409) {
        const current = conflictTask(e);
        if (current && !('statusId' in patch && !patch.statusId)) setConflict({ current, pending: patch });
        else notify(errorMessage(e), 'error');
      } else {
        notify(errorMessage(e), 'error');
      }
      return false;
    }
  }, [api, task, changed, notify]);

  const reload = async () => {
    const current = conflict?.current;
    setConflict(null);
    setResetKey(k => k + 1);
    if (current) setTask(prev => ({ ...current, watching: prev?.watching }));
    else await load();
  };

  const overwrite = async () => {
    const current = conflict?.current;
    const pending = conflict?.pending;
    if (!current || !pending) return reload();
    try {
      const next = await updateTask(api, current.ref, { ...pending, expectedVersion: current.version });
      setTask(prev => ({ ...next, watching: prev?.watching }));
      setConflict(null);
      setActivityVersion(v => v + 1);
      changed(next.ref);
    } catch (e) {
      const again = conflictTask(e);
      if (again) setConflict({ current: again, pending });
      else notify(errorMessage(e), 'error');
    }
  };

  const toggleWatch = async () => {
    if (!task) return;
    const next = !task.watching;
    setTask({ ...task, watching: next });
    try {
      await setWatching(api, task.ref, next);
      notify(t(next ? 'tasks.watch.on' : 'tasks.watch.off'), 'success');
    } catch (e) {
      setTask(prev => (prev ? { ...prev, watching: !next } : prev));
      notify(errorMessage(e), 'error');
    }
  };

  const remove = async () => {
    if (!task) return;
    await confirm({
      title: t('tasks.delete.title', { ref: task.ref }),
      message: t('tasks.delete.message', { title: task.title }),
      confirmLabel: t('tasks.delete.confirm'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteTask(api, task.ref, task.version);
          notify(t('tasks.delete.done', { ref: task.ref }), 'success');
          changed(task.ref);
          closeTask();
        } catch (e) {
          if (errorCode(e) === 'conflict') {
            const current = conflictTask(e);
            if (current) setConflict({ current });
          } else {
            notify(errorMessage(e), 'error');
          }
        }
      },
    });
  };

  if (error && !task) {
    const missing = errorStatus(error) === 404;
    return (
      <div className="p-4 sm:p-6">
        {missing ? <ErrorState title={t('tasks.drawer.notFound')} error={error} onRetry={() => void load()} /> : <ErrorState title={t('tasks.drawer.loadFailed')} error={error} onRetry={() => void load()} />}
        <button type="button" className={`${BUTTON} mt-3`} onClick={closeTask}>{t('tasks.close')}</button>
      </div>
    );
  }
  if (!task) {
    return (
      <div className="space-y-3 p-4 sm:p-6" aria-busy="true" aria-label={t('tasks.loading')}>
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const statuses = detail?.statuses ?? [];
  const labels = detail?.labels ?? [];
  const flowLink = task.source === 'flows';
  // `<runId>:<nodeId>:<visit>`; a bare run id is accepted too
  const runId = task.sourceRef?.split(':')[0] ?? null;

  return (
    <div className="grid min-h-full gap-0 lg:grid-cols-[minmax(0,1fr)_17rem]">
      {dialog}
      <div className="min-w-0 space-y-5 p-4 sm:p-6">
        {conflict && (
          <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-text">
            <p className="font-medium text-heading">{t('tasks.conflict.title')}</p>
            <p className="mt-0.5 text-xs text-muted">{t('tasks.conflict.hint')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={PRIMARY_BUTTON} onClick={() => void reload()}>{t('tasks.conflict.reload')}</button>
              {conflict.pending && conflict.current && <button type="button" className={BUTTON} onClick={() => void overwrite()}>{t('tasks.conflict.overwrite')}</button>}
            </div>
          </div>
        )}
        {!can.write && project && (
          <p role="note" className="rounded-lg border border-border bg-control px-3 py-2 text-xs text-muted">
            {project.archived ? t('tasks.readonly.archived') : t('tasks.readonly.role', { role: t(`tasks.role.${project.role}` as const) })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="font-mono font-semibold text-heading">{task.ref}</span>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate">{project?.name ?? task.projectKey}</span>
          {task.parentRef && (
            <>
              <span aria-hidden>·</span>
              <button type="button" className="text-accent underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50" onClick={() => openTask(task.parentRef!)}>{t('tasks.subtaskOf', { ref: task.parentRef })}</button>
            </>
          )}
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={BUTTON} aria-pressed={!!task.watching} onClick={() => void toggleWatch()}>
              {t(task.watching ? 'tasks.watch.stop' : 'tasks.watch.start')}
            </button>
            {can.manage && <button type="button" className={DANGER_BUTTON} onClick={() => void remove()}>{t('tasks.delete.button')}</button>}
          </span>
        </div>
        {flowLink && (
          <p className="text-xs text-muted">
            <span aria-hidden>🔀 </span>
            <a className="text-accent underline" href={consoleHref(runId ? `/x/flows/runs?run=${encodeURIComponent(runId)}` : '/x/flows')}>{t('tasks.source.flows')}</a>
            {task.sourceRef && <span className="ml-1 font-mono text-subtle">{task.sourceRef}</span>}
          </p>
        )}
        <TitleEditor key={`title-${resetKey}`} task={task} canWrite={can.write} onSave={title => save({ title })} />
        <DescriptionEditor key={`desc-${resetKey}`} task={task} canWrite={can.write} project={task.projectKey} onSave={description => save({ description })} />
        <div className="lg:hidden"><Fields task={task} statuses={statuses} labels={labels} canWrite={can.write} onSave={save} /></div>
        {!task.parentId && <Subtasks task={task} canWrite={can.write} statuses={statuses} />}
        <div>
          <Tabs
            label={t('tasks.drawer.sections')}
            active={tab}
            onChange={id => setTab(id as 'comments' | 'history')}
            tabs={[{ id: 'comments', label: t('tasks.tab.comments') }, { id: 'history', label: t('tasks.tab.history') }]}
          />
          <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="pt-4">
            {tab === 'comments'
              ? <Comments task={task} canWrite={can.write} canManage={can.manage} onActivity={() => setActivityVersion(v => v + 1)} />
              : <History taskRef={task.ref} version={activityVersion} />}
          </div>
        </div>
      </div>
      <aside aria-label={t('tasks.drawer.fields')} className="hidden border-l border-border bg-surface/50 p-4 lg:block">
        <Fields task={task} statuses={statuses} labels={labels} canWrite={can.write} onSave={save} />
      </aside>
    </div>
  );
}

// --- Title and description, edited in place ---

function TitleEditor({ task, canWrite, onSave }: { task: Task; canWrite: boolean; onSave: (title: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const form = useForm({ initial: { title: task.title }, rules: { title: [required(), maxLength(300)] } });
  const begin = () => { form.reset({ title: task.title }); setEditing(true); };
  if (!editing) {
    return canWrite ? (
      <h3 className="text-xl font-semibold leading-snug text-heading">
        <button type="button" onClick={begin} title={t('tasks.title.edit')} aria-label={`${task.title} — ${t('tasks.title.edit')}`} className="-mx-1 block w-full rounded px-1 text-left hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
          {task.title}
        </button>
      </h3>
    ) : <h3 className="text-xl font-semibold leading-snug text-heading">{task.title}</h3>;
  }
  return (
    <form id={form.formId} noValidate onSubmit={form.handleSubmit(async v => { if (await onSave(v.title.trim())) setEditing(false); })} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false); } }} className="space-y-2">
      <FormField form={form} name="title" label={t('tasks.field.title')} required>
        {p => <input {...p} autoFocus className={INPUT} />}
      </FormField>
      <div className="flex gap-2">
        <SubmitButton form={form} requireDirty labels={{ title: t('tasks.field.title') }}>{t('tasks.save')}</SubmitButton>
        <button type="button" className={BUTTON} onClick={() => setEditing(false)}>{t('tasks.cancel')}</button>
      </div>
    </form>
  );
}

function DescriptionEditor({ task, canWrite, project, onSave }: { task: Task; canWrite: boolean; project: string; onSave: (description: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const text = task.description ?? '';
  const form = useForm({ initial: { description: text }, rules: { description: maxLength(50_000) } });
  const begin = () => { form.reset({ description: text }); setEditing(true); };
  return (
    <section aria-labelledby="task-description-heading">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h4 id="task-description-heading" className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('tasks.field.description')}</h4>
        {canWrite && !editing && <button type="button" className={BUTTON} onClick={begin}>{t('tasks.edit')}</button>}
      </div>
      {editing ? (
        <form id={form.formId} noValidate onSubmit={form.handleSubmit(async v => { if (await onSave(v.description)) setEditing(false); })} className="space-y-2">
          <FormField form={form} name="description" label={t('tasks.field.description')}>
            {p => <MarkdownEditor id={p.id} value={String(p.value)} onChange={p.onChange} label={t('tasks.field.description')} project={project} rows={8} placeholder={t('tasks.description.placeholder')} invalid={p['aria-invalid']} describedBy={p['aria-describedby']} onSubmit={() => void form.handleSubmit(async v => { if (await onSave(v.description)) setEditing(false); })()} />}
          </FormField>
          <div className="flex gap-2">
            <SubmitButton form={form} requireDirty labels={{ description: t('tasks.field.description') }}>{t('tasks.save')}</SubmitButton>
            <button type="button" className={BUTTON} onClick={() => setEditing(false)}>{t('tasks.cancel')}</button>
          </div>
        </form>
      ) : (
        <MarkdownView text={text} empty={canWrite ? t('tasks.description.empty') : t('tasks.description.none')} />
      )}
    </section>
  );
}

// --- The fields on the right ---

function Fields({ task, statuses, labels, canWrite, onSave }: { task: Task; statuses: Status[]; labels: Label[]; canWrite: boolean; onSave: (patch: Patch) => Promise<boolean> }) {
  const { t, formatDate } = useI18n();
  const { openTask } = useTasks();
  const row = 'space-y-1';
  const caption = 'text-xs font-semibold uppercase tracking-wide text-subtle';
  return (
    <dl className="space-y-4">
      <div className={row}>
        <dt className={caption}><label htmlFor="task-status">{t('tasks.field.status')}</label></dt>
        <dd>
          {statuses.length > 0 && canWrite ? (
            <Select<string>
              id="task-status"
              size="md"
              width="full"
              label={t('tasks.field.status')}
              value={task.status.id}
              onChange={statusId => { if (statusId !== task.status.id) void onSave({ statusId }); }}
              options={statuses.map(s => ({ value: s.id, label: s.name, icon: <StatusDot color={s.color} /> }))}
            />
          ) : <StatusText status={task.status} />}
        </dd>
      </div>
      <div className={row}>
        <dt className={caption}><label htmlFor="task-priority">{t('tasks.field.priority')}</label></dt>
        <dd>
          {canWrite ? (
            <Select<Priority>
              id="task-priority"
              size="md"
              width="full"
              label={t('tasks.field.priority')}
              value={task.priority}
              onChange={priority => { if (priority !== task.priority) void onSave({ priority }); }}
              options={PRIORITIES.map(p => ({ value: p, label: t(`tasks.priority.${p}` as const) }))}
            />
          ) : <PriorityBadge priority={task.priority} showNone />}
        </dd>
      </div>
      <div className={row}>
        <dt className={caption}>{t('tasks.field.assignees')}</dt>
        <dd>
          {canWrite ? (
            <PeopleSelect project={task.projectKey} label={t('tasks.field.assignees')} value={task.assignees.map(p => p.id)} chosen={task.assignees} placeholder={t('tasks.unassigned')} onChange={ids => void onSave({ assignees: ids })} />
          ) : task.assignees.length ? <span className="text-sm text-text">{task.assignees.map(p => p.name).join(', ')}</span> : <span className="text-sm text-subtle">{t('tasks.unassigned')}</span>}
        </dd>
      </div>
      <div className={row}>
        <dt className={caption}>{t('tasks.field.labels')}</dt>
        <dd>
          {canWrite ? (
            <LabelSelect labels={labels} label={t('tasks.field.labels')} value={task.labels.map(l => l.id)} placeholder={t('tasks.noLabels')} onChange={ids => void onSave({ labels: ids })} />
          ) : task.labels.length ? <span className="text-sm text-text">{task.labels.map(l => l.name).join(', ')}</span> : <span className="text-sm text-subtle">{t('tasks.noLabels')}</span>}
        </dd>
      </div>
      <div className={row}>
        <dt className={caption}><label htmlFor="task-due">{t('tasks.field.due')}</label></dt>
        <dd className="space-y-1">
          {canWrite ? (
            <div className="flex items-center gap-2">
              <input
                id="task-due"
                type="date"
                value={dateInputValue(task.dueAt)}
                onChange={e => { const due = dueFromInput(e.target.value); if (due !== null || e.target.value === '') void onSave({ dueAt: due }); }}
                className={INPUT}
              />
              {task.dueAt && <button type="button" className={BUTTON} onClick={() => void onSave({ dueAt: null })}>{t('tasks.clear')}</button>}
            </div>
          ) : task.dueAt ? <span className="text-sm text-text">{formatDate(task.dueAt, DUE_FORMAT)}</span> : <span className="text-sm text-subtle">{t('tasks.noDue')}</span>}
          {task.dueAt && <DueText task={task} />}
        </dd>
      </div>
      <div className={row}>
        <dt className={caption}>{t('tasks.field.reporter')}</dt>
        <dd className="text-sm text-text">{task.reporter ? <PersonName person={task.reporter} /> : <span className="text-subtle">—</span>}</dd>
      </div>
      <div className={row}>
        <dt className={caption}>{t('tasks.field.created')}</dt>
        <dd className="text-xs text-muted">{formatDate(task.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
      </div>
      <div className={row}>
        <dt className={caption}>{t('tasks.field.updated')}</dt>
        <dd className="text-xs text-muted">{formatDate(task.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
      </div>
      {task.parentRef && (
        <div className={row}>
          <dt className={caption}>{t('tasks.field.parent')}</dt>
          <dd><button type="button" className="text-sm text-accent underline" onClick={() => openTask(task.parentRef!)}>{task.parentRef}</button></dd>
        </div>
      )}
    </dl>
  );
}

// --- Subtasks ---

function Subtasks({ task, canWrite, statuses }: { task: Task; canWrite: boolean; statuses: Status[] }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { openTask, changed } = useTasks();
  const [fetched, setFetched] = useState<Task[] | null>(null);
  const form = useForm({ initial: { title: '' }, rules: { title: [required(), maxLength(300)] } });
  const none = task.subtaskCount === 0;
  const load = useCallback(() => {
    listTasks(api, { parent: task.ref, size: 100, sort: 'number' }).then(page => setFetched(page.items), () => setFetched([]));
  }, [api, task.ref]);
  useEffect(() => { if (!none) load(); }, [load, none, task.subtaskCount]);
  useServerEvents('task:*', () => { if (!none) load(); }, 700);
  const items = none ? [] : fetched;
  const todo = statuses.find(s => s.category === 'todo');
  if (items === null) return null;
  if (items.length === 0 && !canWrite) return null;
  return (
    <section aria-labelledby="task-subtasks-heading">
      <h4 id="task-subtasks-heading" className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">
        {t('tasks.subtasks.title')} {items.length > 0 && <span className="ml-1 tabular-nums">{items.filter(i => i.completedAt).length}/{items.length}</span>}
      </h4>
      {items.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {items.map(s => (
            <li key={s.id}>
              <button type="button" onClick={() => openTask(s.ref)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50">
                <span className="font-mono text-xs text-muted">{s.ref}</span>
                <span className={`min-w-0 flex-1 truncate ${s.completedAt ? 'text-subtle line-through' : 'text-text'}`}>{s.title}</span>
                <StatusText status={s.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <form
          id={form.formId}
          noValidate
          className="mt-2 flex flex-wrap items-start gap-2"
          onSubmit={form.handleSubmit(async v => {
            try {
              await createTask(api, { project: task.projectKey, title: v.title.trim(), parentId: task.id, ...(todo ? { statusId: todo.id } : {}) });
              form.reset();
              changed(task.ref);
              load();
            } catch (e) {
              notify(errorMessage(e), 'error');
            }
          })}
        >
          <div className="min-w-[10rem] flex-1">
            <input {...form.field('title')} aria-label={t('tasks.subtasks.add')} placeholder={t('tasks.subtasks.add')} className={INPUT} />
          </div>
          <SubmitButton form={form} requireDirty labels={{ title: t('tasks.field.title') }}>{t('tasks.add')}</SubmitButton>
        </form>
      )}
    </section>
  );
}
