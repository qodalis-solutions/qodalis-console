import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CreatableSelect, ErrorState, NoAccessState, PermissionMultiSelect, PageHeader, ParameterListEditor, SchemaForm, Select, SkeletonText, useApi, useAsync, useConfirm, useConsole,
  validateAgainstSchema, type FormError, type JsonSchemaSubset,
} from '@qodalis/console-kit';
import { createAction, errorCode, errorMessage, getAction, updateAction, validateAction } from '../api';
import type { Abilities } from '../flowsView';
import { useStepCatalog } from '../catalog';
import { useI18n } from '../i18n';
import { ACTION_KINDS, type ActionDetail, type ActionKind, type FlowIssue } from '../types';
import { BUTTON, INPUT, PRIMARY_BUTTON } from '../ui';
import {
  DEFAULT_GROUP, definitionFromForm, emptyForm, formFromDefinition, issuesByField, kindSchema, localErrors, sameForm, variablesOf, type ActionForm, type OutputMode,
} from './actionForm';
import { registerFlowChoices } from './flowChoices';
import { Card, Field, Notice } from './parts';
import TestPanel from './TestPanel';

registerFlowChoices();

const withoutPrefix = (errors: Record<string, FormError | string>, prefix: string) =>
  Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v])) as Record<string, FormError>;

