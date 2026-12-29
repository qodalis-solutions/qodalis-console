import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CodeEditor, FormField, Modal, SubmitButton, getSecret, integer, putSecret, useForm, Checkbox } from '@qodalis/console-kit';
import type { FormRules, Rule, SecretFolder, SecretSummary, SecretType, SecretWrite } from '@qodalis/console-kit';
import { SECRET_TYPES } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n, type MessageKey } from '../../../i18n';
import { Generator } from './Generator';
import { MAX_PAIRS, keyProblem, mergeParsed, newRow, parseEnvLines, type PairRow } from './pairs';
import { MAX_SEGMENTS, folderOf, joinPath, leafOf, routeWordOf, validateSecretPath, type PathProblem } from './secretName';
import { SecretTypeIcon, TYPE_KEYS } from './typeCatalog';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError, type VaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const INPUT = 'w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error aria-[invalid=true]:focus:ring-error';
const MONO_AREA = `${INPUT} font-mono text-xs`;

/** Limits of the sealed value, in bytes (spec 1b.1). */
const MAX_TEXT_BYTES = 65536;
const MAX_FILE_BYTES = 262144;
const CERT_PEM = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/;
const KEY_PEM = /-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]+?-----END ([A-Z0-9 ]+ )?PRIVATE KEY-----/;
const bytes = (text: string) => new TextEncoder().encode(text).length;

type Step = 'type' | 'value' | 'details';

type Values = {
  type: SecretType;
  text: string; username: string; password: string; url: string; notes: string;
  pairs: PairRow[]; json: string;
  certificate: string; privateKey: string; chain: string; passphrase: string;
  fileName: string; contentType: string; content: string; fileSize: number;
  /** Editing: the stored fields the person chose to replace. */
  replaced: Record<string, boolean>;
  name: string; folder: string; description: string; expiresAt: string; rotateEvery: string; onExpiry: 'warn' | 'block'; comment: string;
  /** With environments: the value is written for the chosen environment, not as the base value. */
  override: boolean;
};

/** What the wizard knows about the secret it edits. */
export type EditableSecret = Omit<SecretSummary, 'usedBy'> & { name: string };

const dateOf = (iso?: string) => (iso ? iso.slice(0, 10) : '');

function initialValues(existing: EditableSecret | undefined, folder: string, environment?: string): Values {
  const type = existing?.type ?? 'text';
  return {
    type,
    text: '', username: '', password: '', url: '', notes: '',
    pairs: existing && type === 'keyvalue' ? (existing.fields ?? []).map(key => newRow({ key, existing: true })) : [newRow()],
    json: '',
    certificate: '', privateKey: '', chain: '', passphrase: '',
    fileName: '', contentType: '', content: '', fileSize: 0,
    replaced: {},
    name: existing ? leafOf(existing.name) : '', folder: existing ? folderOf(existing.name) : folder,
    description: existing?.description ?? '', expiresAt: dateOf(existing?.expiresAt), rotateEvery: existing?.rotateEveryDays ? String(existing.rotateEveryDays) : '',
    onExpiry: existing?.onExpiry ?? 'warn', comment: '',
    override: Boolean(existing && environment && existing.environment === environment),
  };
}

const VALUE_FIELDS: Record<SecretType, (keyof Values)[]> = {
  text: ['text'], login: ['username', 'password', 'url', 'notes'], keyvalue: ['pairs'], json: ['json'],
  certificate: ['certificate', 'privateKey', 'chain', 'passphrase'], file: ['content', 'fileName'],
};
const DETAIL_FIELDS: (keyof Values)[] = ['name', 'folder', 'description', 'expiresAt', 'rotateEvery', 'onExpiry', 'comment', 'override'];

export interface SecretWizardProps {
  /** The secret to edit: its type stays, its values are never shown. Without it a new one is created. */
  existing?: EditableSecret;
  folders: readonly SecretFolder[];
  /** The environment being looked at, when the server has environments: offers "override for this environment" when editing (a new secret is a base value: an environment's value needs the base first). */
  environment?: string;
  /** The folder a new secret starts in. */
  defaultFolder?: string;
  onSaved: (saved: SecretSummary) => void;
  onClose: () => void;
  /** After "Reload" on a version conflict: load what is stored now. */
  onReload?: () => void;
}

