import { FormDialog, FormField, Select, maxLength, required, useApi, useConsole, useForm } from '@qodalis/console-kit';
import { createTask } from './api';
import { useTasks } from './context';
import { useI18n } from './i18n';
import { MarkdownEditor } from './markdown';
import { PeopleSelect } from './pickers';
import { dueFromInput, projectAbilities } from './taskView';
import { INPUT } from './ui';
import { PRIORITIES, type Priority } from './types';

/** A new task from anywhere on the page: project, title, description, priority, assignees, due date. It opens in the drawer once made. */
export default function NewTaskDialog({ project, onClose }: { project: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { projects, openTask, changed } = useTasks();
  const writable = (projects ?? []).filter(p => projectAbilities(p).write);
  const form = useForm({
    initial: { project: writable.find(p => p.key === project)?.key ?? writable[0]?.key ?? '', title: '', description: '', priority: 'none' as Priority, assignees: [] as string[], dueAt: '' },
    rules: { project: required(), title: [required(), maxLength(300)], description: maxLength(50_000) },
  });
  return (
    <FormDialog
      title={t('tasks.new.title')}
      size="lg"
      form={form}
      onClose={onClose}
      submitLabel={t('tasks.new.create')}
      labels={{ project: t('tasks.field.project'), title: t('tasks.field.title') }}
      onSubmit={async v => {
        const created = await createTask(api, {
          project: v.project,
          title: v.title.trim(),
          ...(v.description.trim() ? { description: v.description } : {}),
          ...(v.priority !== 'none' ? { priority: v.priority } : {}),
          ...(v.assignees.length ? { assignees: v.assignees } : {}),
          ...(dueFromInput(v.dueAt) ? { dueAt: v.dueAt } : {}),
        });
        notify(t('tasks.board.created', { ref: created.ref }), 'success');
        changed(created.ref);
        onClose();
        openTask(created.ref);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="project" label={t('tasks.field.project')} required>
          {p => <Select<string> id={p.id} size="md" width="full" label={t('tasks.field.project')} value={p.value || null} onChange={v => { form.setValues({ project: v, assignees: [] }); }} options={writable.map(x => ({ value: x.key, label: `${x.key} · ${x.name}` }))} />}
        </FormField>
        <FormField form={form} name="priority" label={t('tasks.field.priority')}>
          {p => <Select<Priority> id={p.id} size="md" width="full" label={t('tasks.field.priority')} value={p.value} onChange={v => form.setValue('priority', v)} options={PRIORITIES.map(x => ({ value: x, label: t(`tasks.priority.${x}` as const) }))} />}
        </FormField>
      </div>
      <FormField form={form} name="title" label={t('tasks.field.title')} required>{p => <input {...p} autoFocus className={INPUT} />}</FormField>
      <FormField form={form} name="description" label={t('tasks.field.description')}>
        {p => <MarkdownEditor id={p.id} value={String(p.value)} onChange={p.onChange} label={t('tasks.field.description')} project={form.values.project || undefined} rows={5} placeholder={t('tasks.description.placeholder')} invalid={p['aria-invalid']} describedBy={p['aria-describedby']} />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="assignees" label={t('tasks.field.assignees')}>
          {() => (form.values.project
            ? <PeopleSelect key={form.values.project} project={form.values.project} label={t('tasks.field.assignees')} value={form.values.assignees} onChange={ids => form.setValue('assignees', ids)} placeholder={t('tasks.unassigned')} />
            : <span className="text-xs text-subtle">—</span>)}
        </FormField>
        <FormField form={form} name="dueAt" label={t('tasks.field.due')}>{p => <input id={p.id} type="date" value={String(p.value)} onChange={e => form.setValue('dueAt', e.target.value)} className={INPUT} />}</FormField>
      </div>
    </FormDialog>
  );
}
