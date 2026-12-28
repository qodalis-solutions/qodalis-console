import { useEffect, useMemo, useState } from 'react';
import { ConnectionSelect, FormDialog, FormField, listConnectionChoices, useConsole, useKitApi } from '@qodalis/console-kit';
import { createManagedSource, testManagedSource, updateManagedSource, type ManagedSource, type SourceTestResult, type SourceType } from './api';
import { useI18n } from './i18n';
import { SourceFields, useSourceForm } from './SourceForm';

/**
 * Edits a stored data source in one step: the fields of the last step of "Add data source" (the same component), with
 * the connection it reads shown as a picker that can change it (and offers "New connection…"). Without `source` it adds
 * one in this single form (the page adds through the connection dialog instead). Test opens a provider on the chosen
 * connection before anything is saved. Save stays disabled while the form is invalid.
 */
export function SourceDialog({ types, source, taken, onSaved, onClose }: {
  types: readonly SourceType[];
  /** Edits this source (its name stays). */
  source?: ManagedSource;
  taken?: ReadonlySet<string>;
  /** Called with the saved source's name before the dialog closes. */
  onSaved: (name: string) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const api = useKitApi();
  const editing = source !== undefined;
  const connectionTypes = useMemo(() => [...new Set(types.flatMap(type => type.connectionTypes))], [types]);
  const { form, fit, chosenType, nameEdited, settings, showRefusal } = useSourceForm({ types, source, taken });
  // Which connection type each connection has: the source types that fit follow from it
  const [kinds, setKinds] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const connection = form.values.connection;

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
  const connectionType = kinds[connection] ?? '';
  useEffect(() => {
    if (form.values.connectionType !== connectionType) form.setValue('connectionType', connectionType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionType]);

  const labels = { name: t('sources.name'), connection: t('sources.connection'), type: t('sources.sourceType'), maxRows: t('sources.maxRows'), timeoutMs: t('sources.timeoutMs') };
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

  const save = async (v: typeof form.values) => {
    const body = settings(v, v.connection);
    try {
      if (source) await updateManagedSource(fetch, source.name, { ...body, name: source.name, expectedVersion: source.version });
      else await createManagedSource(fetch, body);
    } catch (error) {
      showRefusal(error);
      return;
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
      <SourceFields
        form={form}
        fit={fit}
        editing={editing}
        nameEdited={nameEdited}
        onTypeChange={() => setResult(null)}
        connectionSlot={(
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
        )}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void test()} disabled={!canTest || testing || form.saving} className="px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:opacity-60 disabled:cursor-not-allowed rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {testing ? t('sources.testing') : t('sources.test')}
        </button>
        {result && <p role={result.ok ? 'status' : 'alert'} className={`text-xs break-words ${result.ok ? 'text-success' : 'text-error'}`}>{result.text}</p>}
      </div>
    </FormDialog>
  );
}
