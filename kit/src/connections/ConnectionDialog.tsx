import { useEffect, useMemo, useState } from 'react';
import Modal from '../components/Modal';
import { FormDialog } from '../form/FormDialog';
import { FormField } from '../form/FormField';
import { SelectField } from '../form/SelectField';
import { INPUT_CLASS, BUTTON_CLASS } from '../form/styles';
import { useForm, type FormRules, type FormState } from '../form/useForm';
import type { FormError, Rule } from '../form/rules';
import { isBlank } from '../form/rules';
import { errorText } from '../components/errorText';
import Spinner from '../components/Spinner';
import { tagStyle } from '../theme/tagColors';
import { useTranslations } from '../i18n/translations';
import { SecretInput, secretEditPayload, type SecretEdit } from '../secrets/SecretInput';
import {
  createConnection, listConnectionChoices, loadConnectionTypes, setDefaultConnection, testConnection, updateConnection, type KitApi,
} from './api';
import messages from './messages';
import type { Connection, ConnectionField, ConnectionSettings, ConnectionTestResult, ConnectionType } from './types';
import { useKitApi } from './useKitApi';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const RESERVED_NAMES = ['none', 'default'];
/** The key of the field that overrides the others (spec 2.1). */
const OVERRIDE_KEY = 'connectionString';

type Values = Record<string, unknown>;

const fieldKey = (key: string) => `f_${key}`;

/** The override field of a type: a connection string that, when set, replaces the other fields (never a required one). */
function overrideField(type: ConnectionType): ConnectionField | undefined {
  const field = type.fields.find(f => f.key === OVERRIDE_KEY && f.type === 'secret');
  return field && !field.validation?.required && type.fields.length > 1 ? field : undefined;
}

export interface ConnectionDialogProps {
  open?: boolean;
  /** Edits this connection (its type and name stay); without it a new one is created. */
  connection?: Connection;
  /** Only these types (ids) can be created. */
  types?: readonly string[];
  /** Only types of this kind can be created. */
  kind?: string;
  api?: KitApi;
  /** The server's answer after the save. The dialog closes afterwards (`onClose`). */
  onSaved: (connection: Connection) => void;
  onClose: () => void;
}

/**
 * Creates or edits a connection: the type as a row of cards, then the fields the server describes for it, "Use a
 * connection string instead" where the type has the override, secret fields as `SecretInput`, a Test button that
 * works before saving and shows its result inline, and "Default for <kind>". The name can only be chosen when creating.
 */
export function ConnectionDialog({ open = true, connection, types: only, kind, api, onSaved, onClose }: ConnectionDialogProps) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const [all, setAll] = useState<ConnectionType[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | undefined>(connection?.type);
  // What was typed before the type changed: fields with the same key keep it
  const [carry, setCarry] = useState<Values>({});
  const title = connection ? t('connections.editTitle', { name: connection.name }) : t('connections.newTitle');

  useEffect(() => {
    let current = true;
    loadConnectionTypes(client).then(
      list => { if (current) setAll(list); },
      e => { if (current) setError(errorText(e)); },
    );
    return () => { current = false; };
  }, [client]);

  const choosable = useMemo(
    () => (all ?? []).filter(type => (!only?.length || only.includes(type.id)) && (!kind || type.kind === kind)),
    [all, only, kind],
  );
  const type = all?.find(candidate => candidate.id === (typeId ?? choosable[0]?.id));

  if (!type) {
    return (
      <Modal open={open} title={title} onClose={onClose} actions={<button type="button" className={BUTTON_CLASS} onClick={onClose}>{t('secrets.cancel')}</button>}>
        {error ? <p role="alert" className="text-xs text-error">{t('connections.typesError')} {error}</p>
          : all && choosable.length === 0 ? <p className="text-xs text-muted">{t('connections.noTypes')}</p>
          : <div className="flex justify-center py-6"><Spinner /></div>}
      </Modal>
    );
  }
  return (
    <ConnectionForm
      key={type.id}
      open={open}
      title={title}
      type={type}
      choices={connection ? [type] : choosable}
      connection={connection}
      carry={carry}
      api={client}
      onPickType={(id, values) => { setCarry(values); setTypeId(id); }}
      onSaved={saved => { onSaved(saved); onClose(); }}
      onClose={onClose}
    />
  );
}


