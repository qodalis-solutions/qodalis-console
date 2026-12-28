import { useEffect, useMemo, useState } from 'react';
import {
  ConnectionSelect, CreatableMultiSelect, FormDialog, FormField, INPUT_CLASS, SelectField, integer, listConnectionChoices, pattern, required, useConsole,
  useForm, useKitApi,
} from '@qodalis/console-kit';
import type { FormRules } from '@qodalis/console-kit';
import {
  SourceAdminError, createManagedSource, testManagedSource, updateManagedSource, MASKING_MODES,
  type DataExplorerMasking, type ManagedSource, type SourceSettings, type SourceTestResult, type SourceType,
} from './api';
import { useI18n } from './i18n';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** What a new source starts with: only reading, at most 1000 rows, 30 seconds. */
const DEFAULTS = { readOnly: true, maxRows: 1000, timeoutMs: 30000 } as const;

type Values = {
  name: string;
  description: string;
  connection: string;
  type: string;
  readOnly: boolean;
  maxRows: string;
  timeoutMs: string;
  masking: string;
  maskColumns: string[];
  dropColumns: string[];
  allowedObjects: string[];
  requiredPermissions: string[];
};

function initialValues(source?: ManagedSource): Values {
  return {
    name: source?.name ?? '',
    description: source?.description ?? '',
    connection: source?.connection ?? '',
    type: source?.type ?? '',
    readOnly: source?.readOnly ?? DEFAULTS.readOnly,
    maxRows: String(source?.maxRows ?? DEFAULTS.maxRows),
    timeoutMs: String(source?.timeoutMs ?? DEFAULTS.timeoutMs),
    masking: source?.masking ?? '',
    maskColumns: source?.maskColumns ?? [],
    dropColumns: source?.dropColumns ?? [],
    allowedObjects: source?.allowedObjects ?? [],
    requiredPermissions: source?.requiredPermissions ?? [],
  };
}

const TEXT_KEYS = ['name', 'description', 'connection', 'type', 'maxRows', 'timeoutMs', 'masking'] as const;
const CHECK = 'inline-flex items-center gap-2 text-xs text-text';

/**
 * Adds or edits a stored data source: name (fixed when editing), description, the connection it reads (a picker of the
 * connections the installed source plugins can open, with "New connection…"), the source type (asked only when several
 * fit the connection), Read-only, Rows at most and Timeout, and a collapsed "Access and masking" group. Test opens a
 * provider on the chosen connection before anything is saved. Save stays disabled while the form is invalid.
 */
