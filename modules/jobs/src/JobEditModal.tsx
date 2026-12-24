import { useState } from 'react';
import { formatSpan, getJobFacets, updateJob, type JobUpdate } from './api';
import type { JobDto } from './types';
import { useI18n } from './i18n';
import { JOB_OVERLAP_POLICIES } from './messages';
import { jobFormErrors, jobUpdateFrom, parseTags, type JobForm } from './jobForm';
import { CreatableMultiSelect, CreatableSelect, FormDialog, FormField, Select, useAsync, useForm } from '@qodalis/console-kit';

const INPUT = 'w-full px-2.5 py-1.5 text-xs bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';

/** Edits a job's schedule and options (`PUT /jobs/{id}`); only changed fields are sent. */
export default function JobEditModal({ job, onClose, onSaved }: { job: JobDto; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const initial: JobForm = {
    description: job.description ?? '',
    group: job.group ?? '',
    tags: (job.tags ?? []).join(', '),
    timing: job.schedule ? 'schedule' : 'interval',
    schedule: job.schedule ?? '',
    interval: formatSpan(job.interval) ?? '',
    maxRetries: String(job.maxRetries ?? 0),
    timeout: formatSpan(job.timeout) ?? '',
    overlapPolicy: job.overlapPolicy ?? '',
    maxConcurrentRuns: String(job.maxConcurrentRuns ?? 1),
  };
  const [start] = useState(initial);
  const facets = useAsync(() => getJobFacets({}).catch(() => null), []).data;
  const form = useForm<JobForm>({
    initial: start,
    // The checks of `jobUpdateFrom`, per field; a field that did not change is never refused
    validate: values => {
      const errors = jobFormErrors(start, values);
      return Object.fromEntries(Object.entries(errors).map(([name, key]) => [name, t(key)]));
    },
  });

  async function save(values: JobForm) {
    const result = jobUpdateFrom(start, values);
    if ('error' in result) throw new Error(t(result.error));
    if (Object.keys(result.update).length === 0) {
      onClose();
      return;
    }
    await updateJob(job.id, result.update satisfies JobUpdate);
    onSaved();
    onClose();
  }

  const timing = form.values.timing;

  return (
    <FormDialog
      onClose={onClose}
      title={t('jobs.editTitle', { name: job.name })}
      form={form}
      onSubmit={save}
      labels={{
        tags: t('jobs.tags'),
        interval: t('jobs.interval'),
        schedule: t('jobs.schedule'),
        maxRetries: t('jobs.maxRetries'),
        timeout: t('jobs.timeout'),
        maxConcurrentRuns: t('jobs.maxConcurrentRuns'),
      }}
      submitLabel={t('common.save')}
      cancelLabel={t('common.cancel')}
    >
      <FormField form={form} name="description" label={t('jobs.description')}>
        {p => <input {...p} className={INPUT} />}
      </FormField>
      <FormField form={form} name="group" label={t('jobs.group')}>
        {p => <CreatableSelect id={p.id} name={p.name} size="md" width="full" existing={(facets?.groups ?? []).map(g => g.group)} value={typeof p.value === 'string' ? p.value : ''} onChange={p.onChange} onBlur={p.onBlur} aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
      </FormField>
      {/* Servers without job tags send none: no field to edit */}
      {job.tags !== undefined && job.tags !== null && (
        <FormField form={form} name="tags" label={t('jobs.tags')}>
          {p => <CreatableMultiSelect id={p.id} name={p.name} size="md" width="full" maxChips={6} existing={(facets?.tags ?? []).map(g => g.tag)} value={parseTags(typeof p.value === 'string' ? p.value : '')} onChange={tags => p.onChange(tags.join(', '))} onBlur={p.onBlur} invalid={!!p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
        </FormField>
      )}
      <fieldset className="text-xs text-muted">
        <legend>{t('jobs.timing')}</legend>
        <div className="mt-1 flex gap-4">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="timing" value="interval" checked={timing === 'interval'} onChange={() => form.setValue('timing', 'interval')} />
            {t('jobs.interval')}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="timing" value="schedule" checked={timing === 'schedule'} onChange={() => form.setValue('timing', 'schedule')} />
            {t('jobs.schedule')}
          </label>
        </div>
        {timing === 'interval' ? (
          <FormField form={form} name="interval" label={<span className="sr-only">{t('jobs.interval')}</span>} className="mt-2">
            {p => <input {...p} className={`font-mono ${INPUT}`} placeholder="30s, 5m, 1h" />}
          </FormField>
        ) : (
          <FormField form={form} name="schedule" label={<span className="sr-only">{t('jobs.schedule')}</span>} className="mt-2">
            {p => <input {...p} className={`font-mono ${INPUT}`} placeholder="*/5 * * * *" />}
          </FormField>
        )}
      </fieldset>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <FormField form={form} name="maxRetries" label={t('jobs.maxRetries')}>
          {p => <input {...p} type="number" min={0} className={INPUT} />}
        </FormField>
        <FormField form={form} name="timeout" label={t('jobs.timeout')}>
          {p => <input {...p} className={`font-mono ${INPUT}`} placeholder="5m" />}
        </FormField>
        <FormField form={form} name="overlapPolicy" label={t('jobs.overlapPolicy')}>
          {p => (
            <Select
              id={p.id}
              width="full"
              placeholder="—"
              options={JOB_OVERLAP_POLICIES.map(policy => ({ value: policy, label: t(`jobs.overlap_${policy}`) }))}
              value={form.values.overlapPolicy || null}
              onChange={policy => form.setValue('overlapPolicy', policy)}
            />
          )}
        </FormField>
        <FormField form={form} name="maxConcurrentRuns" label={t('jobs.maxConcurrentRuns')}>
          {p => <input {...p} type="number" min={1} step={1} className={INPUT} title={t('jobs.maxConcurrentRunsHint')} />}
        </FormField>
      </div>
    </FormDialog>
  );
}