/** Value of one field as the form holds it. */
function initialFieldValue(field: ConnectionField, connection: Connection | undefined, carry: Values): unknown {
  const key = fieldKey(field.key);
  if (field.type === 'secret') return carry[key];
  if (connection && field.key in connection.settings) {
    const stored = connection.settings[field.key];
    return field.type === 'boolean' ? stored === true : stored == null ? '' : String(stored);
  }
  if (key in carry) return carry[key];
  if (field.type === 'boolean') return field.default === true;
  return field.default == null ? '' : String(field.default);
}

const optionValue = (option: string | { value: string; label?: string }) => (typeof option === 'string' ? option : option.value);

/** The problem with one field's value, or nothing. Secrets are checked against what is stored. */
function fieldProblem(field: ConnectionField, values: Values, connection: Connection | undefined): FormError | null {
  const v = field.validation ?? {};
  const value = values[fieldKey(field.key)];
  if (field.type === 'secret') {
    const edit = value as SecretEdit | undefined;
    const filled = edit ? (edit.kind === 'set' ? edit.value !== '' : edit.kind === 'ref' ? edit.name !== '' : false) : !!connection?.secrets[field.key]?.isSet;
    if (edit?.kind === 'set' && edit.value === '') return v.required ? { key: 'formRequired' } : null;
    return v.required && !filled ? { key: 'formRequired' } : null;
  }
  if (field.type === 'boolean') return null;
  if (isBlank(value)) return v.required ? { key: 'formRequired' } : null;
  const text = String(value).trim();
  if (field.type === 'number') {
    const n = Number(text);
    if (text === '' || !Number.isFinite(n)) return { key: 'formNumber' };
    if (v.min !== undefined && n < v.min) return { key: 'formMin', params: { min: v.min } };
    if (v.max !== undefined && n > v.max) return { key: 'formMax', params: { max: v.max } };
    return null;
  }
  if (field.type === 'enum') {
    const options = (v.options ?? []).map(optionValue);
    return options.length && !options.includes(text) ? { key: 'formPattern' } : null;
  }
  if (v.min !== undefined && text.length < v.min) return { key: 'formTooShort', params: { min: v.min } };
  if (v.max !== undefined && text.length > v.max) return { key: 'formTooLong', params: { max: v.max } };
  if (v.pattern) {
    try {
      if (!new RegExp(v.pattern).test(text)) return { key: 'formPattern' };
    } catch {
      // A pattern the browser cannot read is the server's to enforce
    }
  }
  return null;
}