export function SourceDialog({ types, source, onSaved, onClose }: {
  types: readonly SourceType[];
  /** Edits this source (its name stays). */
  source?: ManagedSource;
  /** Called with the saved source's name before the dialog closes. */
  onSaved: (name: string) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const api = useKitApi();
  const editing = source !== undefined;
  const connectionTypes = useMemo(() => [...new Set(types.flatMap(type => type.connectionTypes))], [types]);
  // Which connection type each connection has: the source types that fit follow from it
  const [kinds, setKinds] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const initial = useMemo(() => initialValues(source), [source]);

  const form = useForm<Values>({
    initial,
    rules: {
      name: editing ? [] : [required(), pattern(NAME_PATTERN, t('sources.nameInvalid'))],
      connection: [required()],
      maxRows: [required(), integer({ min: 1 })],
      timeoutMs: [required(), integer({ min: 1 })],
    } as FormRules<Values>,
    validate: values => {
      const kind = kinds[values.connection];
      const fit = kind ? types.filter(type => type.connectionTypes.includes(kind)) : [];
      return {
        connection: kind && fit.length === 0 ? t('sources.noTypeFits') : null,
        type: fit.length > 1 && values.type === '' ? { key: 'formRequired' } : null,
      };
    },
  });
  const connection = form.values.connection;
  const kind = kinds[connection];
  const fit = useMemo(() => (kind ? types.filter(type => type.connectionTypes.includes(kind)) : []), [kind, types]);
  // Sent only when several source types fit (the server picks the one that does when exactly one does); an edit keeps its own
  const chosenType = fit.length > 1 ? form.values.type : (source?.type ?? '');

  // A connection just created in the picker is not known yet: ask the server for the connections' types
  useEffect(() => {
    if (!connection || kinds[connection]) return;
    let current = true;
    listConnectionChoices(api, { types: connectionTypes }).then(
      choices => { if (current) setKinds(Object.fromEntries(choices.map(choice => [choice.name, choice.type]))); },
      () => {},
    );
    return () => { current = false; };
  }, [api, connection, connectionTypes, kinds]);
  // A type that stopped fitting is dropped
  const typeValue = form.values.type;
  useEffect(() => {
    if (typeValue !== '' && fit.length > 0 && !fit.some(candidate => candidate.type === typeValue)) form.setValue('type', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, typeValue]);

  const labels = {
    name: t('sources.name'), connection: t('sources.connection'), type: t('sources.sourceType'), maxRows: t('sources.maxRows'), timeoutMs: t('sources.timeoutMs'),
  };
  const canTest = connection !== '' && fit.length > 0 && (fit.length === 1 || chosenType !== '');

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const answer: SourceTestResult = await testManagedSource(fetch, { connection, ...(chosenType ? { type: chosenType } : {}) });
      const detail = [answer.serverVersion ? t('sources.testVersion', { version: answer.serverVersion }) : '', answer.latencyMs !== undefined ? `${answer.latencyMs} ms` : ''].filter(Boolean).join(' · ');
      if (!answer.ok) setResult({ ok: false, text: [t('sources.testFailed'), answer.message].filter(Boolean).join(': ') });
      else setResult({ ok: true, text: [answer.level === 'reachable' ? t('sources.testReachable') : t('sources.testOk'), detail].filter(Boolean).join(' · ') });
    } catch (error) {
      setResult({ ok: false, text: `${t('sources.testFailed')}: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setTesting(false);
    }
  };

  const save = async (v: Values) => {
    const description = v.description.trim();
    const lists = { maskColumns: v.maskColumns, dropColumns: v.dropColumns, allowedObjects: v.allowedObjects, requiredPermissions: v.requiredPermissions };
    const body: SourceSettings = {
      name: v.name.trim(),
      ...(description || editing ? { description } : {}),
      ...(chosenType ? { type: chosenType } : {}),
      connection: v.connection,
      readOnly: v.readOnly,
      timeoutMs: Number(v.timeoutMs),
      maxRows: Number(v.maxRows),
      ...(v.masking !== '' ? { masking: v.masking as DataExplorerMasking } : {}),
      // A new source leaves empty lists out; an edit sends them so that clearing one takes effect
      ...(editing ? lists : Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length > 0))),
      ...(source?.exportPermissions ? { exportPermissions: source.exportPermissions } : {}),
      ...(source?.audit !== undefined ? { audit: source.audit } : {}),
    };
    try {
      if (source) await updateManagedSource(fetch, source.name, { ...body, name: source.name, expectedVersion: source.version });
      else await createManagedSource(fetch, body);
    } catch (error) {
      if (error instanceof SourceAdminError && (error.fields || error.code === 'exists')) {
        const fields = error.fields ?? { name: error.message };
        let shown = false;
        for (const [key, message] of Object.entries(fields)) {
          if ((TEXT_KEYS as readonly string[]).includes(key)) { form.setServerError(key as keyof Values, message); shown = true; }
        }
        if (shown) return;
      }
      throw error;
    }
    await onSaved(body.name);
    onClose();
  };

  return (
    <FormDialog
      title={editing ? t('sources.editTitle', { name: source.name }) : t('sources.addTitle')}
      size="lg"
      onClose={onClose}
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={editing ? t('sources.save') : t('sources.create')}
      cancelLabel={t('sources.cancel')}
    >
      <FormField form={form} name="name" label={labels.name} hint={t('sources.nameHint')} required>
        {props => <input {...props} type="text" autoComplete="off" spellCheck={false} readOnly={editing} disabled={editing} autoFocus={!editing} className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="description" label={t('sources.description')}>
        {props => <input {...props} type="text" autoComplete="off" className={INPUT_CLASS} />}
      </FormField>
      <FormField form={form} name="connection" label={labels.connection} hint={t('sources.connectionHint')} required>
        {props => (
          <ConnectionSelect
            id={props.id}
            value={props.value}
            types={connectionTypes}
            allowDefault={false}
            invalid={props['aria-invalid']}
            aria-describedby={props['aria-describedby']}
            onBlur={props.onBlur}
            onChange={name => { form.setValue('connection', name); setResult(null); }}
          />
        )}
      </FormField>
      {fit.length > 1 && (
        <SelectField form={form} name="type" label={labels.type} required options={fit.map(type => ({ value: type.type, label: type.title }))} onValueChange={() => setResult(null)} />
      )}
      <div className="space-y-1">
        <label className={CHECK}>
          <input type="checkbox" className="accent-primary" checked={form.values.readOnly} onChange={event => form.setValue('readOnly', event.target.checked)} />
          {t('sources.readOnly')}
        </label>
        <p className="text-xs text-subtle">{t('sources.readOnlyHint')}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField form={form} name="maxRows" label={labels.maxRows} required>
          {props => <input {...props} type="text" inputMode="numeric" autoComplete="off" className={INPUT_CLASS} />}
        </FormField>
        <FormField form={form} name="timeoutMs" label={labels.timeoutMs} required>
          {props => <input {...props} type="text" inputMode="numeric" autoComplete="off" className={INPUT_CLASS} />}
        </FormField>
      </div>
      <details className="rounded-lg border border-border px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-heading">{t('sources.advanced')}</summary>
        <div className="mt-3 space-y-3">
          <SelectField
            form={form}
            name="masking"
            label={t('sources.masking')}
            options={[
              { value: '', label: t('sources.maskingDefault') },
              ...MASKING_MODES.map(mode => ({ value: mode, label: t(mode === 'strict' ? 'sources.maskingStrict' : mode === 'results' ? 'sources.maskingResults' : 'sources.maskingOff') })),
            ]}
          />
          {(['maskColumns', 'dropColumns', 'allowedObjects', 'requiredPermissions'] as const).map(name => (
            <FormField key={name} form={form} name={name} label={t(`sources.${name}`)} hint={t('sources.listHint')}>
              {props => <CreatableMultiSelect existing={[]} id={props.id} width="full" value={form.values[name]} onChange={list => form.setValue(name, list)} />}
            </FormField>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void test()} disabled={!canTest || testing || form.saving} className="px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:opacity-60 disabled:cursor-not-allowed rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {testing ? t('sources.testing') : t('sources.test')}
        </button>
        {result && <p role={result.ok ? 'status' : 'alert'} className={`text-xs break-words ${result.ok ? 'text-success' : 'text-error'}`}>{result.text}</p>}
      </div>
    </FormDialog>
  );
}
