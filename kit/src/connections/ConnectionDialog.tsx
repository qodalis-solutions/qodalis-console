import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import Modal from '../components/Modal';
import { FormDialog } from '../form/FormDialog';
import { FormField } from '../form/FormField';
import { SelectField } from '../form/SelectField';
import { Switch } from '../form/Switch';
import { Checkbox } from '../form/Checkbox';
import { INPUT_CLASS, BUTTON_CLASS } from '../form/styles';
import { useForm, type FormRules, type FormState } from '../form/useForm';
import type { FormError, Rule } from '../form/rules';
import { isBlank } from '../form/rules';
import { errorText, refusalText } from '../components/errorText';
import Spinner from '../components/Spinner';
import { useTranslations } from '../i18n/translations';
import { SecretInput, secretEditPayload, type SecretEdit } from '../secrets/SecretInput';
import {
  createConnection, listConnectionChoices, loadConnectionTypes, setDefaultConnection, testConnection, updateConnection, type KitApi,
} from './api';
import messages from './messages';
import { parseConnectionString } from './connectionString';
import { StepList } from './StepList';
import { TestResultPanel, type TestOutcome } from './TestResultPanel';
import { TypePicker } from './TypePicker';
import { TypeIcon, differsFromDefault, isAdvancedField, kindName, suggestName } from './typeCatalog';
import type { Connection, ConnectionChoice, ConnectionField, ConnectionSecretState, ConnectionSettings, ConnectionTestResult, ConnectionType } from './types';
import { UseConnection } from './UseConnection';
import { useCan, useKitApi } from './useKitApi';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const RESERVED_NAMES = ['none', 'default'];
/** The key of the field that overrides the others (spec 2.1). */
const OVERRIDE_KEY = 'connectionString';

type Values = Record<string, unknown>;

export const fieldKey = (key: string) => `f_${key}`;

/** The override field of a type: a connection string that, when set, replaces the other fields (never a required one). */
function overrideField(type: ConnectionType): ConnectionField | undefined {
  const field = type.fields.find(f => f.key === OVERRIDE_KEY && f.type === 'secret');
  return field && !field.validation?.required && type.fields.length > 1 ? field : undefined;
}

/** What a host's last step may use of the dialog while it is shown. */
export interface ConnectionThenControls {
  /** `submit` is running: the fields should not change. */
  saving: boolean;
}

/**
 * A last step the host owns, after the connection is chosen or created (a data source made from it, a plugin's setting,
 * a setup wizard's next page). The dialog adds a first step "Use a connection" and shows all steps by name; the host's
 * state should live in the host (the dialog calls `render` again whenever the step is shown, and Back keeps the host's
 * values only if the host does).
 */
export interface ConnectionDialogThen {
  /** The step's name, in the steps list and the heading. */
  title: string;
  /** The step's fields for the connection that was chosen or created. */
  render: (connection: ConnectionChoice, controls: ConnectionThenControls) => ReactNode;
  /** Finish is disabled while false (a function gets the connection the step is shown for). */
  isValid: boolean | ((connection: ConnectionChoice) => boolean);
  /** Said under the fields while the step is not valid: what is missing. */
  invalidReason?: string | ((connection: ConnectionChoice) => string | undefined);
  /** Something was typed: closing asks before discarding. */
  isDirty?: boolean;
  /** The label of the finishing button (default "Finish"). */
  finishLabel?: string;
  /**
   * What finishing does with the connection. The dialog closes when it returns or resolves; `false` keeps it open (the
   * step showed what is wrong itself); a throw keeps it open and shows the message.
   */
  submit: (connection: ConnectionChoice) => unknown | Promise<unknown>;
}

export interface ConnectionDialogProps {
  open?: boolean;
  /** Edits this connection (its type and name stay); without it a new one is created. */
  connection?: Connection;
  /** Only these types (ids) can be created. */
  types?: readonly string[];
  /** Only types of this kind can be created. */
  kind?: string;
  /** The heading of the dialog (default: "New connection" or "Edit <name>"). */
  title?: string;
  /** Whether the caller may create connections (default: holds `connections:write`). */
  allowCreate?: boolean;
  /** A last step of the host's: the dialog then starts with "Use a connection" and ends with it (see {@link ConnectionDialogThen}). */
  then?: ConnectionDialogThen;
  api?: KitApi;
  /** The server's answer after the save (with a `then` step: after a new connection was created, the dialog stays open). */
  onSaved: (connection: Connection) => void;
  onClose: () => void;
}

