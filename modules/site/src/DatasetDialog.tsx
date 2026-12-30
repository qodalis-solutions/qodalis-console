import { useMemo, useState } from 'react';
import { FormDialog, FormField, Select, SelectField, maxLength, required, useApi, useAsync, useForm } from '@qodalis/console-kit';
import { createDataset, errorBody, getDataExplorerSources, testDataset, updateDataset, type CollectionFieldType, type Dataset, type DatasetTestResult } from './api';
import {
  columnsFromFields, columnsFromTest, FIELD_TYPES, hasSeveralStatements, keyOutsideFields, MAX_FIELDS, MAX_LABEL, MAX_NAME, MAX_QUERY, toInput, validColumnName, validateColumns, validateId, type ColumnDraft,
} from './dataView';
import { hasField, useErrorText } from './errors';
import { useI18n, type MessageKey } from './i18n';
import RowsTable from './RowsTable';
import { BUTTON, Check, INPUT, TEXTAREA } from './ui';

type Values = { id: string; name: string; source: string; query: string; keyField: string; fields: ColumnDraft[] };

/** Create (no `dataset`) or edit a data set: its source and query, a test, and which columns are public fields. */
export default function DatasetDialog({ dataset, onClose, onSaved, onNoExplorer }: {
  dataset?: Dataset;
  onClose: () => void;
  onSaved: (dataset: Dataset, created: boolean) => void;
  /** The server answered 409 `no_data_explorer`: the data sets section explains it. */
  onNoExplorer: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const editing = !!dataset;
  // The sources the person may use (the data explorer lists only those)
  const sources = useAsync(() => getDataExplorerSources(api), [api]);
  const [result, setResult] = useState<DatasetTestResult | null>(null);
  const [tested, setTested] = useState<{ source: string; query: string } | null>(editing ? { source: dataset.source, query: dataset.query } : null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const problem = (key: MessageKey, vars?: Record<string, string | number>) => t(key, vars);
  const form = useForm<Values>({
    initial: {
      id: dataset?.id ?? '', name: dataset?.name ?? '', source: dataset?.source ?? '', query: dataset?.query ?? '', keyField: dataset?.keyField ?? '',
      fields: dataset ? columnsFromFields(dataset.fields) : [],
    },
    rules: {
      id: editing ? [] : [required(), v => { const p = validateId(v); return p === 'pattern' ? problem('site.data.problem.idPattern') : null; }],
      name: [required(), maxLength(MAX_NAME)],
      source: [required()],
      query: [required(), v => (v.length > MAX_QUERY ? problem('site.data.problem.queryLong', { max: MAX_QUERY }) : hasSeveralStatements(v) ? problem('site.data.problem.queryStatements') : null)],
    },
    validate: v => ({
      fields: ((p) => (p === 'none' ? problem('site.data.problem.fieldsNone') : p === 'tooMany' ? problem('site.data.problem.fieldsMany', { max: MAX_FIELDS }) : v.fields.some(c => c.selected && c.label.trim().length > MAX_LABEL) ? problem('site.data.problem.labelLong', { max: MAX_LABEL }) : null))(validateColumns(v.fields)),
      keyField: keyOutsideFields(v.keyField, v.fields) ? problem('site.data.problem.keyOutside') : null,
    }),
  });
  const v = form.values;
  const stale = tested !== null && (v.source !== tested.source || v.query.trim() !== tested.query.trim());
  const sourceOptions = useMemo(() => {
    const names = (sources.data ?? []).map(s => ({ value: s.name, label: s.description ? `${s.name} (${s.description})` : s.name }));
    // A stored source the person may not use any more stays visible
    if (dataset && !names.some(o => o.value === dataset.source)) names.unshift({ value: dataset.source, label: dataset.source });
    return names;
  }, [sources.data, dataset]);
  const keyOptions = v.fields.filter(c => c.selected).map(c => ({ value: c.name, label: c.name }));

  const patchColumn = (name: string, patch: Partial<ColumnDraft>) => {
    const fields = v.fields.map(c => (c.name === name ? { ...c, ...patch } : c));
    form.setValue('fields', fields);
    // Unticking the key column leaves no key
    if (patch.selected === false && v.keyField === name) form.setValue('keyField', '');
  };

  const runTest = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await testDataset(api, { source: v.source, query: v.query.trim() });
      setResult(res);
      setTested({ source: v.source, query: v.query.trim() });
      const next = columnsFromTest(res, v.fields);
      form.setValue('fields', next);
      if (v.keyField && !next.some(c => c.selected && c.name === v.keyField)) form.setValue('keyField', '');
    } catch (err) {
      const body = errorBody(err);
      if (body?.code === 'no_data_explorer') return onNoExplorer();
      if (body?.status === 403) return void form.setServerError('source', t('site.data.errors.sourceForbidden'));
      if (body?.code === 'query_failed') setTestError(t('site.data.testFailed', { message: body.error ?? '' }));
      else if (body?.field === 'source') form.setServerError('source', body.error ?? errorText(err));
      else setTestError(`${t('site.data.testError')}: ${errorText(err)}`);
    } finally {
      setTesting(false);
    }
  };

  const save = async (values: Values) => {
    const input = toInput(values);
    try {
      const saved = dataset ? await updateDataset(api, dataset.id, input) : await createDataset(api, { id: values.id, ...input });
      onSaved(saved, !dataset);
    } catch (err) {
      const body = errorBody(err);
      if (body?.code === 'no_data_explorer') return onNoExplorer();
      if (body?.status === 403) return void form.setServerError('source', t('site.data.errors.sourceForbidden'));
      if (body?.code === 'conflict' && !dataset) return void form.setServerError('id', t('site.data.errors.idTaken'));
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  const labels = { id: t('site.data.datasetId'), name: t('site.data.datasetName'), source: t('site.data.datasetSource'), query: t('site.data.queryLabel'), fields: t('site.data.publicFields'), keyField: t('site.data.datasetKey') };
  const canTest = v.source !== '' && v.query.trim() !== '' && !hasSeveralStatements(v.query) && !testing;
  const fieldsError = v.fields.length > 0 ? form.errors.fields : undefined;
  const typeOptions = FIELD_TYPES.map(type => ({ value: type, label: t(`site.data.type.${type}` as MessageKey) }));

  return (
    <FormDialog
      onClose={onClose}
      title={editing ? t('site.data.datasetEditTitle', { name: dataset.name }) : t('site.data.datasetNewTitle')}
      size="lg"
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={t('site.data.save')}
      cancelLabel={t('site.data.cancel')}
    >
      <FormField form={form} name="id" label={t('site.data.datasetId')} hint={t('site.data.idHint')} required>
        {p => <input {...p} className={`${INPUT} font-mono`} disabled={editing} autoFocus={!editing} autoComplete="off" spellCheck={false} />}
      </FormField>
      <FormField form={form} name="name" label={t('site.data.datasetName')} hint={t('site.data.nameHint')} required>
        {p => <input {...p} className={INPUT} autoFocus={editing} autoComplete="off" />}
      </FormField>
      {sources.data && sourceOptions.length === 0 ? (
        <div role="note" className="space-y-1 text-xs bg-control rounded-lg p-3">
          <p className="font-medium text-heading">{t('site.data.noSources')}</p>
          <p className="text-muted">{t('site.data.noSourcesHint')}</p>
        </div>
      ) : (
        <SelectField form={form} name="source" label={t('site.data.datasetSource')} hint={t('site.data.sourceHint')} required options={sourceOptions} loading={sources.loading} />
      )}
      <FormField form={form} name="query" label={t('site.data.queryLabel')} hint={t('site.data.queryHint')} required>
        {p => <textarea {...p} rows={6} className={TEXTAREA} autoComplete="off" spellCheck={false} />}
      </FormField>
      <div className="space-y-2">
        <button type="button" className={BUTTON} disabled={!canTest} onClick={() => void runTest()}>{testing ? t('site.data.testing') : t('site.data.test')}</button>
        {testError && <p role="alert" className="text-xs text-error break-words">{testError}</p>}
        {!result && !testError && v.fields.length === 0 && <p className="text-xs text-muted">{t('site.data.testNeeded')}</p>}
        {stale && !testError && <p role="note" className="text-xs text-muted">{t('site.data.testStale')}</p>}
        {result && <RowsTable label={t('site.data.testResult', { count: result.columns.length })} columns={result.columns} rows={result.rows} />}
      </div>
      {v.fields.length > 0 && (
        <fieldset className="space-y-2" aria-describedby={fieldsError ? `${form.fieldId('fields')}-error` : undefined}>
          <legend className="text-sm font-medium text-heading">{t('site.data.publicFields')}</legend>
          <p className="text-xs text-muted">{t('site.data.publicFieldsHint')}</p>
          <ul className="space-y-1">
            {v.fields.map(c => {
              const valid = validColumnName(c.name);
              return (
                <li key={c.name} className="grid gap-2 sm:grid-cols-[minmax(8rem,1fr)_minmax(8rem,1fr)_9rem] items-center">
                  <div className="min-w-0">
                    <Check label={c.name} checked={c.selected} disabled={!valid} onChange={on => patchColumn(c.name, { selected: on })} />
                    {!valid && <p className="text-xs text-muted">{t('site.data.columnInvalid')}</p>}
                  </div>
                  {c.selected && (
                    <>
                      <input aria-label={t('site.data.columnLabel', { name: c.name })} className={INPUT} value={c.label} onChange={e => patchColumn(c.name, { label: e.target.value })} autoComplete="off" />
                      <Select<CollectionFieldType> label={t('site.data.columnType', { name: c.name })} size="md" width="full" value={c.type} onChange={type => patchColumn(c.name, { type })} options={typeOptions} />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {fieldsError && <p id={`${form.fieldId('fields')}-error`} role="alert" className="text-xs text-error">{typeof fieldsError === 'string' ? fieldsError : ''}</p>}
        </fieldset>
      )}
      {v.fields.length > 0 && (
        <SelectField form={form} name="keyField" label={t('site.data.datasetKey')} hint={t('site.data.keyHint')} options={keyOptions} onClear={() => undefined} />
      )}
    </FormDialog>
  );
}
