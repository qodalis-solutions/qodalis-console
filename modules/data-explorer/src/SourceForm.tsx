import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CreatableMultiSelect, FormField, INPUT_CLASS, SelectField, integer, pattern, required, useForm, Switch } from '@qodalis/console-kit';
import type { FormRules, FormState } from '@qodalis/console-kit';
import { SourceAdminError, MASKING_MODES, type DataExplorerMasking, type ManagedSource, type SourceSettings, type SourceType } from './api';
import { useI18n } from './i18n';

export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** What a new source starts with: only reading, at most 1000 rows, 30 seconds. */
const DEFAULTS = { readOnly: true, maxRows: 1000, timeoutMs: 30000 } as const;
const CHECK = 'inline-flex items-center gap-2 text-xs text-text';

export type SourceValues = {
  name: string;
  description: string;
  /** The connection the source reads, and its type (the source types that fit follow from it). */
  connection: string;
  connectionType: string;
  type: string;
  readOnly: boolean;
  maxRows: string;
  timeoutMs: string;
  masking: string;
  /** `''`: the server's default. */
  audit: '' | 'on' | 'off';
  maskColumns: string[];
  dropColumns: string[];
  allowedObjects: string[];
  requiredPermissions: string[];
};

function initialValues(source?: ManagedSource): SourceValues {
  return {
    name: source?.name ?? '',
    description: source?.description ?? '',
    connection: source?.connection ?? '',
    connectionType: '',
    type: source?.type ?? '',
    readOnly: source?.readOnly ?? DEFAULTS.readOnly,
    maxRows: String(source?.maxRows ?? DEFAULTS.maxRows),
    timeoutMs: String(source?.timeoutMs ?? DEFAULTS.timeoutMs),
    masking: source?.masking ?? '',
    audit: source?.audit === undefined ? '' : source.audit ? 'on' : 'off',
    maskColumns: source?.maskColumns ?? [],
    dropColumns: source?.dropColumns ?? [],
    allowedObjects: source?.allowedObjects ?? [],
    requiredPermissions: source?.requiredPermissions ?? [],
  };
}

/** The fields the limits group holds (it opens by itself for one that is wrong). */
const LIMIT_KEYS = ['maxRows', 'timeoutMs', 'masking', 'audit', 'maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions'] as const;
/** The fields of the form a server refusal can name. */
const FIELD_KEYS = ['name', 'description', 'type', ...LIMIT_KEYS] as const;
const LIST_KEYS = ['maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions'] as const;

/** A name no source has yet, from a connection's name: `cache`, then `cache-2`, `cache-3`. */
export function uniqueSourceName(connection: string, taken: ReadonlySet<string>): string {
  const slug = connection.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 58).replace(/[-.]+$/, '') || 'source';
  let name = slug;
  for (let n = 2; taken.has(name); n++) name = `${slug}-${n}`;
  return name;
}

export interface SourceFormOptions {
  types: readonly SourceType[];
  /** Edits this source (its name stays). */
  source?: ManagedSource;
  /** The names of the sources there are: a new source cannot take one. */
  taken?: ReadonlySet<string>;
}

/**
 * The state of a data source's fields, shared by the last step of "Add data source" and the form that edits one, so the
 * two cannot drift: the rules (name, limits), the source types that fit the connection, what is sent, and what is shown
 * of the server's refusals.
 */
export function useSourceForm({ types, source, taken }: SourceFormOptions) {
  const { t } = useI18n();
  const editing = source !== undefined;
  const initial = useMemo(() => initialValues(source), [source]);
  const nameEdited = useRef(editing);
  const form = useForm<SourceValues>({
    initial,
    rules: {
      name: editing ? [] : [
        required(),
        pattern(NAME_PATTERN, t('sources.nameInvalid')),
        ((value: unknown) => (typeof value === 'string' && taken?.has(value.trim()) ? t('sources.nameTaken') : null)) as never,
      ],
      maxRows: [required(), integer({ min: 1 })],
      timeoutMs: [required(), integer({ min: 1 })],
    } as FormRules<SourceValues>,
    validate: values => {
      const kind = values.connectionType;
      const fit = kind ? types.filter(type => type.connectionTypes.includes(kind)) : [];
      return {
        connection: kind && fit.length === 0 ? t('sources.noTypeFits') : null,
        type: fit.length > 1 && values.type === '' ? { key: 'formRequired' } : null,
      };
    },
  });
  const kind = form.values.connectionType;
  const fit = useMemo(() => (kind ? types.filter(type => type.connectionTypes.includes(kind)) : []), [kind, types]);
  // Sent only when several source types fit (the server picks the one that does when exactly one does); an edit keeps its own
  const chosenType = fit.length > 1 ? form.values.type : fit.length === 1 ? '' : (source?.type ?? '');

  // A type that stopped fitting is dropped
  const typeValue = form.values.type;
  useEffect(() => {
    if (typeValue !== '' && fit.length > 0 && !fit.some(candidate => candidate.type === typeValue)) form.setValue('type', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, typeValue]);

  /** The create and update body for the connection chosen. */
  const settings = (v: SourceValues, connection: string, chosen = chosenType): SourceSettings => {
    const description = v.description.trim();
    const lists = { maskColumns: v.maskColumns, dropColumns: v.dropColumns, allowedObjects: v.allowedObjects, requiredPermissions: v.requiredPermissions };
    return {
      name: v.name.trim(),
      ...(description || editing ? { description } : {}),
      ...(chosen ? { type: chosen } : {}),
      connection,
      readOnly: v.readOnly,
      timeoutMs: Number(v.timeoutMs),
      maxRows: Number(v.maxRows),
      ...(v.masking !== '' ? { masking: v.masking as DataExplorerMasking } : {}),
      // A new source leaves empty lists out; an edit sends them so that clearing one takes effect
      ...(editing ? lists : Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length > 0))),
      ...(source?.exportPermissions ? { exportPermissions: source.exportPermissions } : {}),
      ...(v.audit !== '' ? { audit: v.audit === 'on' } : {}),
    };
  };

  /** Something the person typed (not what the dialog filled in by itself): closing asks first. */
  const typed = (): boolean => {
    const v = form.values;
    return (nameEdited.current && v.name !== '') || (Object.keys(initial) as (keyof SourceValues)[])
      .filter(key => key !== 'name' && key !== 'connection' && key !== 'connectionType')
      .some(key => JSON.stringify(v[key]) !== JSON.stringify(initial[key]));
  };

  /**
   * Shows a refusal of the server where it belongs: a field error under the fields it names, anything else (a stale
   * version, a source defined by code, a field this form does not have) as the dialog's message by throwing. Returns
   * after showing field errors only, so the dialog stays open.
   */
  const showRefusal = (error: unknown, absent: readonly string[] = []): false => {
    if (error instanceof SourceAdminError && (error.fields || error.code === 'exists')) {
      const fields = error.fields ?? { name: error.message };
      const left: string[] = [];
      let shown = false;
      for (const [key, message] of Object.entries(fields)) {
        if ((FIELD_KEYS as readonly string[]).includes(key) && !absent.includes(key)) { form.setServerError(key as keyof SourceValues, message); shown = true; }
        // A key the form has no input for (one the server does not take) is named, so it is never swallowed
        else left.push((FIELD_KEYS as readonly string[]).includes(key) ? message : `${key}: ${message}`);
      }
      if (shown && left.length === 0) return false;
      if (shown) throw new Error(left.join(' · '));
      if (error.fields && left.length) throw new Error([error.message, ...left.filter(text => !error.message.includes(text.replace(/^[^:]+: /, '')))].join(' · '));
    }
    throw error;
  };

  return { form, fit, chosenType, nameEdited, settings, typed, showRefusal };
}

