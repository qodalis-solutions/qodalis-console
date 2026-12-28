import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  ChoiceSelect, ErrorState, NoAccessState, PageHeader, ParameterListEditor, PermissionMultiSelect, SchemaForm, Select, SkeletonPage, PARAMETER_NAME, TimeZoneSelect, useAsync, useConfirm, useConsole, validateAgainstSchema,
  CreatableMultiSelect, CreatableSelect, type FormError, type JsonSchemaSubset,
} from '@qodalis/console-kit';
import { getJobFacets } from '../api';
import { parseTags } from '../jobForm';
import { useI18n } from '../i18n';
import { registerJobChoices } from './jobChoices';
import { useNavigate, useSearchParams } from '../router';
import {
  BUILT_IN_KIND_TYPES, createDefinition, errorCode, groupOfKind, errorMessage, getDefinition, getFlowSteps, getSchema, isDefinitionId, kindsOf, listFlowsOrNull, updateDefinition,
} from './api';
import JobCodeView, { type CodeStatus } from './JobCodeView';
import { definitionFromForm, emptyForm, formFromDefinition, sameForm, validateDefinitionForm, type DefinitionForm, type FormField, type When } from './jobForm';
import { definitions as definitionMessages } from './messages';
import TestRunDialog from './TestRunDialog';
import type { DefinitionDetail, JobKind } from './types';

const INPUT = 'w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error disabled:opacity-60';
const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const PRIMARY = 'px-3 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const OVERLAPS = ['skip', 'queue', 'cancel'] as const;
const STRATEGIES = ['fixed', 'linear', 'exponential'] as const;

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-text">{label}</label>
      {children}
      {hint && !error && <p className="text-[11px] text-subtle">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-[11px] text-error">{error}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {children}
    </section>
  );
}

