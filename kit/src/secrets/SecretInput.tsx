import { useEffect, useMemo, useState } from 'react';
import { Select, type SelectOption } from '../components/Select';
import { useTranslations } from '../i18n/translations';
import { errorText } from '../components/errorText';
import type { KitApi } from '../connections/api';
import { useKitApi } from '../connections/useKitApi';
import messages from '../connections/messages';
import { listSecrets, type SecretSummary } from './api';
import { NewSecretDialog } from './NewSecretDialog';

/** What a person did to a secret: typed a new value, pointed it at a saved secret, or cleared it. */
export type SecretEdit =
  | { kind: 'set'; value: string }
  | { kind: 'ref'; name: string }
  | { kind: 'clear' };

/** What the server takes for the edit: the new value, `{ secretRef }`, or `null` to clear. */
export function secretEditPayload(edit: SecretEdit): string | { secretRef: string } | null {
  if (edit.kind === 'set') return edit.value;
  if (edit.kind === 'ref') return { secretRef: edit.name };
  return null;
}

const FIELD =
  'w-full max-w-xs px-3 py-2 text-sm bg-field border rounded-lg text-text placeholder-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed';
const SMALL_BUTTON = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export interface SecretInputProps {
  id?: string;
  /** Accessible name of the input. */
  label: string;
  /** The pending change; `undefined` while nothing changed. */
  value: SecretEdit | undefined;
  /** A value is stored (it is never shown). */
  isSet: boolean;
  /** The saved secret the stored value points at, when it points at one. */
  secretRef?: string | null;
  onChange: (edit: SecretEdit | undefined) => void;
  disabled?: boolean;
  invalid?: boolean;
  /** Offers "Use a saved secret" (needs `secrets:read` on the server). */
  allowReference?: boolean;
  /** Offers "New secret…" in the list of saved secrets: saves a shared secret and uses it (needs `secrets:write`). */
  allowCreate?: boolean;
  /** Offers Clear while a value is stored (default true). */
  clearable?: boolean;
  api?: KitApi;
}

/**
 * A secret: a stored value is never shown or loaded. Replace types a new one; Clear removes it; with `allowReference` a
 * saved secret of the vault can be used instead (the setting then stores its name, not a value).
 */
export function SecretInput({ id, label, value, isSet, secretRef, onChange, disabled = false, invalid = false, allowReference = false, allowCreate = false, clearable = true, api }: SecretInputProps) {
  const { t } = useTranslations(messages);
  const [picking, setPicking] = useState(false);
  const inputClass = `${FIELD} ${invalid ? 'border-error' : 'border-field-border'}`;

  if (picking) {
    return (
      <SecretPicker
        id={id}
        label={label}
        api={api}
        allowCreate={allowCreate}
        onPick={name => { setPicking(false); onChange({ kind: 'ref', name }); }}
        onCancel={() => setPicking(false)}
        onType={() => { setPicking(false); onChange({ kind: 'set', value: '' }); }}
      />
    );
  }

  if (value?.kind === 'clear') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-warning">{t('secrets.willClear')}</span>
        <button type="button" onClick={() => onChange(undefined)} className={SMALL_BUTTON}>{t('secrets.undo')}</button>
      </div>
    );
  }

  if (value?.kind === 'set') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          type="password"
          autoComplete="new-password"
          value={value.value}
          disabled={disabled}
          onChange={e => onChange({ kind: 'set', value: e.target.value })}
          placeholder={t('secrets.newValue')}
          aria-label={label}
          aria-invalid={invalid || undefined}
          autoFocus
          className={inputClass}
        />
        {allowReference && !disabled && <button type="button" onClick={() => setPicking(true)} className={SMALL_BUTTON}>{t('secrets.useSaved')}</button>}
        <button type="button" onClick={() => onChange(undefined)} className={SMALL_BUTTON}>{t('secrets.cancel')}</button>
      </div>
    );
  }

  const shownRef = value?.kind === 'ref' ? value.name : secretRef || null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {shownRef ? (
        <span id={id} className="text-text">{t('secrets.uses', { name: shownRef })}</span>
      ) : (
        <span id={id} className="font-mono text-subtle">{isSet ? '••••••••' : t('secrets.notSet')}</span>
      )}
      {!disabled && (
        <>
          <button type="button" onClick={() => onChange({ kind: 'set', value: '' })} className={SMALL_BUTTON}>
            {isSet || shownRef ? t('secrets.replace') : t('secrets.set')}
          </button>
          {allowReference && <button type="button" onClick={() => setPicking(true)} className={SMALL_BUTTON}>{t('secrets.useSaved')}</button>}
          {clearable && (isSet || shownRef) && (
            <button type="button" onClick={() => onChange({ kind: 'clear' })} className="px-2 py-1 text-xs rounded-md bg-control hover:bg-error/15 text-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {t('secrets.clear')}
            </button>
          )}
          {value?.kind === 'ref' && <button type="button" onClick={() => onChange(undefined)} className={SMALL_BUTTON}>{t('secrets.undo')}</button>}
        </>
      )}
    </div>
  );
}

/** The list of saved secrets (names only), searched on the server. */
function SecretPicker({ id, label, api, allowCreate, onPick, onCancel, onType }: {
  id?: string;
  label: string;
  api?: KitApi;
  allowCreate: boolean;
  onPick: (name: string) => void;
  onCancel: () => void;
  onType: () => void;
}) {
  const { t } = useTranslations(messages);
  const client = useKitApi(api);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [answer, setAnswer] = useState<{ query: string | null; items: SecretSummary[]; error: string | null }>({ query: null, items: [], error: null });

  useEffect(() => {
    let current = true;
    listSecrets(client, { q: query, size: 50 }).then(
      page => { if (current) setAnswer({ query, items: page.items, error: null }); },
      e => { if (current) setAnswer(previous => ({ query, items: previous.items, error: errorText(e) })); },
    );
    return () => { current = false; };
  }, [client, query]);

  const { items, error } = answer;
  const loading = answer.query !== query;
  const options = useMemo<SelectOption[]>(
    () => items.filter(item => item.readable !== false).map(item => ({ value: item.name, label: item.name, description: item.description, mono: true })),
    [items],
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        id={id}
        label={label}
        size="md"
        width="auto"
        options={options}
        value={null}
        onChange={onPick}
        placeholder={t('secrets.pick')}
        searchable
        onSearch={setQuery}
        loading={loading}
      />
      {allowCreate && <button type="button" onClick={() => setCreating(true)} className={SMALL_BUTTON}>{t('secrets.newSecret')}</button>}
      <button type="button" onClick={onType} className={SMALL_BUTTON}>{t('secrets.typeValue')}</button>
      <button type="button" onClick={onCancel} className={SMALL_BUTTON}>{t('secrets.cancel')}</button>
      {error && <p role="alert" className="w-full text-xs text-error">{t('secrets.loadError')} {error}</p>}
      {creating && <NewSecretDialog api={api} onClose={() => setCreating(false)} onCreated={name => { setCreating(false); onPick(name); }} />}
    </div>
  );
}