function ConnectionForm({ open, title, type, choices, connection, carry, api, onPickType, onSaved, onClose }: {
  open: boolean;
  title: string;
  type: ConnectionType;
  choices: ConnectionType[];
  connection: Connection | undefined;
  carry: Values;
  api: KitApi;
  onPickType: (id: string, values: Values) => void;
  onSaved: (connection: Connection) => void;
  onClose: () => void;
}) {
  const { t } = useTranslations(messages);
  const editing = connection !== undefined;
  const override = overrideField(type);
  const regular = type.fields.filter(field => field !== override);

  const initial = useMemo(() => {
    const values: Values = {
      name: connection?.name ?? (carry.name as string | undefined) ?? '',
      description: connection?.description ?? (carry.description as string | undefined) ?? '',
      makeDefault: (carry.makeDefault as boolean | undefined) ?? false,
      stringMode: connection ? !!(override && connection.secrets[override.key]?.isSet) : (carry.stringMode as boolean | undefined) ?? false,
    };
    for (const field of type.fields) values[fieldKey(field.key)] = initialFieldValue(field, connection, carry);
    return values;
    // The form starts once per type (the component is keyed by it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rules: FormRules<Values> = {};
  if (!editing) {
    rules.name = [
      (v => (isBlank(v) ? { key: 'formRequired' } : null)) as Rule<unknown, Values>,
      (v => (typeof v === 'string' && RESERVED_NAMES.includes(v.trim().toLowerCase()) ? t('connections.nameReserved') : null)) as Rule<unknown, Values>,
      (v => (typeof v === 'string' && v.trim() !== '' && !NAME_PATTERN.test(v.trim()) ? t('connections.nameInvalid') : null)) as Rule<unknown, Values>,
    ];
  }
  for (const field of type.fields) {
    // Only what is in use counts: the override alone in connection-string mode, the other fields otherwise
    rules[fieldKey(field.key)] = ((_value, values) => {
      const stringMode = values.stringMode === true;
      if (field === override ? !stringMode : override && stringMode) return null;
      if (field === override) return fieldProblem({ ...field, validation: { ...field.validation, required: true } }, values, connection);
      return fieldProblem(field, values, connection);
    }) as Rule<unknown, Values>;
  }
  const form = useForm<Values>({ initial, rules });
  const stringMode = form.values.stringMode === true;
  const labels = Object.fromEntries(type.fields.map(field => [fieldKey(field.key), field.label])) as Partial<Record<string, string>>;
  labels.name = t('connections.name');

  // Is this the first connection of its kind (it becomes the default whatever is ticked)?
  const [defaults, setDefaults] = useState<'loading' | 'none' | 'some'>('loading');
  useEffect(() => {
    let current = true;
    listConnectionChoices(api, { kind: type.kind }).then(
      list => { if (current) setDefaults(list.some(choice => choice.isDefault) ? 'some' : 'none'); },
      () => { if (current) setDefaults('some'); },
    );
    return () => { current = false; };
  }, [api, type.kind]);
  const isFirst = !editing && defaults === 'none';
  const isCurrentDefault = connection?.isDefault === true;

  const settings = (): ConnectionSettings => {
    const out: ConnectionSettings = {};
    const used = override && stringMode ? [override] : regular;
    for (const field of used) {
      const value = form.values[fieldKey(field.key)];
      if (field.type === 'secret') {
        if (value) out[field.key] = secretEditPayload(value as SecretEdit);
      } else if (field.type === 'boolean') {
        out[field.key] = value === true;
      } else if (!isBlank(value)) {
        out[field.key] = field.type === 'number' ? Number(String(value).trim()) : String(value).trim();
      }
    }
    // Back to separate fields: the stored string would still win, so it goes
    if (override && !stringMode && connection?.secrets[override.key]?.isSet && !(override.key in out)) out[override.key] = null;
    return out;
  };

  const [testing, setTesting] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string; details: string[]; values: Values } | null>(null);
  // A result belongs to the values it was run with: it goes away when anything changes
  const result = outcome && outcome.values === form.values ? outcome : null;

  const runTest = async () => {
    const tested = form.values;
    setTesting(true);
    setOutcome(null);
    try {
      const answer: ConnectionTestResult = await testConnection(api, { type: type.id, settings: settings(), ...(connection ? { name: connection.name } : {}) });
      const details = [answer.serverVersion ? t('connections.testVersion', { version: answer.serverVersion }) : '', answer.latencyMs !== undefined ? t('connections.testLatency', { ms: answer.latencyMs }) : ''].filter(Boolean);
      const fallback = answer.ok ? (answer.level === 'reachable' ? t('connections.testReachable') : t('connections.testOk')) : t('connections.testFailed');
      setOutcome({ ok: answer.ok, message: answer.message || fallback, details, values: tested });
    } catch (e) {
      setOutcome({ ok: false, message: `${t('connections.testFailed')}: ${errorText(e)}`, details: [], values: tested });
    } finally {
      setTesting(false);
    }
  };

  const save = async (v: Values) => {
    const body = settings();
    const description = typeof v.description === 'string' ? v.description.trim() : '';
    if (connection) {
      let saved = await updateConnection(api, connection.name, { description, settings: body, expectedVersion: connection.version });
      if (v.makeDefault === true && !isCurrentDefault) {
        await setDefaultConnection(api, connection.name);
        saved = { ...saved, isDefault: true };
      }
      onSaved(saved);
      return;
    }
    const created = await createConnection(api, {
      name: String(v.name).trim(), type: type.id, ...(description ? { description } : {}), settings: body, ...(v.makeDefault === true && !isFirst ? { default: true } : {}),
    });
    onSaved(created);
  };

  const pickType = (id: string) => {
    if (id !== type.id) onPickType(id, form.values);
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={title}
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={editing ? t('connections.save') : t('connections.create')}
      cancelLabel={t('secrets.cancel')}
    >
      {(
        <fieldset className="space-y-1">
          <legend className="text-xs text-muted">{t('connections.typeLegend')}</legend>
          <div role="radiogroup" aria-label={t('connections.typeLegend')} className="flex flex-wrap gap-2">
            {choices.map(choice => (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={choice.id === type.id}
                disabled={editing}
                onClick={() => pickType(choice.id)}
                title={choice.description}
                className={`flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default ${choice.id === type.id ? 'border-primary bg-primary/10 text-heading' : 'border-field-border bg-field text-text hover:bg-control-hover'}`}
              >
                <span aria-hidden className="inline-flex items-center justify-center w-6 h-6 rounded-md border text-[10px] font-semibold uppercase" style={tagStyle(choice.id)}>{choice.id.slice(0, 2)}</span>
                {choice.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <FormField form={form} name="name" label={t('connections.name')} hint={editing ? undefined : t('connections.nameHint')} required={!editing}>
        {props => <input {...props} type="text" value={String(props.value ?? '')} readOnly={editing} disabled={editing} autoComplete="off" spellCheck={false} autoFocus={!editing} className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="description" label={t('connections.description')}>
        {props => <input {...props} type="text" value={String(props.value ?? '')} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>

      {(stringMode && override ? [override] : regular).map(field => (
        <ConnectionFieldInput key={field.key} form={form} field={field} connection={connection} api={api} hint={field === override ? t('connections.connectionStringHint') : undefined} />
      ))}

      {override && (
        <button type="button" onClick={() => form.setValue('stringMode', !stringMode)} className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
          {stringMode ? t('connections.useFields') : t('connections.useConnectionString')}
        </button>
      )}

      <div className="text-xs space-y-1">
        <label className="flex items-center gap-2 text-text">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={isFirst || isCurrentDefault || form.values.makeDefault === true}
            disabled={isFirst || isCurrentDefault || (!editing && defaults === 'loading')}
            onChange={e => form.setValue('makeDefault', e.target.checked)}
          />
          {t('connections.defaultFor', { kind: type.kind })}
        </label>
        {(isFirst || isCurrentDefault) && <p className="text-subtle">{isFirst ? t('connections.defaultFirst') : t('connections.defaultCurrent')}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BUTTON_CLASS} onClick={runTest} disabled={testing || !form.valid || form.saving}>
          {testing ? t('connections.testing') : t('connections.test')}
        </button>
        <div role="status" aria-live="polite" className="text-xs min-w-0 break-words">
          {result && (
            <span className={result.ok ? 'text-success' : 'text-error'}>
              {result.ok ? '✓ ' : '✗ '}{result.message}
              {result.details.length > 0 && <span className="text-subtle"> · {result.details.join(' · ')}</span>}
            </span>
          )}
        </div>
      </div>
    </FormDialog>
  );
}

/** The input of one field, by the type the server declares. */
function ConnectionFieldInput({ form, field, connection, api, hint }: {
  form: FormState<Values>;
  field: ConnectionField;
  connection: Connection | undefined;
  api: KitApi;
  hint?: string;
}) {
  const name = fieldKey(field.key);
  const required = field.validation?.required === true;
  const description = hint ?? field.description;
  if (field.type === 'boolean') {
    return (
      <div className="text-xs space-y-1">
        <label className="flex items-center gap-2 text-text">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.values[name] === true} onChange={e => form.setValue(name, e.target.checked)} />
          {field.label}
        </label>
        {description && <p className="text-subtle">{description}</p>}
      </div>
    );
  }
  if (field.type === 'enum') {
    const options = (field.validation?.options ?? []).map(option => (typeof option === 'string' ? { value: option, label: option } : { value: option.value, label: option.label ?? option.value }));
    return <SelectField form={form} name={name as never} label={field.label} hint={description} required={required} options={options} />;
  }
  if (field.type === 'secret') {
    return (
      <FormField form={form} name={name} label={field.label} hint={description} required={required}>
        {props => (
          <SecretInput
            id={props.id}
            label={field.label}
            value={form.values[name] as SecretEdit | undefined}
            isSet={connection?.secrets[field.key]?.isSet === true}
            secretRef={connection?.secrets[field.key]?.secretRef}
            onChange={edit => form.setValue(name, edit)}
            invalid={props['aria-invalid']}
            allowReference
            clearable={!required}
            api={api}
          />
        )}
      </FormField>
    );
  }
  return (
    <FormField form={form} name={name} label={field.label} hint={description} required={required}>
      {props => (
        <input
          {...props}
          type="text"
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          value={String(props.value ?? '')}
          placeholder={field.placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-required={required || undefined}
          className={INPUT_CLASS}
        />
      )}
    </FormField>
  );
}