function Notice({ children, tone = 'warning', action }: { children: ReactNode; tone?: 'warning' | 'error'; action?: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs text-text ${tone === 'error' ? 'border-error/40 bg-error/10' : 'border-warning/40 bg-warning/10'}`}>
      <span className="min-w-0">{children}</span>
      {action && <span className="ml-auto flex gap-2">{action}</span>}
    </div>
  );
}

registerJobChoices();

/** The kind's settings schema as the form draws it; the flow kind picks its flow in a select of its own. */
function settingsSchema(kind: JobKind | undefined, text?: KindText): JsonSchemaSubset {
  const schema = (kind?.configSchema ?? { type: 'object', properties: {} }) as JsonSchemaSubset;
  let properties = { ...(schema.properties ?? {}) };
  if (kind?.type === 'flow') delete properties.flow;
  if (text && kind && BUILT_IN_KINDS.includes(kind.type)) {
    properties = Object.fromEntries(Object.entries(properties).map(([name, prop]) => {
      const title = text(`kind.${kind.type}.f.${name}`);
      const help = text(`kind.${kind.type}.h.${name}`);
      return [name, { ...prop, ...(title ? { title } : {}), ...(help ? { description: help } : {}) }];
    }));
  }
  return kind?.type === 'flow'
    ? { ...schema, properties, required: (schema.required ?? []).filter(name => name !== 'flow') }
    : { ...schema, properties };
}

/** The kinds the Console has texts for in its languages; plugin and host kinds keep the server's text. */
const BUILT_IN_KINDS: readonly string[] = BUILT_IN_KIND_TYPES;
type KindText = (key: string) => string | undefined;

interface EditorProps {
  detail: DefinitionDetail | null;
  kinds: JobKind[];
  schema: Record<string, unknown> | null;
  flows: { name: string; title?: string; enabled?: boolean }[] | null;
  onReload: () => void;
}

function Editor({ detail, kinds, schema, flows, onReload }: EditorProps) {
  const { t } = useI18n();
  const kindText = useCallback<KindText>(key => (key in definitionMessages.en ? t(`definitions.${key}` as never) : undefined), [t]);
  const navigate = useNavigate();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  // The groups and tags the jobs have now (what the jobs page's filters offer); without the facets route, none: new ones are still added by typing
  const facets = useAsync(() => getJobFacets({}).catch(() => null), []);
  const groupNames = useMemo(() => (facets.data?.groups ?? []).map(g => g.group), [facets.data]);
  const tagNames = useMemo(() => (facets.data?.tags ?? []).map(g => g.tag), [facets.data]);
  const isNew = detail === null;
  const flowsInstalled = flows !== null;
  const { hasPermission } = useConsole();
  const canEdit = hasPermission('jobs:edit');
  const canManage = hasPermission('jobs:manage');
  const fromFile = !isNew && detail.origin === 'file';
  const readOnly = fromFile || !canEdit;
  const initial = useMemo(() => (detail ? formFromDefinition(detail.definition) : emptyForm(kinds[0]?.type ?? 'command')), [detail, kinds]);
  const formRef = useRef(initial);
  const [form, setFormState] = useState(initial);
  const [base, setBase] = useState(initial);
  const [revision, setRevision] = useState(detail?.revision ?? 0);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<{ revision?: number } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [nameTaken, setNameTaken] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [codeStatus, setCodeStatus] = useState<CodeStatus>({ changed: false, blocked: false });
  const applyCode = useRef<(() => boolean) | null>(null);
  const registerApply = useCallback((fn: (() => boolean) | null) => { applyCode.current = fn; }, []);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const view = params.get('view') === 'code' ? 'code' : 'form';

  const setForm = useCallback((next: DefinitionForm) => {
    formRef.current = next;
    setFormState(next);
  }, []);
  const patch = (changes: Partial<DefinitionForm>, field?: string) => {
    setSubmitError(null);
    if (field) setTouched(prev => new Set(prev).add(field));
    setForm({ ...formRef.current, ...changes });
  };
  const touch = (field: string) => setTouched(prev => (prev.has(field) ? prev : new Set(prev).add(field)));

  const kind = kinds.find(k => k.type === form.kind);
  const variables = useMemo(() => [
    ...form.params.filter(p => PARAMETER_NAME.test(p.name)).map(p => ({ path: `params.${p.name}`, label: p.title || p.name })),
    { path: 'job.name', label: t('definitions.var.jobName') },
    { path: 'job.id', label: t('definitions.var.jobId') },
    ...(kind?.secrets ? [{ path: 'secrets.name', label: t('definitions.var.secrets') }] : []),
  ], [form.params, kind?.secrets, t]);
  const errors = validateDefinitionForm(form, { isNew, flowsInstalled });
  const schemaErrors = useMemo<Record<string, FormError>>(() => (kind ? validateAgainstSchema(settingsSchema(kind, kindText), form.settings) : {}), [kind, form.settings, kindText]);
  const valid = Object.keys(errors).length === 0 && Object.keys(schemaErrors).length === 0 && !!kind;
  const dirty = !sameForm(form, base) || (view === 'code' && codeStatus.changed);
  const codeBlocked = view === 'code' && codeStatus.blocked;
  const saveOff = readOnly || saving || !dirty || (view === 'form' ? !valid : codeBlocked);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const leave = async (to: string) => {
    if (dirty) {
      const ok = await confirm({ title: t('definitions.leave.title'), message: t('definitions.leave.message'), confirmLabel: t('definitions.leave.confirm'), cancelLabel: t('definitions.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    navigate(to);
  };

  const setView = (next: 'form' | 'code') => {
    if (next === view) return;
    // Going back to the form applies the text, or stays where it is while the text cannot be applied
    if (next === 'form' && applyCode.current && !applyCode.current()) return;
    if (next === 'form') setCodeStatus({ changed: false, blocked: false });
    setParams(prev => {
      const out = new URLSearchParams(prev);
      if (next === 'code') out.set('view', 'code');
      else out.delete('view');
      return out;
    }, { replace: true });
  };

  const save = async (expected?: number) => {
    if (view === 'code' && applyCode.current && !applyCode.current()) return;
    const definition = definitionFromForm(formRef.current);
    const sent = formRef.current;
    setSaving(true);
    setSubmitError(null);
    setNameTaken(null);
    try {
      const saved = isNew ? await createDefinition(definition) : await updateDefinition(detail.id, definition, expected ?? revision);
      notify(t('definitions.saved', { name: definition.name }), 'success');
      setConflict(null);
      if (isNew) {
        navigate(`/${encodeURIComponent(saved.id)}`);
        return;
      }
      setRevision(saved.revision);
      setBase(sent);
      bump();
    } catch (err) {
      const code = errorCode(err);
      const body = (err as { body?: { revision?: number } }).body;
      if (code === 'conflict') setConflict({ revision: body?.revision });
      else if (code === 'permission_escalation') setSubmitError(t('definitions.error.escalation', { detail: (err as { body?: { permissions?: string[] } }).body?.permissions?.join(', ') || errorMessage(err) }));
      else if (code === 'name_taken') setNameTaken(t('definitions.error.nameTaken', { name: definition.name }));
      else if (code === 'flows_required') setSubmitError(t('definitions.error.flowsRequired'));
      else if (code === 'code_job') setSubmitError(t('definitions.error.codeJob'));
      else setSubmitError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const overwrite = async () => {
    let rev = conflict?.revision;
    if (rev === undefined && detail) {
      try {
        rev = (await getDefinition(detail.id)).revision;
      } catch (err) {
        setSubmitError(errorMessage(err));
        return;
      }
    }
    await save(rev);
  };

  const shown = (field: FormField | string) => touched.has(field);
  const err = (field: FormField) => (shown(field) && errors[field] ? t(errors[field]!) : undefined);
  const fieldId = (name: string) => `job-${name}`;

  const whenOptions: { value: When; label: string }[] = [
    { value: 'schedule', label: t('definitions.when.schedule') },
    { value: 'interval', label: t('definitions.when.interval') },
    ...(flowsInstalled ? [{ value: 'event' as const, label: t('definitions.when.event') }] : []),
    { value: 'manual', label: t('definitions.when.manual') },
  ];
  const kindTitle = (k: JobKind) => (BUILT_IN_KINDS.includes(k.type) ? kindText(`kind.${k.type}`) : undefined) ?? k.title;
  const kindLabel = (k: JobKind) => (k.available || k.type === form.kind ? kindTitle(k) : t('definitions.kind.unavailable', { title: kindTitle(k) }));
  const kindOption = (k: JobKind) => ({
    value: k.type,
    label: kindLabel(k),
    disabled: !k.available && k.type !== form.kind,
    description: !k.available ? k.reason : undefined,
  });
  // Built in first, then one group per step group as the flows palette shows them
  const kindOptions = useMemo(() => {
    const groups = new Map<string, JobKind[]>();
    for (const k of kinds) groups.set(groupOfKind(k), [...(groups.get(groupOfKind(k)) ?? []), k]);
    const order = [...groups.keys()].sort((a, b) => (a === 'builtin' ? -1 : b === 'builtin' ? 1 : a.localeCompare(b)));
    if (order.length === 1) return groups.get(order[0])!.map(kindOption);
    return order.map(g => ({ label: g === 'builtin' ? t('definitions.kind.group.builtIn') : g.charAt(0).toUpperCase() + g.slice(1), options: groups.get(g)!.map(kindOption) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the options follow the kinds, the current kind and the language
  }, [kinds, form.kind, t]);
  const knownKind = kinds.some(k => k.type === form.kind);

  const name = isNew ? form.name.trim() : detail.name;

  return (
    <>
      <PageHeader
        title={isNew ? t('definitions.newTitle') : readOnly ? name : t('definitions.editTitle', { name })}
        subtitle={isNew ? t('definitions.newSubtitle') : detail.definition.title || undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} onClick={() => void leave(isNew ? '/' : `/${encodeURIComponent(detail.id)}`)}>{t('definitions.back')}</button>
            <div role="group" aria-label={t('definitions.view')} className="inline-flex rounded-lg border border-border overflow-hidden">
              {(['form', 'code'] as const).map(v => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 text-xs ${view === v ? 'bg-primary text-on-primary' : 'bg-control text-text hover:bg-control-hover'}`}>{t(`definitions.view.${v}`)}</button>
              ))}
            </div>
            {!isNew && !fromFile && canManage && (
              <button type="button" className={BUTTON} disabled={dirty || saving} title={dirty ? t('definitions.test.saveFirst') : undefined} onClick={() => setTesting(true)}>{t('definitions.test.button')}</button>
            )}
            {!readOnly && <button type="button" className={PRIMARY} disabled={saveOff} onClick={() => void save()}>{saving ? t('definitions.saving') : t('definitions.save')}</button>}
          </div>
        }
      />
      <div className="p-4 sm:p-6 space-y-4 max-w-6xl">
        {fromFile && <Notice>{t('definitions.fileJob')}</Notice>}
        {!fromFile && !canEdit && <Notice>{t('definitions.noEdit')}</Notice>}
        {conflict && (
          <Notice
            action={
              <>
                <button type="button" className={BUTTON} onClick={onReload}>{t('definitions.conflict.reload')}</button>
                <button type="button" className={BUTTON} disabled={saving} onClick={() => void overwrite()}>{t('definitions.conflict.overwrite')}</button>
              </>
            }
          >
            {t('definitions.conflict')}
          </Notice>
        )}
        {submitError && <Notice tone="error">{submitError}</Notice>}

        {view === 'code' ? (
          <JobCodeView form={form} schema={schema} savedName={isNew ? undefined : detail.name} readOnly={readOnly} onApply={setForm} onStatus={setCodeStatus} registerApply={registerApply} />
        ) : (
          <>
            <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
              <div className="space-y-4 min-w-0">
            <Section title={t('definitions.section.general')}>
              {isNew ? (
                <Field id={fieldId('name')} label={t('definitions.name')} hint={t('definitions.nameHint')} error={nameTaken ?? err('name')}>
                  <input id={fieldId('name')} className={`${INPUT} font-mono`} value={form.name} autoComplete="off" spellCheck={false} aria-invalid={!!(nameTaken ?? err('name'))} onChange={e => { setNameTaken(null); patch({ name: e.target.value }, 'name'); }} onBlur={() => touch('name')} />
                </Field>
              ) : (
                <div className="text-xs text-muted">{t('definitions.name')}: <span className="font-mono text-heading">{detail.name}</span></div>
              )}
              <Field id={fieldId('title')} label={t('definitions.titleLabel')}>
                <input id={fieldId('title')} className={INPUT} value={form.title} disabled={readOnly} onChange={e => patch({ title: e.target.value })} />
              </Field>
              <Field id={fieldId('description')} label={t('definitions.description')}>
                <textarea id={fieldId('description')} rows={2} className={INPUT} value={form.description} disabled={readOnly} onChange={e => patch({ description: e.target.value })} />
              </Field>
              <label className="flex items-center gap-2 text-xs text-text">
                <input type="checkbox" checked={form.enabled} disabled={readOnly} onChange={e => patch({ enabled: e.target.checked })} />
                {t('definitions.enabled')}
              </label>
            </Section>

            <Section title={t('definitions.section.when')}>
              <Select<string>
                label={t('definitions.when')}
                size="md"
                width="full"
                disabled={readOnly}
                options={whenOptions}
                value={form.when}
                onChange={v => patch({ when: v as When }, 'when')}
              />
              {errors.when && <p role="alert" className="text-[11px] text-error">{t(errors.when)}</p>}
              {form.when === 'schedule' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={fieldId('schedule')} label={t('definitions.schedule')} hint={t('definitions.scheduleHint')} error={err('schedule')}>
                    <input id={fieldId('schedule')} className={`${INPUT} font-mono`} value={form.schedule} placeholder="0 3 * * *" spellCheck={false} disabled={readOnly} aria-invalid={!!err('schedule')} onChange={e => patch({ schedule: e.target.value }, 'schedule')} onBlur={() => touch('schedule')} />
                  </Field>
                  <Field id={fieldId('timeZone')} label={t('definitions.timeZone')} hint={t('definitions.timeZoneHint')} error={err('timeZone')}>
                    <TimeZoneSelect id={fieldId('timeZone')} size="md" width="full" disabled={readOnly} value={form.timeZone || null} invalid={!!err('timeZone')} aria-describedby={err('timeZone') ? `${fieldId('timeZone')}-error` : undefined} onChange={v => patch({ timeZone: v }, 'timeZone')} onBlur={() => touch('timeZone')} />
                  </Field>
                </div>
              )}
              {form.when === 'interval' && (
                <Field id={fieldId('interval')} label={t('definitions.interval')} hint={t('definitions.intervalHint')} error={err('interval')}>
                  <input id={fieldId('interval')} className={`${INPUT} font-mono`} value={form.interval} placeholder="5m" spellCheck={false} disabled={readOnly} aria-invalid={!!err('interval')} onChange={e => patch({ interval: e.target.value }, 'interval')} onBlur={() => touch('interval')} />
                </Field>
              )}
              {form.when === 'event' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={fieldId('onEvent')} label={t('definitions.onEvent')} hint={t('definitions.onEventHint')} error={err('onEvent')}>
                    <ChoiceSelect id={fieldId('onEvent')} provider="event-types" allowCustom fallbackToText placeholder="store:order.created" disabled={readOnly} invalid={!!err('onEvent')} aria-describedby={err('onEvent') ? `${fieldId('onEvent')}-error` : undefined} value={form.onEvent} onChange={v => patch({ onEvent: v }, 'onEvent')} onBlur={() => touch('onEvent')} />
                  </Field>
                  <Field id={fieldId('filter')} label={t('definitions.filter')} hint={t('definitions.filterHint')}>
                    <input id={fieldId('filter')} className={`${INPUT} font-mono`} value={form.filter} spellCheck={false} disabled={readOnly} onChange={e => patch({ filter: e.target.value })} />
                  </Field>
                </div>
              )}
            </Section>

            <Section title={t('definitions.section.run')}>
              <Select<string>
                label={t('definitions.kind')}
                size="md"
                width="full"
                disabled={readOnly}
                options={kindOptions}
                searchable={kinds.length > 8}
                value={knownKind ? form.kind : null}
                onChange={v => {
                  const needs = kinds.find(k => k.type === v)?.requiredPermissions ?? [];
                  patch({ kind: v, settings: {}, permissions: [...new Set([...form.permissions, ...needs])] }, 'kind');
                }}
              />
              {errors.kind && <p role="alert" className="text-[11px] text-error">{t(errors.kind)}</p>}
              {!knownKind && form.kind && <Notice>{t('definitions.kind.unknown', { kind: form.kind })}</Notice>}
              {form.kind === 'flow' && flows && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-text">{t('definitions.flow')}</div>
                  <Select<string>
                    label={t('definitions.flow')}
                    placeholder={t('definitions.flowPick')}
                    size="md"
                    width="full"
                    disabled={readOnly}
                    options={flows.map(f => ({ value: f.name, label: f.title ? `${f.title} (${f.name})` : f.name, description: f.enabled === false ? t('definitions.flowDisabled') : undefined }))}
                    value={typeof form.settings.flow === 'string' && form.settings.flow ? form.settings.flow : null}
                    onChange={v => patch({ settings: { ...form.settings, flow: v } }, 'settings')}
                  />
                </div>
              )}
              {kind && (
                <SchemaForm
                  schema={settingsSchema(kind, kindText)}
                  value={form.settings}
                  onChange={settings => patch({ settings }, 'settings')}
                  errors={shown('settings') ? schemaErrors : {}}
                  disabled={readOnly}
                  variables={variables}
                  secrets={kind.secrets === true}
                />
              )}
              {errors.settings && shown('settings') && <p role="alert" className="text-[11px] text-error">{t(errors.settings)}</p>}
            </Section>
              </div>
              <div className="space-y-4 min-w-0">
            <Section title={t('definitions.section.params')}>
              <p className="text-xs text-subtle">{t('definitions.params.hint')}</p>
              <ParameterListEditor value={form.params} disabled={readOnly} onChange={params => patch({ params }, 'params')} />
              {errors.params && <p role="alert" className="text-[11px] text-error">{t(errors.params)}</p>}
            </Section>

            <Section title={t('definitions.section.permissions')}>
              <p className="text-xs text-subtle">{t('definitions.permissionsHint')}</p>
              <PermissionMultiSelect
                label={t('definitions.permissions')}
                size="md"
                width="full"
                disabled={readOnly}
                value={form.permissions}
                onChange={permissions => patch({ permissions }, 'permissions')}
              />
              {errors.permissions && <p role="alert" className="text-[11px] text-error">{t(errors.permissions)}</p>}
            </Section>

            <Section title={t('definitions.section.options')}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field id={fieldId('retryTimes')} label={t('definitions.retryTimes')} error={err('retryTimes')}>
                  <input id={fieldId('retryTimes')} className={INPUT} inputMode="numeric" value={form.retryTimes} disabled={readOnly} aria-invalid={!!err('retryTimes')} onChange={e => patch({ retryTimes: e.target.value }, 'retryTimes')} onBlur={() => touch('retryTimes')} />
                </Field>
                <Field id={fieldId('retryDelay')} label={t('definitions.retryDelay')} error={err('retryDelay')}>
                  <input id={fieldId('retryDelay')} className={`${INPUT} font-mono`} value={form.retryDelay} placeholder="30s" disabled={readOnly} aria-invalid={!!err('retryDelay')} onChange={e => patch({ retryDelay: e.target.value }, 'retryDelay')} onBlur={() => touch('retryDelay')} />
                </Field>
                <div>
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-text">{t('definitions.retryStrategy')}</div>
                    <Select<string>
                      label={t('definitions.retryStrategy')}
                      placeholder={t('definitions.strategyDefault')}
                      size="md"
                      width="full"
                      disabled={readOnly}
                      options={STRATEGIES.map(s => ({ value: s, label: t(`definitions.strategy.${s}`) }))}
                      value={form.retryStrategy || null}
                      onChange={v => patch({ retryStrategy: v as DefinitionForm['retryStrategy'] })}
                      onClear={() => patch({ retryStrategy: '' })}
                    />
                  </div>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id={fieldId('timeout')} label={t('definitions.timeout')} hint={t('definitions.timeoutHint')} error={err('timeout')}>
                  <input id={fieldId('timeout')} className={`${INPUT} font-mono`} value={form.timeout} placeholder="5m" disabled={readOnly} aria-invalid={!!err('timeout')} onChange={e => patch({ timeout: e.target.value }, 'timeout')} onBlur={() => touch('timeout')} />
                </Field>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-text">{t('definitions.overlap')}</div>
                  <Select<string>
                    label={t('definitions.overlap')}
                    size="md"
                    width="full"
                    disabled={readOnly}
                    options={OVERLAPS.map(o => ({ value: o, label: t(`definitions.overlap.${o}`) }))}
                    value={form.overlap}
                    onChange={v => patch({ overlap: v as DefinitionForm['overlap'] })}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-text">
                <input type="checkbox" checked={form.notifyOnFailure} disabled={readOnly} onChange={e => patch({ notifyOnFailure: e.target.checked })} />
                {t('definitions.notifyOnFailure')}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id={fieldId('group')} label={t('definitions.group')}>
                  <CreatableSelect id={fieldId('group')} size="md" width="full" existing={groupNames} disabled={readOnly} value={form.group} onChange={group => patch({ group })} />
                </Field>
                <Field id={fieldId('tags')} label={t('definitions.tags')} hint={t('definitions.tagsHint')} error={err('tags')}>
                  <CreatableMultiSelect id={fieldId('tags')} size="md" width="full" maxChips={6} existing={tagNames} disabled={readOnly} invalid={!!err('tags')} value={parseTags(form.tags)} onChange={tags => patch({ tags: tags.join(', ') }, 'tags')} onBlur={() => touch('tags')} />
                </Field>
              </div>
            </Section>
              </div>
            </div>
          </>
        )}
      </div>
      {testing && !isNew && <TestRunDialog job={{ id: detail.id, name: detail.name, params: detail.definition.params }} onClose={() => setTesting(false)} />}
      {dialog}
    </>
  );
}

