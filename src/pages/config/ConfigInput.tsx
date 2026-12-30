import { useState } from 'react';
import { ChoiceSelect, ConnectionSelect, SecretInput, type SecretEdit, Switch, Checkbox } from '@qodalis/console-kit';
import { consoleKitApi } from '../../api/kitApi';
import { useExtensions } from '../../context/ExtensionsContext';
import Select from '../../components/Select';
import { useI18n } from '../../i18n';
import type { ConfigEntry, ConfigValue } from '../../types';
import { toDraft, type Draft, type Edit } from './configValue';
import type { ConfigEditor } from './configEditors';
import ConfigEditorHost from './ConfigEditorHost';
import ItemsEditor from './ItemsEditor';

const FIELD =
  'w-full px-3 py-2 text-sm bg-field border rounded-lg text-text placeholder-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed';

function fieldClass(invalid: boolean, width = 'max-w-sm') {
  return `${FIELD} ${width} ${invalid ? 'border-error' : 'border-field-border'}`;
}

/** A list of strings as removable tags; Enter or a comma adds the typed value. */
export function TagInput({ id, value, onChange, disabled, label, invalid }: {
  id: string;
  value: string[];
  onChange: (v: string[]) => void;
  disabled: boolean;
  label: string;
  invalid: boolean;
}) {
  const { t } = useI18n();
  const [input, setInput] = useState('');

  function addTag() {
    const trimmed = input.trim();
    if (trimmed && !value.includes(trimmed)) onChange([...value, trimmed]);
    setInput('');
  }

  return (
    <div className={`flex flex-wrap gap-1.5 p-2 bg-field border rounded-lg min-h-[38px] max-w-xl ${invalid ? 'border-error' : 'border-field-border'} ${disabled ? 'opacity-50' : ''}`}>
      {value.map(tag => (
        <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary/20 text-accent rounded text-xs font-mono break-all">
          {tag}
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(value.filter(v => v !== tag))}
              aria-label={t('config.removeValue', { value: tag })}
              title={t('config.removeValue', { value: tag })}
              className="text-accent hover:text-heading ml-0.5">×</button>
          )}
        </span>
      ))}
      {!disabled && (
        <input
          id={id}
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTag();
            } else if (e.key === 'Backspace' && input === '' && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={addTag}
          placeholder={t('config.addValue')}
          aria-label={label}
          className="flex-1 bg-transparent text-xs text-text placeholder-subtle focus:outline-none min-w-[80px]"
        />
      )}
    </div>
  );
}

/** A pending secret change of the settings form as the kit's secret input holds it. */
function toSecretEdit(edit: Edit): SecretEdit | undefined {
  if (edit.kind === 'reset') return { kind: 'clear' };
  if (edit.kind === 'set') return { kind: 'set', value: String(edit.draft) };
  const ref = (edit.value as { secretRef?: unknown } | null)?.secretRef;
  return typeof ref === 'string' ? { kind: 'ref', name: ref } : undefined;
}

function fromSecretEdit(edit: SecretEdit): Edit {
  if (edit.kind === 'clear') return { kind: 'reset' };
  if (edit.kind === 'set') return { kind: 'set', draft: edit.value };
  return { kind: 'value', value: { secretRef: edit.name } };
}

function parseJson(draft: Draft): ConfigValue {
  try {
    return JSON.parse(String(draft)) as ConfigValue;
  } catch {
    return null;
  }
}

export interface ConfigInputProps {
  /** The input's id; the row's label points at it. */
  id: string;
  entry: ConfigEntry;
  edit: Edit | undefined;
  onEdit: (edit: Edit | undefined) => void;
  disabled: boolean;
  /** The message shown under the input (validation or the server's), if any. */
  error?: string;
  /** A cell in a dense grid of rows (an `items` row): a boolean is a checkbox there, a switch otherwise. */
  dense?: boolean;
  /** Custom editors by `editor` hint. */
  editors?: ReadonlyMap<string, ConfigEditor>;
}

