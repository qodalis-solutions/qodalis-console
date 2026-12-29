import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, ConnectionFieldInput, addressChanged, FormDialog, FormField, INPUT_CLASS, Modal, Switch, TestResultPanel, createSecretMount, fieldKey, fieldProblem, integer, isAdvancedField,
  required, secretEditPayload, testSecretMountDraft, updateSecretMount, useForm, differsFromDefault } from '@qodalis/console-kit';
import type { FormRules, Rule, SecretBackend, SecretBackendField, SecretEdit, SecretMount, SecretMountBody } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { usePathMessage } from './FolderDialogs';
import { validateSecretPath } from './secretName';
import { useMountErrorText } from './mounts';
import { vaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const DEFAULT_REFRESH = 300;
const DEFAULT_MAX_STALE = 86_400;

type Values = Record<string, unknown>;

/** A field of the backend's form is shown while the field it depends on has the value (the server may leave `visibleWhen` out: then it always is). */
const isShown = (field: SecretBackendField, values: Values): boolean =>
  !field.visibleWhen || String(values[fieldKey(field.visibleWhen.key)] ?? '') === String(field.visibleWhen.equals);

/** What a field starts with: the mount's stored value, else the backend's default. A credential starts empty (it is never shown). */
function startValue(field: SecretBackendField, mount: SecretMount | undefined): unknown {
  if (field.type === 'secret') return undefined;
  const stored = mount?.settings[field.key];
  if (field.type === 'boolean') return mount ? stored === true : field.default === true;
  if (mount && stored !== undefined && stored !== null) return String(stored);
  return field.default == null ? '' : String(field.default);
}

/** A backend as a card: its title, what it says about itself and what it can do. */
function BackendCard({ backend, onPick }: { backend: SecretBackend; onPick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onPick} className="flex flex-col items-start gap-1 text-left p-3 rounded-lg border border-field-border bg-field hover:bg-control-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <span className="text-sm font-medium text-heading">{backend.title}</span>
      {backend.description && <span className="text-xs text-muted">{backend.description}</span>}
      <span className="flex flex-wrap gap-1 pt-1">
        <Badge variant={backend.capabilities.write ? 'info' : 'neutral'}>{backend.capabilities.write ? t('vaultMounts.capWrite') : t('vaultMounts.capReadOnly')}</Badge>
        {backend.capabilities.versions && <Badge variant="neutral">{t('vaultMounts.capVersions')}</Badge>}
      </span>
    </button>
  );
}

/**
 * Connects an external vault as a mount (or edits one): pick the backend from cards (skipped when there is one, or when editing), then
 * the backend's own fields (credentials through the secret input, advanced ones collapsed), the folder it is mounted at, how often it
 * is read and whether it is read-only, a Test that runs before anything is saved, and Connect (Save when editing).
 */
