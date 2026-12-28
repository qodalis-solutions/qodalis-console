import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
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
import { useTranslations } from '../i18n/translations';
import { SecretInput, secretEditPayload, type SecretEdit } from '../secrets/SecretInput';
import {
  createConnection, listConnectionChoices, loadConnectionTypes, setDefaultConnection, testConnection, updateConnection, type KitApi,
} from './api';
import messages from './messages';
import { parseConnectionString } from './connectionString';
import { TestResultPanel, type TestOutcome } from './TestResultPanel';
import { TypePicker } from './TypePicker';
import { TypeIcon, differsFromDefault, isAdvancedField, kindName, suggestName } from './typeCatalog';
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
 * Creates or edits a connection in two steps. Step 1 "What do you want to connect to?": the types as cards by group (skipped
 * when editing, and when only one type can be chosen). Step 2: the details the server describes for the type, with a field to
 * paste a connection string, "Use a connection string instead" where the type has the override, secret fields as
 * `SecretInput`, advanced fields collapsed, a Test button that works before saving and a result panel, and "Default <kind>
 * connection". The name can only be chosen when creating (and is suggested from the type and the database or host).
 * Closing with typed values asks first.
 */
export function ConnectionDialog({ open = true, connection, types: only, kind, api, onSaved, onClose }: ConnectionDialogProps) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const [all, setAll] = useState<ConnectionType[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | undefined>(connection?.type);
  const [step, setStep] = useState<'type' | 'details'>(connection ? 'details' : 'type');
  // What was typed before the person went back to the types: fields with the same key keep it
  const [carry, setCarry] = useState<Values>({});
  const [carryTyped, setCarryTyped] = useState(false);
  const [asking, setAsking] = useState(false);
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
  // Only one type to choose from: nothing to ask in step 1
  const single = !connection && choosable.length === 1 ? choosable[0] : undefined;
  const type = all?.find(candidate => candidate.id === (typeId ?? single?.id));

  /** Closing asks first when something was typed. `typed` is what the form on screen knows. */
  const close = (typed: boolean) => (typed ? setAsking(true) : onClose());
  const confirmDiscard = asking && (
    <Modal
      open
      size="sm"
      title={t('connections.discardTitle')}
      onClose={() => setAsking(false)}
      actions={
        <>
          <button type="button" className={BUTTON_CLASS} onClick={() => setAsking(false)}>{t('connections.keepEditing')}</button>
          <button type="button" className={BUTTON_CLASS} onClick={onClose}>{t('connections.discard')}</button>
        </>
      }
    >
      <p className="text-sm text-text">{t('connections.discardMessage')}</p>
    </Modal>
  );

  if (!all || (step === 'type' && !single) || !type) {
    const picking = all && step === 'type' && choosable.length > 0;
    return (
      <>
        <Modal open={open} title={title} onClose={() => close(carryTyped)} size={picking ? 'lg' : 'md'} actions={<button type="button" className={BUTTON_CLASS} onClick={() => close(carryTyped)}>{t('secrets.cancel')}</button>}>
          {error ? <p role="alert" className="text-xs text-error">{t('connections.typesError')} {error}</p>
            : all && choosable.length === 0 ? <p className="text-xs text-muted">{t('connections.noTypes')}</p>
            : picking ? <TypePicker types={choosable} onPick={id => { setTypeId(id); setStep('details'); }} />
            : <div className="flex justify-center py-6"><Spinner /></div>}
        </Modal>
        {confirmDiscard}
      </>
    );
  }
  return (
    <>
      <ConnectionForm
        key={type.id}
        open={open}
        title={title}
        type={type}
        connection={connection}
        carry={carry}
        carryTyped={carryTyped}
        canChangeType={!connection && !single}
        api={client}
        onChangeType={(values, typed) => { setCarry(values); setCarryTyped(typed); setStep('type'); }}
        onSaved={saved => { onSaved(saved); onClose(); }}
        onRequestClose={close}
      />
      {confirmDiscard}
    </>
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

/** The form's values before anything was typed (what the dialog starts from, without what step 1 carried over). */
function startingValues(type: ConnectionType, connection: Connection | undefined, carry: Values): Values {
  const override = overrideField(type);
  const values: Values = {
    name: connection?.name ?? (carry.nameEdited === true ? (carry.name as string | undefined) : undefined) ?? '',
    description: connection?.description ?? (carry.description as string | undefined) ?? '',
    makeDefault: (carry.makeDefault as boolean | undefined) ?? false,
    stringMode: connection ? !!(override && connection.secrets[override.key]?.isSet) : (carry.stringMode as boolean | undefined) ?? false,
  };
  for (const field of type.fields) values[fieldKey(field.key)] = initialFieldValue(field, connection, carry);
  return values;
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function ConnectionForm({ open, title, type, connection, carry, carryTyped, canChangeType, api, onChangeType, onSaved, onRequestClose }: {
  open: boolean;
  title: string;
  type: ConnectionType;
  connection: Connection | undefined;
  carry: Values;
  /** Something was typed before the person went back to step 1. */
  carryTyped: boolean;
  canChangeType: boolean;
  api: KitApi;
  onChangeType: (values: Values, typed: boolean) => void;
  onSaved: (connection: Connection) => void;
  /** Closing: `typed` says whether values would be lost (the dialog asks first). */
  onRequestClose: (typed: boolean) => void;
}) {
  const { t } = useTranslations(messages);
  const editing = connection !== undefined;
  const override = overrideField(type);
  const regular = type.fields.filter(field => field !== override);
  const main = regular.filter(field => !isAdvancedField(field));
  const advancedFields = regular.filter(isAdvancedField);
  const named = (key: string) => regular.find(field => field.key.toLowerCase() === key);

  const initial = useMemo(() => startingValues(type, connection, carry),
    // The form starts once per type (the component is keyed by it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);
  const pristine = useMemo(() => startingValues(type, connection, {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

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
  // Something typed that would be lost: any value that is not where the form started
  const typed = carryTyped || Object.keys(pristine).some(key => !sameValue(form.values[key], pristine[key]));

  // The name: suggested from the type and the database, file or host, until the person types one
  const nameEdited = useRef(editing || carry.nameEdited === true);
  const valueOf = (key: string) => {
    const field = named(key);
    const value = field ? form.values[fieldKey(field.key)] : undefined;
    return typeof value === 'string' ? value : undefined;
  };
  const suggestion = editing ? '' : suggestName(type, { database: valueOf('database') ?? valueOf('db'), file: valueOf('file') ?? valueOf('path'), host: valueOf('host') });
  const suggestionRef = useRef('');
  useEffect(() => {
    if (suggestionRef.current === suggestion) return;
    suggestionRef.current = suggestion;
    if (!nameEdited.current) form.setValue('name', suggestion);
    // `form` changes every render; the suggestion decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion]);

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
  const [outcome, setOutcome] = useState<{ result: TestOutcome; values: Values } | null>(null);
  // A result belongs to the values it was run with: it goes away when anything changes
  const result = outcome && outcome.values === form.values ? outcome.result : null;

  const runTest = async () => {
    const tested = form.values;
    setTesting(true);
    setOutcome(null);
    try {
      const answer: ConnectionTestResult = await testConnection(api, { type: type.id, settings: settings(), ...(connection ? { name: connection.name } : {}) });
      const reachable = answer.ok && answer.level === 'reachable';
      const fallback = answer.ok ? (reachable ? t('connections.testReachable') : t('connections.testOk')) : t('connections.testFailed');
      setOutcome({ result: { ok: answer.ok, reachable, message: answer.message || fallback, serverVersion: answer.serverVersion, latencyMs: answer.latencyMs }, values: tested });
    } catch (e) {
      setOutcome({ result: { ok: false, message: `${t('connections.testFailed')}: ${errorText(e)}` }, values: tested });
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

  // Paste a connection string: read here, never logged, never sent
  const [pasted, setPasted] = useState('');
  const [pasteResult, setPasteResult] = useState<string | null>(null);
  const fill = (text: string) => {
    if (text.trim() === '') return;
    const parsed = parseConnectionString(type, text);
    setPasted('');
    if (!parsed) {
      if (override) {
        form.setValues({ stringMode: true, [fieldKey(override.key)]: { kind: 'set', value: text.trim() } satisfies SecretEdit });
        setPasteResult(t('connections.pasteFailedKept', { type: type.title }));
      } else {
        setPasteResult(t('connections.pasteFailed', { type: type.title }));
      }
      return;
    }
    const patch: Values = { stringMode: false };
    for (const [key, value] of Object.entries(parsed.values)) {
      const field = regular.find(candidate => candidate.key === key);
      if (field) patch[fieldKey(key)] = field.type === 'boolean' ? value === true : String(value);
    }
    if (parsed.password !== undefined) {
      const secret = regular.find(field => field.type === 'secret' && field.key.toLowerCase() === 'password');
      if (secret) patch[fieldKey(secret.key)] = { kind: 'set', value: parsed.password } satisfies SecretEdit;
    }
    form.setValues(patch);
    const names = parsed.filled.map(key => regular.find(field => field.key === key)?.label ?? key);
    setPasteResult([t('connections.pasteFilled', { fields: names.join(', ') }), parsed.notes.includes('hosts') ? t('connections.pasteHosts') : ''].filter(Boolean).join(' '));
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!text.trim()) return;
    e.preventDefault();
    fill(text);
  };

  // Advanced: closed unless one of its values is not the default (or one is wrong)
  const advancedChanged = advancedFields.some(field => differsFromDefault(field, form.values[fieldKey(field.key)]));
  const advancedWrong = advancedFields.some(field => form.visibleError(fieldKey(field.key)) !== undefined);
  const [advancedOpen, setAdvancedOpen] = useState(advancedChanged);
  useEffect(() => {
    if (advancedChanged || advancedWrong) setAdvancedOpen(true);
  }, [advancedChanged, advancedWrong]);

  // Focus moves to the first field of the step
  const pasteRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => pasteRef.current?.focus(), 0);
    pasteRef.current?.focus();
    return () => clearTimeout(timer);
  }, []);

  const nameField = (
    <FormField form={form} name="name" label={t('connections.name')} hint={editing ? undefined : t('connections.nameHint')} required={!editing}>
      {props => (
        <input
          {...props}
          type="text"
          value={String(props.value ?? '')}
          readOnly={editing}
          disabled={editing}
          autoComplete="off"
          spellCheck={false}
          onChange={e => {
            nameEdited.current = e.target.value !== '';
            props.onChange(e);
          }}
          className={INPUT_CLASS}
        />
      )}
    </FormField>
  );
  const input = (field: ConnectionField) => (
    <ConnectionFieldInput key={field.key} form={form} field={field} connection={connection} api={api} hint={field === override ? t('connections.connectionStringHint') : undefined} />
  );
  const hostField = named('host');
  const portField = named('port');
  const userField = named('username') ?? named('user');
  const passwordField = regular.find(field => field.type === 'secret' && field.key.toLowerCase() === 'password');
  const credentials = [userField, passwordField].filter((field): field is ConnectionField => !!field);
  const rowFields = hostField && portField ? [hostField, portField] : [];
  const rest = main.filter(field => !rowFields.includes(field) && !credentials.includes(field));

  return (
    <FormDialog
      open={open}
      onClose={() => onRequestClose(typed)}
      title={title}
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={editing ? t('connections.save') : t('connections.create')}
      cancelLabel={t('secrets.cancel')}
    >
      <div className="flex items-center gap-2">
        <span className="text-primary"><TypeIcon type={type} /></span>
        <h3 className="text-sm font-semibold text-heading flex-1 min-w-0 truncate">{type.title}</h3>
        {canChangeType && (
          <button type="button" onClick={() => onChangeType({ ...form.values, nameEdited: nameEdited.current }, typed)} className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
            {t('connections.changeType')}
          </button>
        )}
      </div>

      <div className="text-xs space-y-1">
        <label htmlFor={`${form.formId}-paste`} className="block text-muted">{t('connections.pasteLabel')}</label>
        <div className="flex gap-2">
          <input
            id={`${form.formId}-paste`}
            ref={pasteRef}
            type="text"
            value={pasted}
            onChange={e => setPasted(e.target.value)}
            onPaste={onPaste}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                fill(pasted);
              }
            }}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${form.formId}-paste-hint`}
            className={INPUT_CLASS}
          />
          <button type="button" className={BUTTON_CLASS} disabled={pasted.trim() === ''} onClick={() => fill(pasted)}>{t('connections.pasteFill')}</button>
        </div>
        <p id={`${form.formId}-paste-hint`} className="text-subtle">{t('connections.pasteHint')}</p>
        <div role="status" aria-live="polite">
          {pasteResult && <p data-testid="paste-result" className="text-info">{pasteResult}</p>}
        </div>
      </div>

      {nameField}
      <FormField form={form} name="description" label={t('connections.description')}>
        {props => <input {...props} type="text" value={String(props.value ?? '')} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>

      {stringMode && override ? input(override) : (
        <>
          {rowFields.length === 2 && (
            <div data-row="host-port" className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
              {rowFields.map(input)}
            </div>
          )}
          {rest.map(input)}
          {credentials.length > 0 && (
            <div role="group" aria-label={t('connections.credentials')} className="space-y-3 rounded-lg border border-border p-3">
              <p aria-hidden className="text-[11px] uppercase tracking-wide text-subtle">{t('connections.credentials')}</p>
              {credentials.map(input)}
            </div>
          )}
          {advancedFields.length > 0 && (
            <div className="space-y-3">
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen(open => !open)}
                className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                <span aria-hidden>{advancedOpen ? '▾ ' : '▸ '}</span>{t('connections.advanced')}
              </button>
              {advancedOpen && <div className="space-y-3">{advancedFields.map(input)}</div>}
            </div>
          )}
        </>
      )}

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
          {t('connections.defaultFor', { kind: kindName(type.kind) })}
        </label>
        {(isFirst || isCurrentDefault) && <p className="text-subtle">{isFirst ? t('connections.defaultFirst') : t('connections.defaultCurrent')}</p>}
      </div>

      <div className="space-y-2">
        <button type="button" className={BUTTON_CLASS} onClick={runTest} disabled={testing || !form.valid || form.saving}>
          {testing ? t('connections.testing') : t('connections.test')}
        </button>
        <div role="status" aria-live="polite">
          {result && <TestResultPanel outcome={result} />}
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