function Editor({ detail, copyOf, can, go, onReload }: { detail: ActionDetail | null; copyOf: ActionDetail | null; can: Abilities; go: (to: string) => void; onReload: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const code = detail?.origin === 'code';
  const readOnly = !can.edit || code;

  const initial = useMemo<ActionForm>(() => {
    if (detail) return formFromDefinition(detail.definition);
    if (copyOf) return { ...formFromDefinition(copyOf.definition), name: '' };
    return emptyForm();
  }, [detail, copyOf]);
  const [baseline, setBaseline] = useState<ActionForm>(() => (detail ? initial : emptyForm()));
  const [form, setForm] = useState<ActionForm>(initial);
  const [saved, setSaved] = useState<ActionDetail | null>(detail);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<{ revision?: number } | null>(null);
  const [nameTaken, setNameTaken] = useState(false);
  const [served, setServed] = useState<{ key: string; issues: FlowIssue[] }>({ key: '', issues: [] });
  const dirty = !sameForm(form, baseline);
  const patch = (p: Partial<ActionForm>) => { setForm(f => ({ ...f, ...p })); setNameTaken(false); };

  const errors = useMemo(() => localErrors(form, t), [form, t]);
  const definition = useMemo(() => definitionFromForm(form), [form]);
  const key = JSON.stringify(definition);

  // The server's check (the expression included) of what is typed, a moment after typing stops
  const seq = useRef(0);
  const clean = Object.keys(errors).length === 0;
  useEffect(() => {
    if (readOnly || !clean) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      validateAction(api, JSON.parse(key)).then(res => { if (mine === seq.current) setServed({ key, issues: res?.issues ?? [] }); }, () => undefined);
    }, 500);
    return () => clearTimeout(timer);
  }, [api, key, clean, readOnly]);
  const issues = served.key === key ? served.issues : [];
  const { byField, loose } = useMemo(() => issuesByField(issues), [issues]);
  const blocking = issues.some(i => i.severity === 'error');

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Leaving with unsaved edits asks first, as the builder does
  const leave = async (to: string) => {
    if (dirty && !readOnly) {
      const ok = await confirm({ title: t('flows.builder.leave.title'), message: t('flows.builder.leave.message'), confirmLabel: t('flows.builder.leave.confirm'), cancelLabel: t('flows.builder.leave.stay'), tone: 'danger' });
      if (!ok) return;
    }
    go(to);
  };

  const save = async (expected?: number) => {
    setSaving(true);
    try {
      if (!saved) {
        const created = await createAction(api, definition);
        notify(t('flows.actions.editor.saved'), 'success');
        go(`/actions/${encodeURIComponent(created?.name ?? definition.name)}`);
        return;
      }
      const fresh = await updateAction(api, saved.id, definition, expected ?? saved.revision);
      setSaved(prev => ({ ...(prev as ActionDetail), ...(fresh ?? {}), definition, revision: fresh?.revision ?? (expected ?? (prev as ActionDetail).revision) + 1 }));
      setBaseline(form);
      setConflict(null);
      notify(t('flows.actions.editor.saved'), 'success');
    } catch (err) {
      const status = errorCode(err);
      const body = (err as { body?: { revision?: number; issues?: FlowIssue[] } }).body;
      if (status === 'conflict') setConflict({ revision: body?.revision });
      else if (status === 'name_taken') setNameTaken(true);
      else if (status === 'permission_escalation') notify(t('flows.actions.editor.escalation', { detail: errorMessage(err) }), 'error');
      else if (Array.isArray(body?.issues)) setServed({ key, issues: body!.issues! });
      else notify(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };
  const overwrite = async () => {
    let revision = conflict?.revision;
    if (revision === undefined && saved) {
      try { revision = (await getAction(api, saved.id)).revision; } catch (err) { notify(errorMessage(err), 'error'); return; }
    }
    await save(revision);
  };

  const invalid = !clean || blocking || (!saved && nameTaken);
  const saveOff = readOnly || !dirty || saving || invalid;
  const fieldError = (name: string): FormError | undefined => errors[name] ?? (name === 'name' && nameTaken ? t('flows.actions.f.nameTaken', { name: form.name }) : undefined) ?? byField[name];

  const inputIssues = useMemo(() => withoutPrefix(byField, 'inputs.'), [byField]);
  // The groups the palette has now (the plugins' and other custom actions'), and Custom, the default
  const catalog = useStepCatalog();
  const groupNames = useMemo(() => [...new Set([DEFAULT_GROUP, ...(catalog.steps ?? []).map(e => e.group).filter(g => g && !['trigger', 'control', 'action'].includes(g))])], [catalog.steps]);
  const variables = useMemo(() => variablesOf(form.inputs, t), [form.inputs, t]);
  const runSchema = useMemo(() => kindSchema(form.kind, t), [form.kind, t]);
  const runErrors = useMemo(() => ({ ...withoutPrefix(byField, 'run.'), ...withoutPrefix(errors, 'run.') }), [byField, errors]);
  const outputSchema = useMemo<JsonSchemaSubset>(() => ({
    type: 'object',
    properties: {
      output: form.outputMode === 'expression'
        ? { type: 'string', format: 'expression', title: t('flows.actions.f.output'), description: t('flows.actions.f.outputHint') }
        : form.outputMode === 'fields'
          ? { type: 'object', title: t('flows.actions.f.outputFields'), description: t('flows.actions.f.outputFieldsHint') }
          : { title: t('flows.actions.f.outputJson'), description: t('flows.actions.f.outputFieldsHint') },
    },
  }), [t, form.outputMode]);
  const outputValue = form.outputMode === 'expression' ? form.output : form.outputMode === 'fields' ? form.outputFields : (() => { try { return JSON.parse(form.outputJson || 'null') ?? undefined; } catch { return undefined; } })();
  const outputVariables = useMemo(() => [...variablesOf(form.inputs, t).filter(v => v.path.startsWith('input.')), { path: 'result', label: t('flows.actions.var.result') }], [form.inputs, t]);
  const outputErrors = useMemo(() => ({ ...validateAgainstSchema(outputSchema, { output: outputValue }), ...(byField.output ? { output: byField.output } : {}) }), [outputSchema, outputValue, byField]);
  const kinds = ACTION_KINDS.map(k => ({ value: k, label: t(`flows.actions.kind.${k}` as const) }));
  const title = saved ? t('flows.actions.editor.titleEdit', { name: saved.name }) : t('flows.actions.editor.titleNew');

  return (
    <>
      <PageHeader
        title={title}
        subtitle={t('flows.actions.editor.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dirty && !readOnly && <span className="text-xs text-warning">{t('flows.actions.editor.unsaved')}</span>}
            <button type="button" className={BUTTON} onClick={() => void leave('/actions')}>{t('flows.actions.title')}</button>
            {saved && can.edit && <button type="button" className={BUTTON} onClick={() => void leave(`/actions/new?from=${encodeURIComponent(saved.name)}`)}>{t('flows.actions.duplicate')}</button>}
            {!readOnly && <button type="button" className={PRIMARY_BUTTON} disabled={saveOff} onClick={() => void save()}>{saving ? t('flows.actions.editor.saving') : t('flows.actions.editor.save')}</button>}
          </div>
        }
      />
      <div className="p-4 sm:p-6 space-y-4 max-w-4xl">
        {code && <Notice>{t('flows.actions.editor.codeAction', { source: detail?.originTitle ?? detail?.originSource ?? detail?.originDetail ?? t('flows.origin.code') })}</Notice>}
        {!code && !can.edit && <Notice>{t('flows.builder.readOnly')}</Notice>}
        {conflict && (
          <Notice tone="warning" action={<><button type="button" className={BUTTON} onClick={onReload}>{t('flows.builder.conflict.reload')}</button><button type="button" className={BUTTON} disabled={saving} onClick={() => void overwrite()}>{t('flows.builder.conflict.overwrite')}</button></>}>
            {t('flows.actions.editor.conflict')}
          </Notice>
        )}
        {loose.length > 0 && (
          <Notice tone="error">
            <div className="font-medium">{t('flows.actions.editor.issues')}</div>
            <ul className="list-disc pl-4">{loose.map((i, n) => <li key={n}>{i.message}</li>)}</ul>
          </Notice>
        )}

        <Card title={t('flows.actions.section.general')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="action-name" label={`${t('flows.actions.f.name')} *`} hint={t('flows.actions.f.nameHint')} error={fieldError('name')}>
              <input id="action-name" type="text" autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} disabled={readOnly || !!saved} aria-invalid={!!fieldError('name')} aria-required value={form.name} onChange={e => patch({ name: e.target.value })} />
            </Field>
            <Field id="action-title" label={t('flows.actions.f.title')} error={fieldError('title')}>
              <input id="action-title" type="text" autoComplete="off" className={INPUT} disabled={readOnly} value={form.title} onChange={e => patch({ title: e.target.value })} />
            </Field>
            <Field id="action-icon" label={t('flows.actions.f.icon')} hint={t('flows.actions.f.iconHint')} error={fieldError('icon')}>
              <input id="action-icon" type="text" autoComplete="off" maxLength={8} className={INPUT} disabled={readOnly} value={form.icon} onChange={e => patch({ icon: e.target.value })} />
            </Field>
            <Field id="action-group" label={t('flows.actions.f.group')} hint={t('flows.actions.f.groupHint')} error={fieldError('group')}>
              <CreatableSelect id="action-group" size="md" width="full" placeholder={DEFAULT_GROUP} existing={groupNames} disabled={readOnly} value={form.group} onChange={group => patch({ group })} />
            </Field>
          </div>
          <Field id="action-description" label={t('flows.actions.f.description')} error={fieldError('description')}>
            <textarea id="action-description" rows={2} className={INPUT} disabled={readOnly} value={form.description} onChange={e => patch({ description: e.target.value })} />
          </Field>
        </Card>

        <Card title={t('flows.actions.section.permissions')}>
          <p className="text-xs text-subtle">{t('flows.actions.permissionsHint')}</p>
          <PermissionMultiSelect label={t('flows.builder.permissions')} size="md" width="full" disabled={readOnly} value={form.permissions} onChange={permissions => patch({ permissions })} />
        </Card>

        <Card title={t('flows.actions.section.inputs')}>
          <ParameterListEditor value={form.inputs} issues={inputIssues} disabled={readOnly} onChange={inputs => patch({ inputs })} />
        </Card>

        <Card title={t('flows.actions.section.run')}>
          <Select<string>
            label={t('flows.actions.run.kind')}
            size="md"
            width="full"
            disabled={readOnly}
            options={kinds}
            value={form.kind}
            onChange={v => patch({ kind: v as ActionKind, run: {} })}
          />
          <p className="text-xs text-subtle">{t('flows.actions.run.variables')}</p>
          <SchemaForm key={form.kind} schema={runSchema} value={form.run} errors={runErrors} disabled={readOnly} variables={variables} secrets onChange={run => patch({ run })} />
        </Card>

        <Card title={t('flows.actions.section.result')}>
          <Select<string>
            label={t('flows.actions.f.outputMode')}
            size="md"
            width="full"
            disabled={readOnly}
            options={[
              { value: 'expression', label: t('flows.actions.f.outputMode.expression') },
              { value: 'fields', label: t('flows.actions.f.outputMode.fields') },
              ...(form.outputMode === 'json' ? [{ value: 'json', label: t('flows.actions.f.outputMode.json') }] : []),
            ]}
            value={form.outputMode}
            onChange={v => patch({ outputMode: v as OutputMode })}
          />
          <SchemaForm
            key={form.outputMode}
            schema={outputSchema}
            value={{ output: outputValue }}
            errors={outputErrors}
            disabled={readOnly}
            variables={outputVariables}
            onChange={v => patch(
              form.outputMode === 'expression' ? { output: typeof v.output === 'string' ? v.output : '' }
                : form.outputMode === 'fields' ? { outputFields: (v.output && typeof v.output === 'object' ? v.output : {}) as Record<string, unknown> }
                  : { outputJson: v.output === undefined ? '' : JSON.stringify(v.output, null, 2) },
            )}
          />
        </Card>

        <Card title={t('flows.actions.section.test')}>
          <TestPanel actionId={saved?.id ?? null} inputs={form.inputs} unsaved={dirty} canRun={can.run} />
        </Card>
      </div>
      {dialog}
    </>
  );
}

/**
 * `/actions/new` (`?from=<name>` starts from a copy) and `/actions/<name>`: the editor of a custom action. A code action,
 * or a user without `flows:edit`, sees it read-only.
 */
export default function ActionEditorPage({ name, from, can, go }: { name: string | null; from: string | null; can: Abilities; go: (to: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [epoch, setEpoch] = useState(0);
  const target = name ?? from;
  // The answer carries the epoch it was asked for: after Reload the editor mounts only with freshly loaded data
  const load = useAsync(async () => ({ epoch, action: target ? await getAction(api, target) : null }), [api, target, epoch]);
  if (name === null && !can.edit) return <NoAccessState permission="flows:edit" />;
  if (load.error) return <ErrorState title={t('flows.actions.editor.loadFailed')} error={load.error} onRetry={load.refetch} />;
  if (!load.data || load.data.epoch !== epoch) return <SkeletonText lines={6} label={t('flows.loading')} />;
  const action = load.data.action;
  return <Editor key={`${name ?? 'new'}:${from ?? ''}:${epoch}`} detail={name ? action : null} copyOf={name === null ? action : null} can={can} go={go} onReload={() => setEpoch(n => n + 1)} />;
}
