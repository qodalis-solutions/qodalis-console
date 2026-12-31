import { useState } from 'react';
import {
  Badge, EmptyState, ErrorState, FormDialog, FormField, Modal, Pagination, Select, SkeletonTable, Switch, custom, useApi, useAsync,
  useClampPage, useConfirm, useConsole, useForm, useQueryPaging,
} from '@qodalis/console-kit';
import { createForm, deleteForm, errorBody, getForms, isCode, updateForm, type Form, type Usage } from './api';
import {
  FIELD_TYPES, LENGTH_TYPES, MAX_FIELDS, MAX_FIELD_LENGTH, MAX_CONSENT, MAX_LABEL, MAX_NAME, MAX_OPTION, MAX_PLACEHOLDER, MAX_SUBMIT_LABEL, MAX_OPTIONS, MAX_RETENTION_DAYS, MAX_TEXT, blankField, editField, emptyFormValues, fieldProblems,
  MAX_PUBLIC_FIELDS, RESERVED_PUBLIC, formInputFrom, formValuesFrom, moveItem, prunePublicFields, publicFieldsProblem, retentionProblem, textProblem, type EditField, type FieldProblems, type FormValues,
} from './formsView';
import { useI18n, type Translate } from './i18n';
import { useErrorText } from './errors';
import FormAfterSubmit from './FormAfterSubmit';
import SubmissionsView from './SubmissionsView';
import type { StepEntry } from './flowsView';
import type { TabProps } from './SitePanel';
import UsageList from './UsageList';
import { ACTIONS_COL, BUTTON, Check, INPUT, PRIMARY_BUTTON, RowActions, TEXTAREA, Trunc } from './ui';
import { ListTable, ListToolbar, NameCell, RelTime, Screen } from './layout';
import { invalidateSiteData } from './pickers/data';

type Target = { kind: 'new' } | { kind: 'edit'; form: Form };

/** The Forms tab (`?tab=forms`): the site's forms with their editor, and (`?form=<id>`) the submissions of one. */
export default function FormsTab(props: TabProps) {
  const formId = props.params.get('form');
  return formId && props.can.forms ? <SubmissionsView key={formId} {...props} formId={formId} /> : <FormList {...props} />;
}