type Step = 'use' | 'type' | 'details' | 'then';

/**
 * Creates or edits a connection in two steps. Step 1 "What do you want to connect to?": the types as cards by group (skipped
 * when editing, and when only one type can be chosen). Step 2: the details the server describes for the type, with a field to
 * paste a connection string, "Use a connection string instead" where the type has the override, secret fields as
 * `SecretInput`, advanced fields collapsed, a Test button that works before saving and a result panel, and "Default <kind>
 * connection". The name can only be chosen when creating (and is suggested from the type and the database or host).
 * Closing with typed values asks first.
 */
export function ConnectionDialog({ open = true, connection, types: only, kind, title: heading, allowCreate, then, api, onSaved, onClose }: ConnectionDialogProps) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const canCreate = useCan('connections:write', allowCreate);
  const [all, setAll] = useState<ConnectionType[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | undefined>(connection?.type);
  const [step, setStep] = useState<Step | null>(connection ? 'details' : then ? null : 'type');
  // What was typed before the person went back to the types: fields with the same key keep it
  const [carry, setCarry] = useState<Values>({});
  const [carryTyped, setCarryTyped] = useState(false);
  const [asking, setAsking] = useState(false);
  // With a step of the host: the connections to use, the one chosen or created, whether a new one was made, the host's own state
  const [choices, setChoices] = useState<ConnectionChoice[] | null>(null);
  const [round, setRound] = useState(0);
  const [chosen, setChosen] = useState<ConnectionChoice | null>(null);
  const [created, setCreated] = useState(false);
  const title = heading ?? (connection ? t('connections.editTitle', { name: connection.name }) : t('connections.newTitle'));

  useEffect(() => {
    let current = true;
    loadConnectionTypes(client).then(
      list => { if (current) setAll(list); },
      e => { if (current) setError(errorText(e)); },
    );
    return () => { current = false; };
  }, [client]);

  const onlyKey = (only ?? []).join(',');
  useEffect(() => {
    if (!then) return;
    let current = true;
    listConnectionChoices(client, { kind, types: onlyKey ? onlyKey.split(',') : undefined }).then(
      list => {
        if (!current) return;
        setChoices(list);
        // The first answer decides where to start: the connections, or the types when there is none to use
        setStep(previous => previous ?? (list.length > 0 || !canCreate ? 'use' : 'type'));
      },
      e => { if (current) setError(errorText(e)); },
    );
    return () => { current = false; };
    // `then` is a new object at every render of the host: only its presence matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, kind, onlyKey, round, canCreate, !then]);

  const choosable = useMemo(
    () => (all ?? []).filter(type => (!only?.length || only.includes(type.id)) && (!kind || type.kind === kind)),
    [all, only, kind],
  );
  // Only one type to choose from: nothing to ask in step 1
  const single = !connection && choosable.length === 1 ? choosable[0] : undefined;
  const type = all?.find(candidate => candidate.id === (typeId ?? single?.id));
  const hasUse = !!then && (choices ? choices.length > 0 || !canCreate : false);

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

  /** The steps by name for the path the person is on: an existing connection, or a new one. */
  const stepList = (current: Step): ReactNode => {
    if (!then) return null;
    const newPath = created || current === 'type' || current === 'details';
    const list: { id: Step; label: string }[] = [];
    if (hasUse) list.push({ id: 'use', label: t('connections.stepUse') });
    if (newPath) {
      if (!single) list.push({ id: 'type', label: t('connections.stepType') });
      list.push({ id: 'details', label: t('connections.stepDetails') });
    }
    list.push({ id: 'then', label: then.title });
    return <StepList steps={list} current={current} />;
  };

  if (step === 'then' && then && chosen) {
    return (
      <>
        <ThenStep
          open={open}
          title={title}
          then={then}
          connection={chosen}
          steps={stepList('then')}
          canGoBack={hasUse || created}
          onBack={() => { if (created) setRound(n => n + 1); setStep('use'); }}
          onRequestClose={close}
          onDone={onClose}
        />
        {confirmDiscard}
      </>
    );
  }
  if (!all || (then && !connection && step === null) || step === 'use' || (step === 'type' && !single) || !type) {
    const picking = !!all && !error && step === 'type' && choosable.length > 0;
    const back = step === 'type' && hasUse ? <button type="button" className={BUTTON_CLASS} onClick={() => setStep('use')}>{t('connections.back')}</button> : null;
    return (
      <>
        <Modal
          open={open}
          title={title}
          onClose={() => close(carryTyped)}
          size={picking ? 'lg' : 'md'}
          actions={<>{back}<button type="button" className={BUTTON_CLASS} onClick={() => close(carryTyped)}>{t('secrets.cancel')}</button></>}
        >
          <div className="space-y-4">
            {step && stepList(step)}
            {error ? <p role="alert" className="text-xs text-error">{t('connections.typesError')} {error}</p>
              : step === 'use' && all && choices ? (
                <UseConnection
                  choices={choices}
                  types={all}
                  canCreate={canCreate && choosable.length > 0}
                  onPick={choice => { setChosen(choice); setCreated(false); setStep('then'); }}
                  onNew={() => setStep(single ? 'details' : 'type')}
                />
              )
              : all && choosable.length === 0 ? <p className="text-xs text-muted">{t('connections.noTypes')}</p>
              : picking ? <TypePicker types={choosable} onPick={id => { setTypeId(id); setStep('details'); }} />
              : <div className="flex justify-center py-6"><Spinner /></div>}
          </div>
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
        stepList={stepList('details')}
        onBack={then && hasUse ? () => setStep('use') : undefined}
        submitLabel={then ? t('connections.createContinue') : undefined}
        onChangeType={(values, typed) => { setCarry(values); setCarryTyped(typed); setStep('type'); }}
        onSaved={saved => {
          onSaved(saved);
          if (!then) { onClose(); return; }
          setChosen({ name: saved.name, type: saved.type, kind: saved.kind, description: saved.description, isDefault: saved.isDefault, lastTest: saved.lastTest });
          setCreated(true);
          setRound(n => n + 1);
          setStep('then');
        }}
        onRequestClose={close}
      />
      {confirmDiscard}
    </>
  );
}

/** The step of the host: its fields for the connection, Back, Cancel and Finish (disabled with the reason while invalid). */
function ThenStep({ open, title, then, connection, steps, canGoBack, onBack, onRequestClose, onDone }: {
  open: boolean;
  title: string;
  then: ConnectionDialogThen;
  connection: ConnectionChoice;
  steps: ReactNode;
  canGoBack: boolean;
  onBack: () => void;
  onRequestClose: (typed: boolean) => void;
  onDone: () => void;
}) {
  const { t } = useTranslations(messages);
  const formId = useId();
  const body = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reasonId = `${formId}-reason`;
  const valid = typeof then.isValid === 'function' ? then.isValid(connection) : then.isValid;
  const reason = typeof then.invalidReason === 'function' ? then.invalidReason(connection) : then.invalidReason;

  // Focus moves to the first field of the step
  useEffect(() => {
    const focus = () => body.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="combobox"]')?.focus();
    const timer = setTimeout(focus, 0);
    focus();
    return () => clearTimeout(timer);
  }, []);

  const finish = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const outcome = await then.submit(connection);
      if (outcome !== false) onDone();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      size="lg"
      onClose={() => onRequestClose(then.isDirty === true)}
      actions={
        <>
          {canGoBack && <button type="button" className={BUTTON_CLASS} disabled={saving} onClick={onBack}>{t('connections.back')}</button>}
          <button type="button" className={BUTTON_CLASS} onClick={() => onRequestClose(then.isDirty === true)}>{t('secrets.cancel')}</button>
          <button type="submit" form={formId} className={BUTTON_CLASS} disabled={!valid || saving} aria-describedby={!valid && reason ? reasonId : undefined}>
            {then.finishLabel ?? t('connections.finish')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {steps}
        <div ref={body}>
          <form id={formId} noValidate className="space-y-3" onSubmit={e => { e.preventDefault(); void finish(); }}>
            {then.render(connection, { saving })}
            {problem && <p role="alert" className="text-xs text-error break-words">{problem}</p>}
          </form>
        </div>
        {!valid && reason && <p id={reasonId} className="text-xs text-muted">{reason}</p>}
      </div>
    </Modal>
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
export function fieldProblem(field: ConnectionField, values: Values, secrets: Record<string, ConnectionSecretState> | undefined, reenter = false): FormError | null {
  const v = field.validation ?? {};
  const value = values[fieldKey(field.key)];
  if (field.type === 'secret') {
    const edit = value as SecretEdit | undefined;
    // After an address change the stored secret is no longer valid: it has to be entered again
    if (reenter && secrets?.[field.key]?.isSet) {
      const entered = edit?.kind === 'set' ? edit.value !== '' : edit?.kind === 'ref' ? edit.name !== '' : false;
      return entered ? null : { key: 'formRequired' };
    }
    const filled = edit ? (edit.kind === 'set' ? edit.value !== '' : edit.kind === 'ref' ? edit.name !== '' : false) : !!secrets?.[field.key]?.isSet;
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

/** The server's problems by field name of a failed request (400 `invalid`: `{ error, fields }`), or none. */
export function refusedFields(error: unknown): Record<string, string> {
  let body = (error as { body?: unknown } | null)?.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = undefined; }
  }
  const fields = (body as { fields?: unknown } | null | undefined)?.fields;
  if (!fields || typeof fields !== 'object') return {};
  return Object.fromEntries(Object.entries(fields as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
}

/** Whether a field that decides where the connection goes (`endpoint: true`) holds another value than the stored one. */
export function addressChanged(fields: readonly ConnectionField[], values: Values, stored: Values): boolean {
  return fields.some(field => field.endpoint === true && field.type !== 'secret'
    && String(values[fieldKey(field.key)] ?? '').trim() !== String(stored[fieldKey(field.key)] ?? '').trim());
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

function ConnectionForm({ open, title, type, connection, carry, carryTyped, canChangeType, api, stepList, onBack, submitLabel, onChangeType, onSaved, onRequestClose }: {
  open: boolean;
  title: string;
  type: ConnectionType;
  connection: Connection | undefined;
  carry: Values;
  /** Something was typed before the person went back to step 1. */
  carryTyped: boolean;
  canChangeType: boolean;
  api: KitApi;
  /** The steps of a dialog with a step of the host's (shown above the form). */
  stepList?: ReactNode;
  /** Goes back to the step before when the form is not reached from the types. */
  onBack?: () => void;
  submitLabel?: string;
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
      if (field === override) return fieldProblem({ ...field, validation: { ...field.validation, required: true } }, values, connection?.secrets);
      return fieldProblem(field, values, connection?.secrets, editing && addressChanged(regular, values, pristine));
    }) as Rule<unknown, Values>;
  }
  const form = useForm<Values>({ initial, rules });
  // With the steps of a dialog with a step of the host's, the way back is a button: to the types, else to what came before
  const back = stepList && !editing ? (canChangeType ? () => onChangeType({ ...form.values, nameEdited: nameEdited.current }, typed) : onBack) : undefined;
  const stringMode = form.values.stringMode === true;
  // A saved connection whose address changed asks for its stored secrets again (the server refuses them otherwise)
  const reenter = editing && !stringMode && addressChanged(regular, form.values, pristine);
  const wasReenter = useRef(false);
  useEffect(() => {
    // Back to the stored address: back to "keep what is stored"
    if (wasReenter.current && !reenter) {
      for (const field of regular) if (field.type === 'secret') form.setValue(fieldKey(field.key), pristine[fieldKey(field.key)]);
    }
    wasReenter.current = reenter;
    // `form` changes every render; the flag decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reenter]);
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
      const refused = placeRefusals(e);
      setOutcome({ result: { ok: false, message: `${t('connections.testFailed')}: ${refusalText(errorText(e), refusedFields(e), refused)}` }, values: tested });
    } finally {
      setTesting(false);
    }
  };

  /** Shows the refused fields that have an input under it; returns their names. */
  const placeRefusals = (e: unknown): string[] => {
    const shown = Object.entries(refusedFields(e)).filter(([name]) => type.fields.some(f => f.key === name));
    for (const [name, message] of shown) form.setServerError(fieldKey(name), message);
    return shown.map(([name]) => name);
  };
  /**
   * A refusal of a save: the fields with an input under them are shown there. Returns what the dialog must show as its own message (the error
   * itself, or one that adds the fields without an input), or undefined when every refused field is shown under its input.
   */
  const refuse = (e: unknown): unknown => {
    const placed = placeRefusals(e);
    const text = refusalText(errorText(e), refusedFields(e), placed);
    if (text === errorText(e)) return placed.length ? undefined : e;
    return new Error(text);
  };

  const save = async (v: Values) => {
    const body = settings();
    const description = typeof v.description === 'string' ? v.description.trim() : '';
    if (connection) {
      let saved: Connection;
      try {
        saved = await updateConnection(api, connection.name, { description, settings: body, expectedVersion: connection.version });
      } catch (e) {
        // The server names the fields it refused (a secret to enter again after an address change): show them under the fields
        const left = refuse(e);
        if (left === undefined) return;
        throw left;
      }
      if (v.makeDefault === true && !isCurrentDefault) {
        await setDefaultConnection(api, connection.name);
        saved = { ...saved, isDefault: true };
      }
      onSaved(saved);
      return;
    }
    let created: Connection;
    try {
      created = await createConnection(api, {
        name: String(v.name).trim(), type: type.id, ...(description ? { description } : {}), settings: body, ...(v.makeDefault === true && !isFirst ? { default: true } : {}),
      });
    } catch (e) {
      const left = refuse(e);
      if (left === undefined) return;
      throw left;
    }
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
    <ConnectionFieldInput key={field.key} form={form} field={field} secrets={connection?.secrets} reenter={reenter} api={api} hint={field === override ? t('connections.connectionStringHint') : undefined} />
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
      submitLabel={submitLabel ?? (editing ? t('connections.save') : t('connections.create'))}
      leading={back && <button type="button" className={BUTTON_CLASS} onClick={back}>{t('connections.back')}</button>}
      cancelLabel={t('secrets.cancel')}
    >
      {stepList}
      <div className="flex items-center gap-2">
        <span className="text-primary"><TypeIcon type={type} /></span>
        <h3 className="text-sm font-semibold text-heading flex-1 min-w-0 truncate">{type.title}</h3>
        {canChangeType && !stepList && (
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
        <Checkbox
          checked={isFirst || isCurrentDefault || form.values.makeDefault === true}
          disabled={isFirst || isCurrentDefault || (!editing && defaults === 'loading')}
          onChange={on => form.setValue('makeDefault', on)}
          label={t('connections.defaultFor', { kind: kindName(type.kind) })}
        />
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
export function ConnectionFieldInput({ form, field, secrets, api, hint, reenter = false }: {
  form: FormState<Values>;
  field: ConnectionField;
  /** What is stored of the secret fields (whether each is set, and the shared secret it points at). */
  secrets: Record<string, ConnectionSecretState> | undefined;
  api: KitApi;
  hint?: string;
  /** The address changed: a stored secret has to be entered again (required, with a hint, nothing kept). */
  reenter?: boolean;
}) {
  const { t } = useTranslations(messages);
  const name = fieldKey(field.key);
  const required = field.validation?.required === true;
  const description = hint ?? field.description;
  if (field.type === 'boolean') {
    return (
      <div className="text-xs space-y-1">
        <Switch checked={form.values[name] === true} onChange={on => form.setValue(name, on)} label={field.label} />
        {description && <p className="text-subtle">{description}</p>}
      </div>
    );
  }
  if (field.type === 'enum') {
    const options = (field.validation?.options ?? []).map(option => (typeof option === 'string' ? { value: option, label: option } : { value: option.value, label: option.label ?? option.value }));
    return <SelectField form={form} name={name as never} label={field.label} hint={description} required={required} options={options} />;
  }
  if (field.type === 'secret') {
    const again = reenter && secrets?.[field.key]?.isSet === true;
    const current = form.values[name] as SecretEdit | undefined;
    return (
      <FormField form={form} name={name} label={field.label} hint={again ? t('connections.reenterHint') : description} required={required || again}>
        {props => (
          <SecretInput
            id={props.id}
            label={field.label}
            value={again ? (current?.kind === 'clear' ? undefined : current) ?? { kind: 'set', value: '' } : current}
            isSet={!again && secrets?.[field.key]?.isSet === true}
            secretRef={again ? undefined : secrets?.[field.key]?.secretRef}
            onChange={edit => form.setValue(name, edit)}
            invalid={props['aria-invalid']}
            allowReference
            clearable={!required && !again}
            api={api}
          />
        )}
      </FormField>
    );
  }
  if (field.editor === 'textarea') {
    return (
      <FormField form={form} name={name} label={field.label} hint={description} required={required}>
        {props => (
          <textarea {...props} value={String(props.value ?? '')} placeholder={field.placeholder} rows={4} autoComplete="off" spellCheck={false} aria-required={required || undefined} className={`${INPUT_CLASS} font-mono`} />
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