/**
 * The new-secret and edit dialog (spec 1b.10): step 1 the type as cards (not when editing), step 2 the type's form (a generator
 * for text and passwords, rows for key/value with "Paste KEY=value lines", a JSON editor that validates as you type, PEM for a
 * certificate, a file up to 256 KB), step 3 the path (folder and name), description, expiry, rotation and what happens on expiry.
 * Editing never shows a stored value: each field says "Unchanged" with Replace. Errors show once a field was touched.
 */
export function SecretWizard({ existing, folders, environment, defaultFolder = '', onSaved, onClose, onReload }: SecretWizardProps) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const editing = existing !== undefined;
  const [step, setStep] = useState<Step>(editing ? 'value' : 'type');
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<{ error: VaultError; extra: Record<string, string> } | null>(null);
  const initial = useMemo(() => initialValues(existing, defaultFolder, environment),
    // The form starts once
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  const needs = (v: Values, field: string) => !editing || v.replaced[field] === true;
  const pathMessage = (why: PathProblem, path = ''): string => {
    switch (why) {
      case 'reserved': return t('vault.pathReserved');
      case 'routeWord': return t('vault.pathRouteWord', { word: routeWordOf(path) ?? path.split('/')[0] });
      case 'segments': return t('vault.pathSegments', { count: MAX_SEGMENTS });
      case 'length': return t('vault.pathLength');
      case 'segmentLength': return t('vault.pathSegmentLength');
      case 'emptySegment': return t('vault.pathEmptySegment');
      default: return t('vault.pathChars');
    }
  };

  const rules: FormRules<Values> = {
    text: ((v, all) => (all.type !== 'text' || !needs(all, 'text') ? null : v.trim() === '' ? { key: 'formRequired' } : bytes(v) > MAX_TEXT_BYTES ? t('vault.tooLarge', { size: '64 KB' }) : null)) as Rule<string, Values>,
    password: ((v, all) => (all.type !== 'login' || !needs(all, 'password') ? null : v === '' ? { key: 'formRequired' } : null)) as Rule<string, Values>,
    pairs: ((rows, all) => {
      if (all.type !== 'keyvalue') return null;
      const live = rows.filter(row => !row.removed && (row.existing || row.key.trim() !== '' || row.value !== ''));
      if (live.length === 0 && !rows.some(row => row.removed)) return { key: 'formRequired' };
      if (live.length > MAX_PAIRS) return t('vault.tooManyPairs', { count: MAX_PAIRS });
      if (live.some(row => keyProblem(row, live))) return t('vault.pairsInvalid');
      return null;
    }) as Rule<PairRow[], Values>,
    json: ((v, all) => {
      if (all.type !== 'json' || !needs(all, 'json')) return null;
      if (v.trim() === '') return { key: 'formRequired' };
      try { JSON.parse(v); } catch (e) { return t('vault.jsonInvalid', { message: e instanceof Error ? e.message : '' }); }
      return bytes(v) > MAX_TEXT_BYTES ? t('vault.tooLarge', { size: '64 KB' }) : null;
    }) as Rule<string, Values>,
    certificate: ((v, all) => (all.type !== 'certificate' || !needs(all, 'certificate') ? null : v.trim() === '' ? { key: 'formRequired' } : CERT_PEM.test(v) ? null : t('vault.pemCertificate'))) as Rule<string, Values>,
    privateKey: ((v, all) => (all.type !== 'certificate' || !needs(all, 'privateKey') || v.trim() === '' || KEY_PEM.test(v) ? null : t('vault.pemKey'))) as Rule<string, Values>,
    chain: ((v, all) => (all.type !== 'certificate' || !needs(all, 'chain') || v.trim() === '' || CERT_PEM.test(v) ? null : t('vault.pemChain'))) as Rule<string, Values>,
    content: ((v, all) => (all.type !== 'file' || !needs(all, 'content') ? null : v === '' ? { key: 'formRequired' } : null)) as Rule<string, Values>,
    name: ((v, all) => {
      if (editing) return null;
      const leaf = v.trim();
      if (leaf === '') return { key: 'formRequired' };
      if (leaf.includes('/')) return t('vault.nameSlash');
      // The words of the routes count for the whole path: `import` is a name in a folder, and no name at the top level
      const why = validateSecretPath(leaf, all.folder.trim() === '' ? 'secret' : 'existing');
      return why ? pathMessage(why, leaf) : null;
    }) as Rule<string, Values>,
    folder: ((v, all) => {
      if (editing || v.trim() === '') return null;
      const path = joinPath(v, all.name.trim().replace(/\//g, '') || 'x');
      const why = validateSecretPath(path);
      return why ? pathMessage(why, path) : null;
    }) as Rule<string, Values>,
    rotateEvery: integer<Values>({ min: 1, max: 3650 }) as Rule<string, Values>,
  };
  const form = useForm<Values>({ initial, rules });
  const values = form.values;
  const type = values.type;
  const fullPath = editing ? existing!.name : joinPath(values.folder, values.name);

  const fileProblem = type === 'file' && values.fileSize > MAX_FILE_BYTES;
  const stepNames = step === 'value' ? VALUE_FIELDS[type] : step === 'details' ? DETAIL_FIELDS : [];
  const stepValid = stepNames.every(name => form.errors[name] === undefined) && !(step === 'value' && fileProblem);
  const typed = (Object.keys(initial) as (keyof Values)[]).some(name => name !== 'type' && JSON.stringify(values[name]) !== JSON.stringify(initial[name]));

  const close = () => (typed ? setAsking(true) : onClose());
  const next = () => {
    for (const name of stepNames) form.touch(name);
    if (stepValid) setStep(step === 'value' ? 'details' : 'value');
  };

  const buildBody = (): SecretWrite => {
    const body: SecretWrite = {};
    const fields: Record<string, unknown> = {};
    const set = (name: string, value: unknown) => { fields[name] = value; };
    switch (type) {
      case 'text':
        if (needs(values, 'text')) body.value = values.text;
        break;
      case 'login':
        for (const name of ['username', 'password', 'url', 'notes'] as const) {
          if (!needs(values, name)) continue;
          if (values[name] !== '') set(name, values[name]);
          else if (editing) set(name, null);
        }
        break;
      case 'keyvalue':
        for (const row of values.pairs) {
          if (row.existing) {
            if (row.removed) set(row.key, null);
            else if (row.replace) set(row.key, row.value);
          } else if (row.key.trim() !== '') set(row.key.trim(), row.value);
        }
        break;
      case 'json':
        if (needs(values, 'json')) set('$', JSON.parse(values.json));
        break;
      case 'certificate':
        for (const name of ['certificate', 'privateKey', 'chain', 'passphrase'] as const) {
          if (!needs(values, name)) continue;
          const text = name === 'passphrase' ? values[name] : values[name].trim();
          if (text !== '') set(name, text);
          else if (editing) set(name, null);
        }
        break;
      case 'file':
        if (needs(values, 'content')) {
          set('content', values.content);
          set('fileName', values.fileName);
          set('contentType', values.contentType || 'application/octet-stream');
        }
        break;
    }
    if (Object.keys(fields).length) body.fields = fields;
    if (!editing) body.type = type;

    const description = values.description.trim();
    if (description !== (existing?.description ?? '')) body.description = description;
    const expires = values.expiresAt ? `${values.expiresAt}T00:00:00.000Z` : null;
    if (dateOf(existing?.expiresAt) !== values.expiresAt) { if (expires || editing) body.expiresAt = expires; }
    const every = values.rotateEvery.trim() === '' ? null : Number(values.rotateEvery);
    if ((existing?.rotateEveryDays ?? null) !== every) { if (every !== null || editing) body.rotateEveryDays = every; }
    if (values.onExpiry !== (existing?.onExpiry ?? 'warn')) body.onExpiry = values.onExpiry;
    if (editing) {
      if (values.comment.trim()) body.comment = values.comment.trim();
    }
    return body;
  };

  /**
   * The version of the record this save writes, which the server compares with the stored one (0: it must not exist yet): the environment's
   * own record is the one on screen only when the secret has a value of its own there; the base on screen is the base's, also as the fallback.
   */
  const versionToWrite = async (target: string | undefined): Promise<number | undefined> => {
    if (existing!.version === undefined) return undefined;
    const onScreen = existing!.environment;
    if (target !== undefined) return onScreen === target ? existing!.version : 0;
    if (onScreen === undefined) return existing!.version;
    try {
      return (await getSecret(consoleKitApi, fullPath)).version;
    } catch {
      return undefined;
    }
  };

  const save = async () => {
    setProblem(null);
    try {
      const target = environment && values.override ? environment : undefined;
      const body = buildBody();
      if (editing) {
        const version = await versionToWrite(target);
        if (version !== undefined) body.expectedVersion = version;
      }
      const saved = await putSecret(consoleKitApi, fullPath, body, target);
      onSaved(saved);
      onClose();
    } catch (e) {
      const error = vaultError(e);
      const extra: Record<string, string> = {};
      let firstStep: Step | null = null;
      for (const [name, message] of Object.entries(error.fields ?? {})) {
        const target = (name === 'value' ? 'text' : name === '$' || name === 'document' ? 'json' : name) as keyof Values;
        if (target in values) {
          form.setServerError(target, message);
          const at: Step = DETAIL_FIELDS.includes(target) ? 'details' : 'value';
          if (firstStep === null || at === 'value') firstStep = at;
        } else extra[name] = message;
      }
      if (firstStep) setStep(firstStep);
      setProblem({ error, extra });
    }
  };

  const title = editing ? t('vault.editTitle', { name: existing!.name }) : t('vault.newTitle');
  const finalStep = step === 'details';
  const label = (key: keyof Values) => t(`vault.field_${key}` as MessageKey);

  const footer = (
    <>
      <button type="button" className={BUTTON} onClick={close}>{t('secrets.cancel')}</button>
      {step !== 'type' && (!editing || step === 'details') && <button type="button" className={BUTTON} onClick={() => setStep(step === 'details' ? 'value' : 'type')}>{t('vault.back')}</button>}
      {step === 'value' && <button type="button" className={BUTTON} disabled={!stepValid} onClick={next}>{t('vault.next')}</button>}
      {finalStep && <SubmitButton form={form} requireDirty={editing} labels={{ name: label('name'), folder: label('folder') }}>{editing ? t('secrets.save') : t('secrets.create')}</SubmitButton>}
    </>
  );

  return (
    <>
      <Modal open title={title} size="lg" onClose={close} actions={step === 'type' ? <button type="button" className={BUTTON} onClick={close}>{t('secrets.cancel')}</button> : footer}>
        {step === 'type' ? (
          <TypeCards onPick={picked => { form.setValue('type', picked); setStep('value'); }} />
        ) : (
          <form id={form.formId} noValidate className="space-y-4" onSubmit={event => { event.preventDefault(); if (finalStep) void form.handleSubmit(save)(); else next(); }}>
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="text-primary"><SecretTypeIcon type={type} size={16} /></span>
              <span>{t(TYPE_KEYS[type].title)}</span>
              <span aria-hidden>·</span>
              <span>{t(step === 'value' ? 'vault.stepValue' : 'vault.stepDetails')}</span>
            </div>
            {step === 'value' && <ValueStep form={form} editing={editing} existing={existing} fileProblem={fileProblem} />}
            {step === 'details' && (
              <DetailsStep form={form} editing={editing} folders={folders} fullPath={fullPath} environment={editing ? environment : undefined} />
            )}
            {problem && <ProblemBanner error={problem.error} extra={problem.extra} text={problem.error.fields ? '' : errorText(problem.error)} onReload={onReload ? () => { onReload(); onClose(); } : undefined} />}
            {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
          </form>
        )}
      </Modal>
      {asking && (
        <Modal open size="sm" title={t('vault.discardTitle')} onClose={() => setAsking(false)} actions={<>
          <button type="button" className={BUTTON} onClick={() => setAsking(false)}>{t('vault.keepEditing')}</button>
          <button type="button" className={BUTTON} onClick={onClose}>{t('vault.discard')}</button>
        </>}>
          <p className="text-sm text-text">{t('vault.discardMessage')}</p>
        </Modal>
      )}
    </>
  );
}

function ProblemBanner({ error, extra, text, onReload }: { error: VaultError; extra: Record<string, string>; text: string; onReload?: () => void }) {
  const { t } = useI18n();
  const more = Object.entries(extra);
  if (!text && more.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error space-y-1">
      {text && <p className="break-words">{text}</p>}
      {more.map(([name, message]) => <p key={name} className="break-words">{name}: {message}</p>)}
      {error.code === 'version_conflict' && onReload && <button type="button" className={SMALL} onClick={onReload}>{t('vault.reload')}</button>}
    </div>
  );
}

/** Step 1: the six types as cards with an icon and one line. */
function TypeCards({ onPick }: { onPick: (type: SecretType) => void }) {
  const { t } = useI18n();
  const first = useRef<HTMLButtonElement>(null);
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-heading">{t('vault.stepType')}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {SECRET_TYPES.map((type, index) => (
          <button key={type} ref={index === 0 ? first : undefined} type="button" autoFocus={index === 0} onClick={() => onPick(type)}
            className="flex items-start gap-3 text-left p-3 rounded-lg border border-field-border bg-field hover:bg-control-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <span className="shrink-0 mt-0.5 text-primary"><SecretTypeIcon type={type} /></span>
            <span className="min-w-0 space-y-0.5">
              <span className="block text-sm font-medium text-heading">{t(TYPE_KEYS[type].title)}</span>
              <span className="block text-xs text-muted">{t(TYPE_KEYS[type].hint)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

type WizardForm = ReturnType<typeof useForm<Values>>;

/** A stored field while editing: "Unchanged" with Replace; the input replaces it, and Keep unchanged goes back. */
function Stored({ name, replaced, onReplace, onKeep, children }: { name: string; replaced: boolean; onReplace: () => void; onKeep: () => void; children: ReactNode }) {
  const { t } = useI18n();
  if (replaced) {
    return <div className="space-y-1">{children}<button type="button" className={SMALL} onClick={onKeep}>{t('vault.keepUnchanged')}</button></div>;
  }
  return (
    <div role="group" aria-label={name} className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-mono text-text">{name}</span>
      <span className="text-subtle">{t('vault.unchanged')}</span>
      <button type="button" className={SMALL} aria-label={t('vault.replaceField', { name })} onClick={onReplace}>{t('secrets.replace')}</button>
    </div>
  );
}

function ShowHide({ shown, onToggle, name }: { shown: boolean; onToggle: () => void; name: string }) {
  const { t } = useI18n();
  return <button type="button" className={SMALL} onClick={onToggle}>{shown ? t('vault.hideNamed', { name }) : t('vault.showNamed', { name })}</button>;
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Step 2: the form of the type. */
function ValueStep({ form, editing, existing, fileProblem }: { form: WizardForm; editing: boolean; existing?: EditableSecret; fileProblem: boolean }) {
  const { t } = useI18n();
  const v = form.values;
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [generating, setGenerating] = useState<'text' | 'password' | null>(null);
  const [pasting, setPasting] = useState(false);
  const [touchedRows, setTouchedRows] = useState<ReadonlySet<number>>(new Set());
  const [pasteText, setPasteText] = useState('');
  const toggle = (name: string) => setShown(prev => ({ ...prev, [name]: !prev[name] }));
  const replace = (name: string, on: boolean) => form.setValue('replaced', { ...v.replaced, [name]: on });
  const label = (key: string) => t(`vault.field_${key}` as MessageKey);

  /** A masked single-line secret field with show/hide (and a generator when asked). */
  const secretField = (name: 'text' | 'username' | 'password' | 'passphrase' | 'url' | 'notes', options: { masked: boolean; required?: boolean; generate?: boolean; rawName?: string }) => {
    const raw = options.rawName ?? name;
    const body = (
      <div className="space-y-2">
        <FormField form={form} name={name} label={label(name)} required={options.required && !editing}>
          {props => (
            <div className="flex items-center gap-2">
              <input {...props} type={options.masked && !shown[name] ? 'password' : 'text'} autoComplete="off" spellCheck={false} className={INPUT} />
              {options.masked && <ShowHide shown={!!shown[name]} onToggle={() => toggle(name)} name={label(name).toLowerCase()} />}
              {options.generate && <button type="button" className={SMALL} onClick={() => setGenerating(g => (g === (name as 'text' | 'password') ? null : (name as 'text' | 'password')))}>{name === 'text' ? t('vault.generateValue') : t('vault.generatePassword')}</button>}
            </div>
          )}
        </FormField>
        {generating === name && <Generator onClose={() => setGenerating(null)} onUse={value => { form.setValue(name, value); setGenerating(null); }} />}
      </div>
    );
    if (!editing) return body;
    return <Stored name={raw} replaced={v.replaced[name] === true} onReplace={() => replace(name, true)} onKeep={() => { replace(name, false); form.setValue(name, ''); }}>{body}</Stored>;
  };

  switch (v.type) {
    case 'text':
      return secretField('text', { masked: true, required: true, generate: true, rawName: 'value' });
    case 'login':
      return (
        <div className="space-y-3">
          {secretField('username', { masked: false })}
          {secretField('password', { masked: true, required: true, generate: true })}
          {secretField('url', { masked: false })}
          {secretField('notes', { masked: false })}
        </div>
      );
    case 'keyvalue': {
      const rows = v.pairs;
      const setRows = (next: PairRow[]) => form.setValue('pairs', next);
      const patch = (id: number, change: Partial<PairRow>) => setRows(rows.map(row => (row.id === id ? { ...row, ...change } : row)));
      const live = rows.filter(row => !row.removed);
      return (
        <div className="space-y-3">
          <div className="space-y-2">
            {rows.map((row, index) => {
              if (row.existing) {
                if (row.removed) return (
                  <div key={row.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-subtle line-through">{row.key}</span>
                    <span className="text-warning">{t('vault.willRemove')}</span>
                    <button type="button" className={SMALL} onClick={() => patch(row.id, { removed: false })}>{t('vault.undo')}</button>
                  </div>
                );
                return (
                  <div key={row.id} role="group" aria-label={row.key} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-text">{row.key}</span>
                    {row.replace ? (
                      <input type="password" autoComplete="off" aria-label={t('vault.newValueFor', { name: row.key })} value={row.value} onChange={e => patch(row.id, { value: e.target.value })} className={`${INPUT} max-w-xs`} />
                    ) : (
                      <>
                        <span className="text-subtle">{t('vault.unchanged')}</span>
                        <button type="button" className={SMALL} aria-label={t('vault.replaceField', { name: row.key })} onClick={() => patch(row.id, { replace: true })}>{t('secrets.replace')}</button>
                      </>
                    )}
                    <button type="button" className={SMALL} aria-label={t('vault.removeKey', { name: row.key })} onClick={() => patch(row.id, { removed: true })}>{t('vault.remove')}</button>
                  </div>
                );
              }
              const display = index + 1;
              const filled = row.key.trim() !== '' || row.value !== '';
              const shownProblem = (touchedRows.has(row.id) || form.submitted) && (filled || live.length === 1) ? keyProblem(row, live) : null;
              return (
                <div key={row.id} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input aria-label={t('vault.keyN', { n: display })} placeholder={t('vault.key')} value={row.key} spellCheck={false} autoComplete="off" aria-invalid={shownProblem ? true : undefined}
                      onChange={e => patch(row.id, { key: e.target.value })} onBlur={() => { setTouchedRows(prev => new Set(prev).add(row.id)); form.touch('pairs'); }} className={`${INPUT} font-mono`} />
                    <input type="password" aria-label={t('vault.valueN', { n: display })} placeholder={t('vault.value')} value={row.value} autoComplete="off"
                      onChange={e => patch(row.id, { value: e.target.value })} className={INPUT} />
                    <button type="button" className={SMALL} aria-label={t('vault.removeRow', { n: display })} onClick={() => setRows(rows.length > 1 ? rows.filter(r => r.id !== row.id) : [newRow()])}>{t('vault.remove')}</button>
                  </div>
                  {shownProblem && <p role="alert" className="text-xs text-error">{shownProblem === 'duplicate' ? t('vault.keyDuplicate') : shownProblem === 'blank' ? t('vault.keyBlank') : t('vault.keyPattern')}</p>}
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SMALL} onClick={() => setRows([...rows, newRow()])}>{t('vault.addRow')}</button>
            <button type="button" className={SMALL} onClick={() => setPasting(p => !p)}>{t('vault.pasteLines')}</button>
          </div>
          {pasting && (
            <div className="space-y-2">
              <label className="block text-xs text-muted" htmlFor={`${form.formId}-paste`}>{t('vault.pasteLabel')}</label>
              <textarea id={`${form.formId}-paste`} value={pasteText} onChange={e => setPasteText(e.target.value)} rows={5} spellCheck={false} placeholder={'API_KEY=…\nDB_URL=…'} className={MONO_AREA} />
              <p className="text-xs text-subtle">{t('vault.pasteHint')}</p>
              <button type="button" className={SMALL} onClick={() => { setRows(mergeParsed(rows, parseEnvLines(pasteText))); setPasteText(''); setPasting(false); }}>{t('vault.fillRows')}</button>
            </div>
          )}
          {form.visibleError('pairs') && <p role="alert" className="text-xs text-error">{typeof form.visibleError('pairs') === 'string' ? (form.visibleError('pairs') as string) : t('vault.pairsRequired')}</p>}
        </div>
      );
    }
    case 'json': {
      const err = form.errors.json;
      const text = typeof err === 'string' ? err : null;
      const stored = (
        <div className="space-y-1" onBlur={() => form.touch('json')}>
          <label className="block text-xs text-muted">{label('json')}{!editing && <span aria-hidden> *</span>}</label>
          <CodeEditor language="json" label={label('json')} value={v.json} onChange={value => form.setValue('json', value)} minHeight="12rem" />
          {text && v.json.trim() !== '' ? <p role="alert" className="text-xs text-error break-words">{text}</p> : <p className="text-xs text-subtle">{t('vault.jsonHint')}</p>}
        </div>
      );
      return editing ? <Stored name={t('vault.field_jsonStored')} replaced={v.replaced.json === true} onReplace={() => replace('json', true)} onKeep={() => { replace('json', false); form.setValue('json', ''); }}>{stored}</Stored> : stored;
    }
    case 'certificate': {
      const pem = (name: 'certificate' | 'privateKey' | 'chain', fileLabel: string, required: boolean) => {
        const body = (
          <FormField form={form} name={name} label={label(name)} required={required && !editing}>
            {props => (
              <div className="space-y-1">
                <textarea {...props} rows={4} spellCheck={false} placeholder="-----BEGIN …-----" className={MONO_AREA} />
                <input type="file" accept=".pem,.crt,.cer,.key,.txt" aria-label={fileLabel} className="text-xs text-muted"
                  onChange={e => { const file = e.target.files?.[0]; if (file) void readAsText(file).then(text => { form.setValue(name, text); form.touch(name); }); e.target.value = ''; }} />
              </div>
            )}
          </FormField>
        );
        return editing ? <Stored key={name} name={name} replaced={v.replaced[name] === true} onReplace={() => replace(name, true)} onKeep={() => { replace(name, false); form.setValue(name, ''); }}>{body}</Stored> : <div key={name}>{body}</div>;
      };
      const passphrase = secretField('passphrase', { masked: true });
      return (
        <div className="space-y-3">
          {pem('certificate', t('vault.chooseCertificate'), true)}
          {pem('privateKey', t('vault.chooseKey'), false)}
          {pem('chain', t('vault.chooseChain'), false)}
          {passphrase}
          <p className="text-xs text-subtle">{t('vault.certificateParsed')}</p>
        </div>
      );
    }
    case 'file': {
      const chosen = v.fileName !== '';
      const picker = (
        <div className="space-y-2">
          {existing?.file && !v.replaced.content && (
            <p className="text-xs text-muted">{existing.file.fileName}</p>
          )}
          <input type="file" aria-label={t('vault.chooseFile')} className="text-xs text-muted" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            form.setValues({ fileName: file.name, contentType: file.type || 'application/octet-stream', fileSize: file.size, content: '' });
            form.touch('content');
            if (file.size > MAX_FILE_BYTES) return;
            void readAsBase64(file).then(content => form.setValue('content', content));
          }} />
          {chosen && <p className="text-xs text-text">{v.fileName}</p>}
          {fileProblem ? <p role="alert" className="text-xs text-error">{t('vault.fileTooLarge')}</p> : <p className="text-xs text-subtle">{t('vault.fileHint')}</p>}
        </div>
      );
      return editing ? <Stored name={existing?.file?.fileName ?? 'file'} replaced={v.replaced.content === true} onReplace={() => replace('content', true)} onKeep={() => { replace('content', false); form.setValues({ content: '', fileName: '', fileSize: 0 }); }}>{picker}</Stored> : picker;
    }
  }
}

/** Step 3: the path, description, expiry, rotation and what happens on expiry. */
function DetailsStep({ form, editing, folders, fullPath, environment }: { form: WizardForm; editing: boolean; folders: readonly SecretFolder[]; fullPath: string; environment?: string }) {
  const { t } = useI18n();
  const listId = `${form.formId}-folders`;
  const suggestions = folders.filter(folder => !folder.builtin).map(folder => folder.path);
  return (
    <div className="space-y-3">
      {!editing && (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField form={form} name="folder" label={t('vault.field_folder')} hint={t('vault.folderHint')}>
            {props => <input {...props} list={listId} autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} />}
          </FormField>
          <FormField form={form} name="name" label={t('vault.field_name')} hint={t('vault.nameHint')} required>
            {props => <input {...props} autoComplete="off" spellCheck={false} autoFocus className={`${INPUT} font-mono`} />}
          </FormField>
          <datalist id={listId}>{suggestions.map(path => <option key={path} value={path} />)}</datalist>
        </div>
      )}
      <p className="text-xs text-muted">
        {t('vault.fullPath')}: <output data-testid="full-path" className="font-mono text-text break-all">{fullPath}</output>
      </p>
      <FormField form={form} name="description" label={t('vault.field_description')}>
        {props => <input {...props} autoComplete="off" className={INPUT} />}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField form={form} name="expiresAt" label={t('vault.field_expiresAt')} hint={t('vault.expiresHint')}>
          {props => <input {...props} type="date" className={INPUT} />}
        </FormField>
        <FormField form={form} name="rotateEvery" label={t('vault.field_rotateEvery')} hint={t('vault.rotateHint')}>
          {props => <input {...props} inputMode="numeric" autoComplete="off" className={INPUT} />}
        </FormField>
      </div>
      <fieldset className="space-y-1 text-xs">
        <legend className="text-muted">{t('vault.onExpiry')}</legend>
        {(['warn', 'block'] as const).map(choice => (
          <label key={choice} className="flex items-start gap-2 text-text">
            <input type="radio" name={`${form.formId}-onExpiry`} className="mt-0.5 accent-primary" checked={form.values.onExpiry === choice} onChange={() => form.setValue('onExpiry', choice)} />
            <span><span className="font-medium">{t(`vault.onExpiry_${choice}`)}</span> {t(`vault.onExpiryHint_${choice}`)}</span>
          </label>
        ))}
      </fieldset>
      {environment && (
        <Checkbox
          id={`${form.formId}-override`}
          className="text-xs"
          checked={form.values.override}
          onChange={on => form.setValue('override', on)}
          label={<span className="font-medium">{t('vaultAdmin.overrideFor', { env: environment })}</span>}
          description={<span className="text-muted">{t('vaultAdmin.overrideHint')}</span>}
        />
      )}
      {editing && (
        <FormField form={form} name="comment" label={t('vault.field_comment')} hint={t('vault.commentHint')}>
          {props => <input {...props} autoComplete="off" className={INPUT} />}
        </FormField>
      )}
    </div>
  );
}