function FormList({ site, can, go, flowSteps, flowPermissions, flowsState }: TabProps) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getForms(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [target, setTarget] = useState<Target | null>(null);
  const [inUse, setInUse] = useState<{ name: string; usage: Usage } | null>(null);

  const remove = (form: Form) =>
    void confirm({
      title: t('site.forms.deleteTitle', { name: form.name }),
      message: t('site.forms.deleteMessage', { count: form.submissionCount }),
      confirmLabel: t('site.forms.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteForm(api, form.id);
          invalidateSiteData(site.id, 'forms');
          notify(t('site.forms.deleted', { name: form.name }), 'success');
          void list.refresh();
        } catch (err) {
          const usage = isCode(err, 'in_use', 409) ? errorBody(err)?.usage : undefined;
          if (usage) {
            setInUse({ name: form.name, usage });
            return;
          }
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} label={t('site.forms.loading')} />;
  if (!list.data) return <ErrorState title={t('site.forms.loadFailed')} error={list.error} onRetry={list.refetch} />;

  const newBadge = (f: Form) => f.newCount > 0 && <Badge variant="info">{t('site.forms.newCount', { count: f.newCount })}</Badge>;
  const submissions = (f: Form) => go({ form: f.id });

  return (
    <Screen width="list">
      <ListToolbar hint={t('site.forms.hint')}>
        {can.edit && <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'new' })}>{t('site.forms.new')}</button>}
      </ListToolbar>
      <ListTable
        data={list.data.items}
        keyExtractor={f => f.id}
        emptyMessage={<EmptyState message={t('site.forms.empty')} detail={can.edit ? t('site.forms.emptyHint') : undefined} />}
        columns={[
          {
            key: 'name',
            header: t('site.forms.name'),
            render: f => (
              <NameCell meta={<><span>{t('site.forms.fieldCount', { count: f.fields.length })}</span><span>{t('site.forms.submissionCount', { count: f.submissionCount })}</span>{newBadge(f)}</>}>
                {can.edit ? (
                  <button type="button" className="font-medium text-heading hover:underline text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => setTarget({ kind: 'edit', form: f })}>
                    <Trunc text={f.name} max="max-w-[16rem] xl:max-w-[26rem]" />
                  </button>
                ) : (
                  <Trunc text={f.name} className="font-medium text-heading" max="max-w-[16rem] xl:max-w-[26rem]" />
                )}
                {(f.publicFields ?? []).length > 0 && <Badge variant="info">{t('site.forms.public.badge')}</Badge>}
              </NameCell>
            ),
          },
          { key: 'fields', header: t('site.forms.fields'), className: 'hidden sm:table-cell', render: f => <span className="text-xs text-muted whitespace-nowrap">{f.fields.length}</span> },
          {
            key: 'submissions',
            header: t('site.forms.submissions'),
            className: 'hidden sm:table-cell',
            render: f => (
              <span className="inline-flex items-center gap-2 text-xs text-muted whitespace-nowrap">
                {f.submissionCount}
                {can.forms ? (f.newCount > 0 && (
                  <button type="button" onClick={() => go({ form: f.id, status: 'new' })} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" aria-label={t('site.forms.openNew', { name: f.name, count: f.newCount })}>
                    {newBadge(f)}
                  </button>
                )) : null}
              </span>
            ),
          },
          { key: 'updated', header: t('site.forms.updated'), className: 'hidden md:table-cell', render: f => <RelTime iso={f.updatedAt} /> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: f => (
              <RowActions
                label={t('site.forms.actionsFor', { name: f.name })}
                items={[{ key: 'edit', label: can.edit ? t('site.forms.edit') : t('site.forms.view'), ariaLabel: `${can.edit ? t('site.forms.edit') : t('site.forms.view')} ${f.name}`, onClick: () => setTarget({ kind: 'edit', form: f }) }]}
                overflow={[
                  ...(can.forms ? [{ key: 'subs', label: t('site.forms.viewSubmissions'), onSelect: () => submissions(f) }] : []),
                  ...(can.edit ? [{ key: 'rm', label: t('site.forms.delete'), tone: 'danger' as const, onSelect: () => remove(f) }] : []),
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <FormEditor
          key={target.kind === 'edit' ? target.form.id : '\0new'}
          siteId={site.id}
          siteName={site.name}
          flowSteps={flowSteps}
          flowsMissing={flowsState === 'missing'}
          flowsDenied={flowsState === 'noAccess'}
          canAddFlow={flowPermissions.edit}
          target={target}
          readOnly={!can.edit}
          onClose={() => setTarget(null)}
          onSaved={name => {
            setTarget(null);
            invalidateSiteData(site.id, 'forms');
            notify(t('site.forms.saved', { name }), 'success');
            void list.refresh();
          }}
        />
      )}
      <Modal open={inUse !== null} onClose={() => setInUse(null)} title={t('site.forms.inUseTitle', { name: inUse?.name ?? '' })} actions={<button type="button" className={BUTTON} onClick={() => setInUse(null)}>{t('site.forms.close')}</button>}>
        {inUse && (
          <div className="space-y-2">
            <p className="text-sm">{t('site.forms.inUseMessage')}</p>
            <UsageList usage={inUse.usage} siteId={site.id} />
          </div>
        )}
      </Modal>
      {dialog}
    </Screen>
  );
}

// ------------------------------------------------------------------------------------------------ the editor

const nameText = (t: Translate, p: NonNullable<FieldProblems['name']>) =>
  p === 'required' ? t('site.forms.nameRequired') : p === 'format' ? t('site.forms.nameFormat') : p === 'reserved' ? t('site.forms.nameReserved') : t('site.forms.nameDuplicate');
const textError = (t: Translate, p: 'required' | 'long', max: number) => (p === 'required' ? t('site.forms.required') : t('site.forms.tooLong', { max }));

function FormEditor({ siteId, flowSteps, flowsMissing, flowsDenied, canAddFlow, target, readOnly, onClose, onSaved }: { siteId: string; siteName: string; flowSteps: StepEntry[]; flowsMissing: boolean; flowsDenied: boolean; canAddFlow: boolean; target: Target; readOnly: boolean; onClose: () => void; onSaved: (name: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const editing = target.kind === 'edit' ? target.form : null;
  const form = useForm<FormValues>({
    initial: editing ? formValuesFrom(editing) : { ...emptyFormValues(), submitLabel: t('site.forms.defaultSubmit') },
    rules: {
      name: custom<string, FormValues>(v => (textProblem(v, MAX_NAME) ? t('site.forms.invalid') : null)),
      fields: custom<EditField[], FormValues>(fields =>
        fields.length < 1 ? t('site.forms.needField') : fields.length > MAX_FIELDS ? t('site.forms.tooManyFields', { max: MAX_FIELDS }) : Object.keys(fieldProblems(fields)).length > 0 ? t('site.forms.fixFields') : null,
      ),
      submitLabel: custom<string, FormValues>(v => (textProblem(v, MAX_SUBMIT_LABEL) ? t('site.forms.invalid') : null)),
      successMessage: custom<string, FormValues>(v => (textProblem(v, MAX_TEXT) ? t('site.forms.invalid') : null)),
      errorMessage: custom<string, FormValues>(v => (textProblem(v, MAX_TEXT) ? t('site.forms.invalid') : null)),
      consentLabel: custom<string, FormValues>(v => (textProblem(v, MAX_CONSENT, true) ? t('site.forms.invalid') : null)),
      retentionDays: custom<string, FormValues>(v => (retentionProblem(v) ? t('site.forms.retentionRange', { max: MAX_RETENTION_DAYS }) : null)),
      publicFields: custom<string[], FormValues>((names, values) => (publicFieldsProblem(names, values.fields) ? t('site.forms.public.invalid', { max: MAX_PUBLIC_FIELDS }) : null)),
    },
  });
  const v = form.values;
  const problems = fieldProblems(v.fields);
  // a field that was removed or renamed leaves the public fields
  const setFields = (next: EditField[]) => {
    form.setValue('fields', next);
    const kept = prunePublicFields(v.publicFields, next);
    if (kept.length !== v.publicFields.length) form.setValue('publicFields', kept);
  };
  const publicChoices = v.fields.filter((f, i) => f.name !== '' && v.fields.findIndex(x => x.name === f.name) === i);
  const togglePublic = (name: string, on: boolean) =>
    form.setValue('publicFields', prunePublicFields(on ? [...v.publicFields, name] : v.publicFields.filter(n => n !== name), v.fields));
  const labels = {
    name: t('site.forms.name'),
    fields: t('site.forms.fields'),
    submitLabel: t('site.forms.submitLabel'),
    successMessage: t('site.forms.successMessage'),
    errorMessage: t('site.forms.errorMessage'),
    consentLabel: t('site.forms.consentLabel'),
    retentionDays: t('site.forms.retention'),
    publicFields: t('site.forms.public.title'),
  };

  const save = async (values: FormValues) => {
    const input = formInputFrom(values);
    if (editing) await updateForm(api, editing.id, input);
    else await createForm(api, siteId, input);
    onSaved(input.name);
  };

  const text = (name: 'name' | 'submitLabel' | 'successMessage' | 'errorMessage' | 'consentLabel', max: number, optional = false) => {
    const problem = textProblem(v[name], max, optional);
    return problem && (form.touched.has(name) || form.submitted) ? <p role="alert" className="text-xs text-error">{textError(t, problem, max)}</p> : null;
  };

  return (
    <FormDialog
      size="lg"
      title={editing ? (readOnly ? t('site.forms.viewTitle', { name: editing.name }) : t('site.forms.editTitle', { name: editing.name })) : t('site.forms.newTitle')}
      form={form}
      onClose={onClose}
      onSubmit={readOnly ? () => onClose() : save}
      labels={labels}
      submitLabel={t('site.forms.save')}
      submitDisabled={readOnly}
    >
      <fieldset disabled={readOnly} className="space-y-3 min-w-0">
        <FormField form={form} name="name" label={t('site.forms.name')} required>
          {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
        </FormField>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted">{t('site.forms.fields')} <span aria-hidden>*</span></span>
            <span className="text-xs text-muted">{t('site.forms.fieldLimit', { count: v.fields.length, max: MAX_FIELDS })}</span>
          </div>
          <ol aria-label={t('site.forms.fields')} className="space-y-2">
            {v.fields.map((field, i) => (
              <FieldRow
                key={field.key}
                field={field}
                index={i}
                last={i === v.fields.length - 1}
                only={v.fields.length === 1}
                readOnly={readOnly}
                problems={problems[field.key]}
                submitted={form.submitted}
                onChange={patch => setFields(editField(v.fields, i, patch))}
                onMove={step => setFields(moveItem(v.fields, i, step))}
                onRemove={() => setFields(v.fields.filter((_, j) => j !== i))}
              />
            ))}
          </ol>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={BUTTON} disabled={v.fields.length >= MAX_FIELDS} onClick={() => setFields([...v.fields, blankField()])}>{t('site.forms.addField')}</button>
              {v.fields.length >= MAX_FIELDS && <span className="text-xs text-muted">{t('site.forms.tooManyFields', { max: MAX_FIELDS })}</span>}
            </div>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 text-xs">
            <label htmlFor={form.fieldId('submitLabel')} className="block text-muted">{t('site.forms.submitLabel')} <span aria-hidden>*</span></label>
            <input {...form.field('submitLabel')} aria-invalid={textProblem(v.submitLabel, MAX_SUBMIT_LABEL) !== null && (form.touched.has('submitLabel') || form.submitted)} className={INPUT} autoComplete="off" />
            {text('submitLabel', MAX_SUBMIT_LABEL)}
          </div>
          <div className="space-y-1 text-xs">
            <label htmlFor={form.fieldId('retentionDays')} className="block text-muted">{t('site.forms.retention')}</label>
            <input {...form.field('retentionDays')} inputMode="numeric" className={INPUT} aria-describedby={`${form.fieldId('retentionDays')}-hint`} />
            {retentionProblem(v.retentionDays) && (form.touched.has('retentionDays') || form.submitted) ? <p role="alert" className="text-error">{t('site.forms.retentionRange', { max: MAX_RETENTION_DAYS })}</p> : <p id={`${form.fieldId('retentionDays')}-hint`} className="text-subtle">{t('site.forms.retentionHint')}</p>}
          </div>
        </div>
        {(['successMessage', 'errorMessage'] as const).map(name => (
          <div key={name} className="space-y-1 text-xs">
            <label htmlFor={form.fieldId(name)} className="block text-muted">{t(`site.forms.${name}`)} <span aria-hidden>*</span></label>
            <textarea {...form.field(name)} rows={2} className={TEXTAREA.replace('font-mono', '')} aria-invalid={textProblem(v[name], MAX_TEXT) !== null && (form.touched.has(name) || form.submitted)} />
            {text(name, MAX_TEXT)}
          </div>
        ))}
        <div className="space-y-1 text-xs">
          <label htmlFor={form.fieldId('consentLabel')} className="block text-muted">{t('site.forms.consentLabel')}</label>
          <input {...form.field('consentLabel')} className={INPUT} autoComplete="off" aria-describedby={`${form.fieldId('consentLabel')}-hint`} />
          {text('consentLabel', MAX_CONSENT, true) ?? <p id={`${form.fieldId('consentLabel')}-hint`} className="text-subtle">{t('site.forms.consentHint')}</p>}
        </div>
        <fieldset className="space-y-1.5 rounded-xl border border-border p-3" aria-describedby={`${form.fieldId('publicFields')}-hint`}>
          <legend className="px-1 text-xs font-medium text-heading">{t('site.forms.public.title')}</legend>
          <p id={`${form.fieldId('publicFields')}-hint`} className="text-xs text-muted">{t('site.forms.public.hint')}</p>
          <p className="text-xs text-subtle">{t('site.forms.public.note')}</p>
          {publicChoices.length === 0 ? (
            <p className="text-xs text-subtle">{t('site.forms.public.noFields')}</p>
          ) : (
            <ul aria-label={t('site.forms.public.title')} className="grid gap-x-4 sm:grid-cols-2">
              {publicChoices.map(f => (
                <li key={f.key}>
                  <Check label={f.label.trim() ? `${f.label.trim()} (${f.name})` : f.name} checked={v.publicFields.includes(f.name)} disabled={readOnly || RESERVED_PUBLIC.includes(f.name)} onChange={on => togglePublic(f.name, on)} />
                  {RESERVED_PUBLIC.includes(f.name) && <p className="ml-7 text-xs text-subtle">{t('site.forms.public.reserved', { name: f.name })}</p>}
                </li>
              ))}
            </ul>
          )}
          {v.publicFields.length > 0 && <p className="text-xs text-muted">{t('site.forms.public.collection', { collection: `forms/${editing ? editing.id.toLowerCase() : '<id>'}` })}</p>}
          {publicFieldsProblem(v.publicFields, v.fields) && <p role="alert" className="text-xs text-error">{t('site.forms.public.invalid', { max: MAX_PUBLIC_FIELDS })}</p>}
        </fieldset>
        <Switch label={t('site.forms.moderation')} description={t('site.forms.moderationHint')} checked={v.moderation} disabled={readOnly} onChange={on => form.setValue('moderation', on)} />
        <Switch label={t('site.forms.notify')} description={t('site.forms.notifyHint')} checked={v.notify} disabled={readOnly} onChange={on => form.setValue('notify', on)} />
      </fieldset>
      {editing && (flowSteps.length > 0 || flowsMissing || flowsDenied) && <FormAfterSubmit site={{ id: siteId }} form={{ id: editing.id, name: editing.name }} canEdit={canAddFlow} canPublish={canAddFlow} flowsMissing={flowsMissing} flowsDenied={flowsDenied} />}
    </FormDialog>
  );
}

function FieldRow({ field, index, last, only, readOnly, problems, submitted, onChange, onMove, onRemove }: {
  field: EditField;
  index: number;
  last: boolean;
  only: boolean;
  readOnly: boolean;
  problems?: FieldProblems;
  submitted: boolean;
  onChange: (patch: Partial<EditField>) => void;
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const touch = (key: string) => setTouched(prev => ({ ...prev, [key]: true }));
  const shows = (key: keyof FieldProblems, always = false) => !!problems?.[key] && (always || submitted || touched[key] === true);
  const position = index + 1;
  const id = `${field.key}`;
  const btn = `${BUTTON} !px-2`;
  return (
    <li className="rounded-xl border border-border bg-surface p-3 space-y-2" aria-label={t('site.forms.fieldN', { position })}>
      <div className="grid gap-2 sm:grid-cols-2 text-xs">
        <div className="space-y-1">
          <label htmlFor={`${id}-label`} className="block text-muted">{t('site.forms.fieldLabel')} <span aria-hidden>*</span></label>
          <input id={`${id}-label`} value={field.label} onChange={e => onChange({ label: e.target.value })} onBlur={() => touch('label')} aria-invalid={shows('label')} className={INPUT} autoComplete="off" />
          {shows('label') && problems?.label && <p role="alert" className="text-error">{textError(t, problems.label, MAX_LABEL)}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-name`} className="block text-muted">{t('site.forms.fieldName')} <span aria-hidden>*</span></label>
          <input id={`${id}-name`} value={field.name} onChange={e => onChange({ name: e.target.value })} onBlur={() => touch('name')} aria-invalid={shows('name', problems?.name !== 'required' && field.name !== '')} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} />
          {(shows('name', problems?.name !== 'required' && field.name !== '')) && problems?.name && <p role="alert" className="text-error">{nameText(t, problems.name)}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-type`} className="block text-muted">{t('site.forms.fieldType')}</label>
          <Select<EditField['type']> id={`${id}-type`} size="md" width="full" value={field.type} disabled={readOnly} onChange={type => onChange({ type })} options={FIELD_TYPES.map(type => ({ value: type, label: t(`site.forms.type.${type}`) }))} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-placeholder`} className="block text-muted">{t('site.forms.fieldPlaceholder')}</label>
          <input id={`${id}-placeholder`} value={field.placeholder} onChange={e => onChange({ placeholder: e.target.value })} aria-invalid={shows('placeholder', true)} className={INPUT} autoComplete="off" />
          {shows('placeholder', true) && <p role="alert" className="text-error">{t('site.forms.tooLong', { max: MAX_PLACEHOLDER })}</p>}
        </div>
        {LENGTH_TYPES.includes(field.type) && (
          <div className="space-y-1">
            <label htmlFor={`${id}-max`} className="block text-muted">{t('site.forms.fieldMaxLength')}</label>
            <input id={`${id}-max`} value={field.maxLength} inputMode="numeric" onChange={e => onChange({ maxLength: e.target.value })} aria-invalid={shows('maxLength', true)} className={INPUT} />
            {shows('maxLength', true) && <p role="alert" className="text-error">{t('site.forms.fieldMaxLengthRange', { max: MAX_FIELD_LENGTH })}</p>}
          </div>
        )}
        {field.type === 'select' && (
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor={`${id}-options`} className="block text-muted">{t('site.forms.fieldOptions')} <span aria-hidden>*</span></label>
            <textarea id={`${id}-options`} value={field.options} rows={3} onChange={e => onChange({ options: e.target.value })} onBlur={() => touch('options')} aria-invalid={shows('options')} className={TEXTAREA.replace('font-mono', '')} />
            {shows('options') && problems?.options ? <p role="alert" className="text-error">{problems.options === 'required' ? t('site.forms.optionsRequired') : problems.options === 'long' ? t('site.forms.tooLong', { max: MAX_OPTION }) : t('site.forms.optionsMany', { max: MAX_OPTIONS })}</p> : <p className="text-subtle">{t('site.forms.optionsHint')}</p>}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Check label={t('site.forms.fieldRequired')} checked={field.required && !field.setByFlow} disabled={readOnly || field.setByFlow} onChange={on => onChange({ required: on })} />
        <Check label={t('site.forms.fieldSetByFlow')} checked={field.setByFlow} disabled={readOnly} onChange={on => onChange({ setByFlow: on, ...(on ? { required: false } : {}) })} />
        {field.setByFlow && <p className="basis-full text-xs text-subtle">{t('site.forms.fieldSetByFlowHint')}</p>}
        {!readOnly && (
          <div role="group" aria-label={t('site.forms.fieldActions', { position })} className="ml-auto flex gap-1">
            <button type="button" className={btn} disabled={index === 0} onClick={() => onMove(-1)} aria-label={t('site.forms.fieldUp', { position })} title={t('site.forms.fieldUp', { position })}>↑</button>
            <button type="button" className={btn} disabled={last} onClick={() => onMove(1)} aria-label={t('site.forms.fieldDown', { position })} title={t('site.forms.fieldDown', { position })}>↓</button>
            <button type="button" className={btn} disabled={only} onClick={onRemove} aria-label={t('site.forms.fieldRemove', { position })} title={only ? t('site.forms.needField') : t('site.forms.fieldRemove', { position })}>✕</button>
          </div>
        )}
      </div>
    </li>
  );
}
