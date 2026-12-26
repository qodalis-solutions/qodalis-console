import { useEffect, useState } from 'react';
import { FormField, Modal, Select, SubmitButton, useApi, useForm } from '@qodalis/console-kit';
import { bulkTasks, errorMessage, getProject } from './api';
import { useI18n } from './i18n';
import { LabelSelect, PeopleSelect } from './pickers';
import { BUTTON, INPUT } from './ui';
import { EMPTY_BULK as EMPTY, bulkSetOf, type BulkValues as Values } from './listModel';
import { PRIORITIES, type BulkAnswer, type Project, type Task } from './types';

/** The change of several tasks at once: pick what to set, apply, and see the answer for each task. */
export default function BulkDialog({ tasks, onClose, onDone }: { tasks: Task[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [answer, setAnswer] = useState<BulkAnswer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [refs] = useState(() => tasks.map(x => x.ref));
  const projectKeys = [...new Set(tasks.map(x => x.projectKey))];
  const single = projectKeys.length === 1 ? projectKeys[0] : null;
  const [project, setProject] = useState<Project | null>(null);
  useEffect(() => {
    if (single) getProject(api, single).then(setProject, () => undefined);
  }, [api, single]);

  const form = useForm<Values>({
    initial: EMPTY,
    validate: v => (Object.keys(bulkSetOf(v)).length === 0 ? { statusId: t('tasks.bulk.noChange') } : {}),
  });
  const run = form.handleSubmit(async v => {
    setFailed(null);
    try {
      const result = await bulkTasks(api, refs, bulkSetOf(v));
      setAnswer(result);
      onDone();
    } catch (e) {
      setFailed(errorMessage(e));
    }
  });
  const labels = { statusId: t('tasks.bulk.changeLabel') };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={answer ? t('tasks.bulk.resultTitle') : t('tasks.bulk.title', { count: refs.length })}
      actions={answer ? <button type="button" className={BUTTON} onClick={onClose}>{t('tasks.close')}</button> : (
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('tasks.cancel')}</button>
          <SubmitButton form={form} labels={labels} savingLabel={t('tasks.bulk.applying')}>{t('tasks.bulk.apply')}</SubmitButton>
        </>
      )}
    >
      {answer ? (
        <div className="space-y-3">
          <p role="status" className="text-sm text-text">{t('tasks.bulk.summary', { ok: answer.succeeded, failed: answer.failed })}</p>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {answer.results.map(r => (
              <li key={r.ref} className="flex items-start gap-3 px-3 py-2">
                <span aria-hidden className={r.ok ? 'text-success' : 'text-error'}>{r.ok ? '✓' : '✕'}</span>
                <span className="font-mono text-xs text-muted">{r.ref}</span>
                <span className="min-w-0 flex-1 break-words text-text">{r.ok ? t('tasks.bulk.changed') : (r.message ?? r.error)}</span>
                <span className="sr-only">{r.ok ? t('tasks.bulk.ok') : t('tasks.bulk.failed')}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <form id={form.formId} noValidate onSubmit={run} className="space-y-3">
          {failed && <p role="alert" className="text-sm text-error">{failed}</p>}
          <p className="text-xs text-muted">{single ? t('tasks.bulk.hintOne', { project: single }) : t('tasks.bulk.hintMany')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {single && (
              <FormField form={form} name="statusId" label={t('tasks.field.status')}>
                {p => (
                  <Select<string> id={p.id} size="md" width="full" label={t('tasks.field.status')} placeholder={t('tasks.bulk.keep')} value={p.value || null} onChange={v => form.setValue('statusId', v)} onClear={() => form.setValue('statusId', '')}
                    options={(project?.statuses ?? []).map(s => ({ value: s.id, label: s.name }))} />
                )}
              </FormField>
            )}
            <FormField form={form} name="priority" label={t('tasks.field.priority')}>
              {p => (
                <Select<string> id={p.id} size="md" width="full" label={t('tasks.field.priority')} placeholder={t('tasks.bulk.keep')} value={p.value || null} onChange={v => form.setValue('priority', v)} onClear={() => form.setValue('priority', '')}
                  options={PRIORITIES.map(x => ({ value: x, label: t(`tasks.priority.${x}` as const) }))} />
              )}
            </FormField>
            {single && (
              <>
                <FormField form={form} name="addAssignees" label={t('tasks.bulk.addAssignees')}>
                  {() => <PeopleSelect project={single} label={t('tasks.bulk.addAssignees')} value={form.values.addAssignees} onChange={ids => form.setValue('addAssignees', ids)} placeholder={t('tasks.bulk.keep')} />}
                </FormField>
                <FormField form={form} name="removeAssignees" label={t('tasks.bulk.removeAssignees')}>
                  {() => <PeopleSelect project={single} label={t('tasks.bulk.removeAssignees')} value={form.values.removeAssignees} onChange={ids => form.setValue('removeAssignees', ids)} placeholder={t('tasks.bulk.keep')} />}
                </FormField>
                <FormField form={form} name="addLabels" label={t('tasks.bulk.addLabels')}>
                  {() => <LabelSelect labels={project?.labels ?? []} label={t('tasks.bulk.addLabels')} value={form.values.addLabels} onChange={ids => form.setValue('addLabels', ids)} placeholder={t('tasks.bulk.keep')} />}
                </FormField>
                <FormField form={form} name="removeLabels" label={t('tasks.bulk.removeLabels')}>
                  {() => <LabelSelect labels={project?.labels ?? []} label={t('tasks.bulk.removeLabels')} value={form.values.removeLabels} onChange={ids => form.setValue('removeLabels', ids)} placeholder={t('tasks.bulk.keep')} />}
                </FormField>
              </>
            )}
            <FormField form={form} name="dueAt" label={t('tasks.field.due')}>
              {p => <input id={p.id} type="date" value={String(p.value)} disabled={form.values.clearDue} onChange={e => form.setValue('dueAt', e.target.value)} className={INPUT} />}
            </FormField>
            <label className="flex items-center gap-2 self-end pb-2 text-xs text-muted">
              <input type="checkbox" checked={form.values.clearDue} onChange={e => form.setValue('clearDue', e.target.checked)} className="h-4 w-4 accent-[var(--qcli-primary)]" />
              {t('tasks.bulk.clearDue')}
            </label>
          </div>
        </form>
      )}
    </Modal>
  );
}