/**
 * `/new` and `/<id>/edit`: the editor of a job made at runtime. A form (when it runs, what it does with the kind's settings
 * from the server's schema, permissions, options) or the job's YAML, checked live. `jobs:manage` only; a job from a file is
 * shown read-only. Save sends `expectedRevision`; a 409 keeps what was typed and offers Reload or Overwrite.
 */
export default function JobEditorPage({ id }: { id: string | null }) {
  const { t } = useI18n();
  const { hasPermission } = useConsole();
  const [epoch, setEpoch] = useState(0);
  const detail = useAsync(() => (id === null || !isDefinitionId(id) ? Promise.resolve(null) : getDefinition(id)), [id, epoch]);
  const flows = useAsync(() => listFlowsOrNull(), []);
  const steps = useAsync(() => getFlowSteps(), []);
  const schema = useAsync(() => getSchema().catch(() => null), []);
  const kinds = useMemo(() => (flows.data !== undefined && steps.data !== undefined && schema.data !== undefined ? kindsOf(schema.data, steps.data, flows.data !== null) : null), [flows.data, steps.data, schema.data]);

  // Viewing a definition needs `jobs:read`; creating one `jobs:edit`
  if (!hasPermission('jobs:read')) return <NoAccessState permission="jobs:read" />;
  if (id === null && !hasPermission('jobs:edit')) return <NoAccessState permission="jobs:edit" />;
  if (id !== null && !isDefinitionId(id)) {
    return <div className="p-4 sm:p-6"><ErrorState title={t('definitions.codeJob')} error={new Error(t('definitions.codeJobDetail'))} /></div>;
  }
  if (detail.error) return <div className="p-4 sm:p-6"><ErrorState title={t('definitions.loadFailed')} error={detail.error} onRetry={detail.refetch} /></div>;
  const loaded = !!kinds && !flows.loading && !steps.loading && !schema.loading && !detail.loading && (id === null || detail.data !== undefined);
  if (!loaded || !kinds) return <SkeletonPage />;
  return <Editor key={`${id}:${epoch}`} detail={detail.data ?? null} kinds={kinds} schema={schema.data ?? null} flows={flows.data ?? null} onReload={() => setEpoch(n => n + 1)} />;
}