/**
 * The fields of a data source: name (fixed when editing), description, a slot for the connection, the source type (asked
 * only when several fit), Read-only, and the collapsed group "Limits and protection" with rows, timeout, masking, audit,
 * and the lists of columns, objects and permissions.
 */
export function SourceFields({ form, fit, editing, nameEdited, connectionSlot, onTypeChange }: {
  form: FormState<SourceValues>;
  fit: readonly SourceType[];
  editing: boolean;
  nameEdited: { current: boolean };
  connectionSlot?: ReactNode;
  onTypeChange?: () => void;
}) {
  const { t } = useI18n();
  const wrong = LIMIT_KEYS.some(key => form.visibleError(key) !== undefined);
  const [opened, setOpened] = useState(false);
  // Closed until the person opens it, and open while something inside is wrong
  const open = opened || wrong;
  return (
    <>
      <FormField form={form} name="name" label={t('sources.name')} hint={editing ? undefined : t('sources.nameHint')} required>
        {props => (
          <input
            {...props}
            type="text"
            autoComplete="off"
            spellCheck={false}
            readOnly={editing}
            disabled={editing}
            onChange={event => {
              nameEdited.current = (event.target as HTMLInputElement).value !== '';
              props.onChange(event);
            }}
            className={INPUT_CLASS}
          />
        )}
      </FormField>
      <FormField form={form} name="description" label={t('sources.description')}>
        {props => <input {...props} type="text" autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      {connectionSlot}
      {fit.length > 1 && (
        <SelectField form={form} name="type" label={t('sources.sourceType')} required options={fit.map(type => ({ value: type.type, label: type.title }))} onValueChange={onTypeChange} />
      )}
      <div className="space-y-1">
        <Switch className={CHECK} checked={form.values.readOnly} onChange={on => form.setValue('readOnly', on)} label={t('sources.readOnly')} description={t('sources.readOnlyHint')} />
      </div>
      <details open={open} onToggle={event => setOpened(event.currentTarget.open)} className="rounded-lg border border-border px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-heading">{t('sources.limits')}</summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField form={form} name="maxRows" label={t('sources.maxRows')} required>
              {props => <input {...props} type="text" inputMode="numeric" autoComplete="off" className={INPUT_CLASS} />}
            </FormField>
            <FormField form={form} name="timeoutMs" label={t('sources.timeoutMs')} required>
              {props => <input {...props} type="text" inputMode="numeric" autoComplete="off" className={INPUT_CLASS} />}
            </FormField>
          </div>
          <SelectField
            form={form}
            name="masking"
            label={t('sources.masking')}
            options={[
              { value: '', label: t('sources.maskingDefault') },
              ...MASKING_MODES.map(mode => ({ value: mode, label: t(mode === 'strict' ? 'sources.maskingStrict' : mode === 'results' ? 'sources.maskingResults' : 'sources.maskingOff') })),
            ]}
          />
          <SelectField
            form={form}
            name="audit"
            label={t('sources.audit')}
            options={[
              { value: '', label: t('sources.auditDefault') },
              { value: 'on', label: t('sources.auditOn') },
              { value: 'off', label: t('sources.auditOff') },
            ]}
          />
          {LIST_KEYS.map(name => (
            <FormField key={name} form={form} name={name} label={t(`sources.${name}`)} hint={t('sources.listHint')}>
              {props => <CreatableMultiSelect existing={[]} id={props.id} width="full" value={form.values[name]} onChange={list => form.setValue(name, list)} />}
            </FormField>
          ))}
        </div>
      </details>
    </>
  );
}