export function MountDialog({ backends, mount, onSaved, onClose }: { backends: readonly SecretBackend[]; mount?: SecretMount; onSaved: (mount: SecretMount) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | undefined>(mount?.backend ?? (backends.length === 1 ? backends[0].id : undefined));
  const backend = backends.find(candidate => candidate.id === chosen);
  if (!backend) {
    return (
      <Modal open title={mount ? t('vaultMounts.editTitle', { path: mount.path }) : t('vaultMounts.connect')} size="lg" onClose={onClose} actions={<button type="button" className={BUTTON} onClick={onClose}>{t('secrets.cancel')}</button>}>
        {mount ? <p className="text-xs text-error">{t('vaultMounts.backendMissing')}</p> : (
          <div className="space-y-3">
            <p className="text-sm font-medium text-heading">{t('vaultMounts.pickBackend')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {backends.map(candidate => <BackendCard key={candidate.id} backend={candidate} onPick={() => setChosen(candidate.id)} />)}
            </div>
          </div>
        )}
      </Modal>
    );
  }
  return <MountForm key={backend.id} backend={backend} mount={mount} onChangeBackend={!mount && backends.length > 1 ? () => setChosen(undefined) : undefined} onSaved={onSaved} onClose={onClose} />;
}

function MountForm({ backend, mount, onChangeBackend, onSaved, onClose }: { backend: SecretBackend; mount?: SecretMount; onChangeBackend?: () => void; onSaved: (mount: SecretMount) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useMountErrorText();
  const pathMessage = usePathMessage();
  const editing = mount !== undefined;
  const fields = backend.fields;
  const secrets = mount?.secrets;

  const initial = useMemo<Values>(() => {
    const values: Values = {
      path: mount?.path ?? '', description: mount?.description ?? '', refreshSeconds: String(mount?.refreshSeconds ?? DEFAULT_REFRESH),
      maxStaleSeconds: String(mount?.maxStaleSeconds ?? DEFAULT_MAX_STALE), readOnly: mount?.readOnly ?? false,
    };
    for (const field of fields) values[fieldKey(field.key)] = startValue(field, mount);
    return values;
    // The form starts once per backend (the component is keyed by it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const as = (rule: unknown) => rule as Rule<unknown, Values>;
  const rules: FormRules<Values> = {
    refreshSeconds: [as(required()), as(integer({ min: 30, max: 86_400 }))],
    maxStaleSeconds: [as(required()), as(integer({ min: 60, max: 2_592_000 }))],
  };
  if (!editing) {
    rules.path = [
      as(required()),
      as((v: string) => { const why = validateSecretPath(v.trim(), 'folder'); return why && why !== 'empty' ? pathMessage(why, v.trim(), 'folder') : null; }),
    ];
  }
  // A saved vault whose address changed asks for its stored credentials again (the server refuses them otherwise)
  const addressOf = (values: Values) => editing && addressChanged(fields.filter(field => isShown(field, values)), values, initial);
  for (const field of fields) {
    rules[fieldKey(field.key)] = as((_value: unknown, values: Values) => (isShown(field, values) ? fieldProblem(field, values, secrets, addressOf(values)) : null));
  }
  const form = useForm<Values>({ initial, rules });
  const reenter = addressOf(form.values);
  const wasReenter = useRef(false);
  useEffect(() => {
    // Back to the stored address: back to "keep what is stored"
    if (wasReenter.current && !reenter) {
      for (const field of fields) if (field.type === 'secret') form.setValue(fieldKey(field.key), initial[fieldKey(field.key)]);
    }
    wasReenter.current = reenter;
    // `form` changes every render; the flag decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reenter]);
  const labels: Partial<Record<string, string>> = { path: t('vaultMounts.folderPath'), refreshSeconds: t('vaultMounts.refreshEvery'), maxStaleSeconds: t('vaultMounts.maxStale') };
  for (const field of fields) labels[fieldKey(field.key)] = field.label;

  const shown = fields.filter(field => isShown(field, form.values));
  const main = shown.filter(field => !isAdvancedField(field));
  const advanced = shown.filter(isAdvancedField);
  const advancedChanged = advanced.some(field => differsFromDefault(field, form.values[fieldKey(field.key)])) || String(form.values.maxStaleSeconds) !== String(initial.maxStaleSeconds);
  const advancedWrong = advanced.some(field => form.visibleError(fieldKey(field.key)) !== undefined) || form.visibleError('maxStaleSeconds') !== undefined;
  const [advancedToggled, setAdvancedOpen] = useState(advancedChanged);
  const advancedOpen = advancedToggled || advancedWrong;
  const pathRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const timer = setTimeout(() => pathRef.current?.focus(), 0); return () => clearTimeout(timer); }, []);

  /** The backend's settings as the server takes them: what is shown, a credential only when one was typed (else it stays as stored). */
  const settings = (): SecretMountBody['settings'] => {
    const out: SecretMountBody['settings'] = {};
    for (const field of shown) {
      const value = form.values[fieldKey(field.key)];
      if (field.type === 'secret') {
        if (value) out[field.key] = secretEditPayload(value as SecretEdit);
      } else if (field.type === 'boolean') {
        // A new mount sends only what differs from the default; an edit sends the state (a change to "off" must reach the server)
        if (editing || value !== (field.default === true)) out[field.key] = value === true;
      } else if (typeof value === 'string' && value.trim() !== '') {
        out[field.key] = field.type === 'number' ? Number(value.trim()) : value.trim();
      } else if (editing && mount?.settings[field.key] !== undefined && mount.settings[field.key] !== null && mount.settings[field.key] !== '') {
        out[field.key] = '';
      }
    }
    return out;
  };

  const [testing, setTesting] = useState(false);
  const [outcome, setOutcome] = useState<{ result: { ok: boolean; message: string; serverVersion?: string; latencyMs?: number; found?: number }; values: Values } | null>(null);
  // A result belongs to the values it was run with: it goes away when anything changes
  const current = outcome && outcome.values === form.values ? outcome.result : null;
  const runTest = async () => {
    const tested = form.values;
    setTesting(true);
    setOutcome(null);
    try {
      const answer = await testSecretMountDraft(consoleKitApi, { backend: backend.id, settings: settings(), ...(mount ? { id: mount.id } : {}) });
      setOutcome({ values: tested, result: { ok: answer.ok, message: answer.message || (answer.ok ? t('vaultMounts.testPassed') : t('vaultMounts.testFailed')), serverVersion: answer.serverVersion, latencyMs: answer.latencyMs, ...(answer.ok && answer.secrets !== undefined ? { found: answer.secrets } : {}) } });
    } catch (e) {
      const error = vaultError(e);
      for (const [name, message] of Object.entries(error.fields ?? {})) if (fields.some(field => field.key === name)) form.setServerError(fieldKey(name), message);
      setOutcome({ values: tested, result: { ok: false, message: errorText(error, fields.filter(field => error.fields?.[field.key] !== undefined).map(field => field.key)) } });
    } finally {
      setTesting(false);
    }
  };

  const save = async (values: Values) => {
    const refreshSeconds = Number(String(values.refreshSeconds).trim());
    const maxStaleSeconds = Number(String(values.maxStaleSeconds).trim());
    const description = String(values.description ?? '').trim();
    try {
      const saved = mount
        ? await updateSecretMount(consoleKitApi, mount.id, { description, settings: settings(), refreshSeconds, maxStaleSeconds, readOnly: values.readOnly === true, expectedVersion: mount.version })
        : await createSecretMount(consoleKitApi, {
          path: String(values.path).trim(), backend: backend.id, ...(description ? { description } : {}), settings: settings(), refreshSeconds,
          ...(maxStaleSeconds !== DEFAULT_MAX_STALE ? { maxStaleSeconds } : {}), readOnly: values.readOnly === true,
        });
      onSaved(saved);
      onClose();
    } catch (e) {
      const error = vaultError(e);
      const placed: string[] = [];
      for (const [name, message] of Object.entries(error.fields ?? {})) {
        const key = fields.some(field => field.key === name) ? fieldKey(name) : name in initial ? name : undefined;
        if (key) { form.setServerError(key, message); placed.push(name); }
      }
      // What no input shows (a key the server does not take, a field of another form) is the dialog's message, together with the server's own
      const left = Object.keys(error.fields ?? {}).some(name => !placed.includes(name));
      if (placed.length === 0 || left) form.setSubmitError(errorText(error, placed));
    }
  };

  const input = (field: SecretBackendField) => <ConnectionFieldInput key={field.key} form={form} field={field} secrets={secrets} reenter={reenter} api={consoleKitApi} />;
  const blocked = form.saving || testing;
  return (
    <FormDialog
      open
      onClose={onClose}
      title={mount ? t('vaultMounts.editTitle', { path: mount.path }) : t('vaultMounts.connect')}
      size="lg"
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={mount ? t('vaultMounts.save') : t('vaultMounts.connectButton')}
      cancelLabel={t('secrets.cancel')}
      requireDirty={editing}
      leading={onChangeBackend && <button type="button" className={BUTTON} onClick={onChangeBackend}>{t('vaultMounts.changeBackend')}</button>}
    >
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-heading flex-1 min-w-0 truncate">{backend.title}</h3>
      </div>
      <FormField form={form} name="path" label={t('vaultMounts.folderPath')} hint={t('vaultMounts.folderPathHint')} required={!editing}>
        {props => <input {...props} ref={pathRef} type="text" value={String(props.value ?? '')} readOnly={editing} disabled={editing} autoComplete="off" spellCheck={false} placeholder="vault/prod" className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="description" label={t('vaultMounts.description')}>
        {props => <input {...props} type="text" value={String(props.value ?? '')} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      {main.map(input)}
      <FormField form={form} name="refreshSeconds" label={t('vaultMounts.refreshEvery')} hint={t('vaultMounts.refreshHint')} required>
        {props => <input {...props} type="text" inputMode="numeric" value={String(props.value ?? '')} autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      <div className="text-xs space-y-1">
        <Switch checked={form.values.readOnly === true} onChange={on => form.setValue('readOnly', on)} label={t('vaultMounts.readOnlyLabel')} description={t('vaultMounts.readOnlyHint')} />
      </div>
      <div className="space-y-3">
        <button type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen(!advancedOpen)}
          className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
          <span aria-hidden>{advancedOpen ? '▾ ' : '▸ '}</span>{t('vaultMounts.advanced')}
        </button>
        {advancedOpen && (
          <div className="space-y-3">
            {advanced.map(input)}
            <FormField form={form} name="maxStaleSeconds" label={t('vaultMounts.maxStale')} hint={t('vaultMounts.maxStaleHint')} required>
              {props => <input {...props} type="text" inputMode="numeric" value={String(props.value ?? '')} autoComplete="off" className={INPUT_CLASS} />}
            </FormField>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <button type="button" className={BUTTON} onClick={runTest} disabled={blocked || !form.valid}>{testing ? t('vaultMounts.testing') : t('vaultMounts.test')}</button>
        <div role="status" aria-live="polite" className="space-y-1">
          {current && (
            <>
              <TestResultPanel outcome={{ ok: current.ok, message: current.message, serverVersion: current.serverVersion, latencyMs: current.latencyMs }} />
              {current.found !== undefined && <p className="text-xs text-text">{t('vaultMounts.testFound', { count: current.found })}</p>}
            </>
          )}
        </div>
      </div>
    </FormDialog>
  );
}