/** The input for an entry: a custom editor for its `editor` hint, else the one of its type. */
export default function ConfigInput({ id, entry, edit, onEdit, disabled, error, editors, dense }: ConfigInputProps) {
  const { t } = useI18n();
  const { hasPermission } = useExtensions();
  const label = entry.label || entry.key;
  const invalid = !!error;
  const draft: Draft = edit?.kind === 'set' ? edit.draft : toDraft(entry.type, edit?.kind === 'reset' ? entry.default : entry.value);
  const setDraft = (next: Draft) => onEdit({ kind: 'set', draft: next });
  const common = { id, disabled, 'aria-label': label, 'aria-invalid': invalid || undefined, ...(entry.placeholder ? { placeholder: entry.placeholder } : {}) } as const;

  const Custom = entry.editor ? editors?.get(entry.editor) : undefined;
  if (Custom && !entry.sensitive) {
    const value: ConfigValue = edit?.kind === 'value' ? edit.value : edit?.kind === 'reset' ? entry.default : entry.value;
    return (
      <ConfigEditorHost
        editor={Custom}
        props={{ entry, value, onChange: (v: unknown) => onEdit({ kind: 'value', value: v as ConfigValue }), disabled, error }}
      />
    );
  }

  if (entry.type === 'secret' || entry.sensitive) {
    return (
      <SecretInput
        id={id}
        label={label}
        value={edit ? toSecretEdit(edit) : undefined}
        isSet={entry.isSet === true}
        secretRef={entry.secretRef}
        allowReference={hasPermission('secrets:read')}
        allowCreate={hasPermission('secrets:write')}
        api={consoleKitApi}
        onChange={next => onEdit(next ? fromSecretEdit(next) : undefined)}
        disabled={disabled}
        invalid={invalid}
      />
    );
  }

  if (entry.type === 'connection') {
    return (
      <div className="max-w-sm">
        <ConnectionSelect
          id={id}
          label={label}
          api={consoleKitApi}
          kind={entry.connection?.kind}
          types={entry.connection?.types}
          optional={entry.connection?.optional}
          noneLabel={entry.connection?.noneLabel}
          allowCreate={hasPermission('connections:write')}
          value={String(draft)}
          onChange={setDraft}
          disabled={disabled}
          invalid={invalid}
        />
      </div>
    );
  }

  // The server names where the options come from: one value (a string) or several (a list)
  if (entry.choices && (entry.type === 'string' || entry.type === 'string[]' || entry.type === 'url')) {
    const multiple = entry.type === 'string[]';
    const shared = { id, label, api: consoleKitApi, provider: entry.choices.provider, params: entry.choices.params, allowCustom: entry.choices.allowCustom, disabled, invalid, placeholder: entry.placeholder, width: 'auto' as const, className: 'max-w-md' };
    return multiple
      ? <ChoiceSelect {...shared} multiple value={Array.isArray(draft) ? draft : []} onChange={setDraft} />
      : <ChoiceSelect {...shared} value={String(draft)} onChange={setDraft} />;
  }

  if (entry.type === 'json' && entry.items && !entry.sensitive) {
    const value: ConfigValue = edit?.kind === 'value' ? edit.value : edit?.kind === 'reset' ? entry.default : edit?.kind === 'set' ? parseJson(draft) : entry.value;
    return <ItemsEditor id={id} items={entry.items} value={value} onChange={v => onEdit({ kind: 'value', value: v })} disabled={disabled} />;
  }

  switch (entry.type) {
    case 'boolean': {
      const checked = draft === true;
      // A boolean cell of an `items` row (dense) is a checkbox; a setting of its own row is a switch
      const Control = dense ? Checkbox : Switch;
      return (
        <Control
          id={id}
          disabled={disabled}
          aria-label={label}
          aria-invalid={invalid || undefined}
          checked={checked}
          onChange={setDraft}
          title={checked ? t('common.enabled') : t('common.disabled')}
        />
      );
    }
    case 'string[]':
      return <TagInput id={id} value={Array.isArray(draft) ? draft : []} onChange={setDraft} disabled={disabled} label={label} invalid={invalid} />;
    case 'enum': {
      const options = entry.validation?.options ?? [];
      const current = String(draft);
      return (
        <Select
          id={id}
          value={current || null}
          onChange={v => setDraft(v)}
          options={[
            ...(!options.includes(current) && current ? [{ value: current, label: current }] : []),
            ...options.map(o => ({ value: o, label: o })),
          ]}
          placeholder={t('config.chooseOption')}
          label={label}
          disabled={disabled}
          size="md"
          width="auto"
          className={invalid ? 'rounded-lg ring-1 ring-error/60' : ''}
        />
      );
    }
    case 'number':
      return (
        <div className="flex items-center gap-2">
          <input
            {...common}
            type="number"
            inputMode="decimal"
            min={entry.validation?.min}
            max={entry.validation?.max}
            value={String(draft)}
            onChange={e => setDraft(e.target.value)}
            className={fieldClass(invalid, 'max-w-[12rem]')}
          />
          {entry.unit && <span className="text-xs text-subtle">{entry.unit}</span>}
        </div>
      );
    case 'json':
      return (
        <textarea
          {...common}
          value={String(draft)}
          onChange={e => setDraft(e.target.value)}
          spellCheck={false}
          rows={Math.min(12, Math.max(3, String(draft).split('\n').length))}
          className={`${fieldClass(invalid, 'max-w-xl')} font-mono text-xs`}
        />
      );
    case 'duration':
      return (
        <input
          {...common}
          type="text"
          value={String(draft)}
          onChange={e => setDraft(e.target.value)}
          placeholder={entry.placeholder ?? t('config.durationHint')}
          className={`${fieldClass(invalid, 'max-w-[12rem]')} font-mono`}
        />
      );
    case 'url':
      return (
        <input
          {...common}
          type="url"
          inputMode="url"
          value={String(draft)}
          onChange={e => setDraft(e.target.value)}
          placeholder={entry.placeholder ?? 'https://'}
          className={`${fieldClass(invalid, 'max-w-md')} font-mono`}
        />
      );
    default:
      if (entry.editor === 'textarea' || entry.editor === 'code') {
        return (
          <textarea
            {...common}
            value={String(draft)}
            onChange={e => setDraft(e.target.value)}
            rows={Math.min(10, Math.max(3, String(draft).split('\n').length))}
            className={`${fieldClass(invalid, 'max-w-xl')} ${entry.editor === 'code' ? 'font-mono text-xs' : ''}`}
          />
        );
      }
      return (
        <input
          {...common}
          type="text"
          value={String(draft)}
          onChange={e => setDraft(e.target.value)}
          className={fieldClass(invalid)}
        />
      );
  }
}
