import { useMemo, useState } from 'react';
import { ReportTable, Select, SqlEditor, detectSqlDialect, errorText, toCompletionSchema, useApi, useAsync, useConfirm, type ReportColumn, type SelectItem } from '@qodalis/console-kit';
import { compileModel, datasetMode, getSchema, type CompiledQuery, type ReportDataset, type ReportDefinition, type ReportParameter, type ReportProvider, type ReportSource } from './api';
import { useI18n } from './i18n';
import { emptyModel, groupSources, inlineLiterals, missingParameters, sourceKey, sourceModes, sqlParameterNames, type DefinitionProblem } from './reportsView';
import { Alert, BUTTON, Field, INPUT, PRIMARY_BUTTON } from './ui';
import VisualQueryEditor from './VisualQueryEditor';

export interface DatasetPreview {
  loading: boolean;
  columns: ReportColumn[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  error?: string;
}

/** One dataset of the report: a source of a data provider, edited visually, as a query, or (a code source) not at all; its 200-row preview. */
export default function DatasetEditor({ dataset, index, draft, providers, sources, builderEnabled, onChange, onAddParameters, onRemove, preview, onPreview, problems, text }: {
  dataset: ReportDataset;
  index: number;
  draft: ReportDefinition;
  providers: ReportProvider[];
  sources: ReportSource[];
  builderEnabled: boolean;
  onChange: (next: ReportDataset) => void;
  onAddParameters: (parameters: ReportParameter[]) => void;
  onRemove: () => void;
  preview?: DatasetPreview;
  onPreview: () => void;
  problems: DefinitionProblem[];
  text: (p: DefinitionProblem | undefined) => string | null;
}) {
  const { t } = useI18n();
  const api = useApi();
  const { confirm, dialog } = useConfirm();
  const src = dataset.source;
  const mode = datasetMode(src);
  const info = sources.find(s => s.provider === src.provider && s.id === src.source);
  const language = (info?.language ?? 'sql').toLowerCase();
  const isSql = language === 'sql';
  const modes = sourceModes(info, builderEnabled);
  const needSchema = !!src.provider && !!src.source && (info ? info.capabilities.schema : true) && (mode === 'builder' || (mode === 'query' && isSql));
  const schema = useAsync(async () => (needSchema ? await getSchema(api, src.provider, src.source) : []), [api, src.provider, src.source, needSchema]);
  const dialect = detectSqlDialect({ name: src.source, dialect: info?.dialect });
  const completion = useMemo(
    () => toCompletionSchema(schema.data ? { tables: schema.data.map(tb => ({ ...tb, type: tb.type ?? 'table' })) } : null, dialect),
    [schema.data, dialect],
  );
  // A compiled text belongs to the model it was made from: it is not shown once the model changes
  const [compiled, setCompiled] = useState<(CompiledQuery & { of: unknown }) | null>(null);
  const [failure, setFailure] = useState<{ message: string; of: unknown } | null>(null);
  const [compiling, setCompiling] = useState(false);
  const model = src.model ?? null;
  const shown = compiled && compiled.of === model ? compiled : null;
  const compileError = failure && failure.of === model ? failure.message : null;

  // A dataset with problems (no column picked, an empty query...) would only be refused by the server
  const incomplete = problems.some(p => p.path === `datasets[${index}]` || p.path.startsWith(`datasets[${index}].`));
  const problemAt = (suffix: string) => text(problems.find(p => p.path === `datasets[${index}].${suffix}`));
  const compile = async () => {
    if (!src.model) return null;
    const of = src.model;
    setCompiling(true);
    setFailure(null);
    try {
      const result = await compileModel(api, src.provider, src.source, of);
      setCompiled({ ...result, of });
      return result;
    } catch (err) {
      setFailure({ message: errorText(err), of });
      return null;
    } finally {
      setCompiling(false);
    }
  };

  const convert = async () => {
    if (!src.model) return;
    const result = await compile();
    if (!result) return;
    const query = result.language.toLowerCase() === 'sql' ? inlineLiterals(result.query, result.parameters, info?.dialect) : result.query;
    onChange({ ...dataset, source: { provider: src.provider, source: src.source, query, ...(src.options ? { options: src.options } : {}) } });
  };

  const toVisual = () => {
    const go = () => onChange({ ...dataset, source: { provider: src.provider, source: src.source, model: emptyModel(), ...(src.options ? { options: src.options } : {}) } });
    if (src.query?.trim()) void confirm({ title: t('reports.dataset.toVisualTitle'), message: t('reports.dataset.toVisualMessage'), confirmLabel: t('reports.dataset.toVisual'), onConfirm: go });
    else go();
  };
  const toQuery = () => {
    if (src.model) void confirm({ title: t('reports.dataset.convertTitle'), message: t('reports.dataset.convertMessage'), confirmLabel: t('reports.dataset.convert'), onConfirm: convert });
  };

  // Switching source: the mode stays when the new source has it (a query only when the language is the same), else the first mode it has
  const chooseSource = (key: string) => {
    const next = sources.find(s => sourceKey(s.provider, s.id) === key);
    if (!next) return;
    const nextModes = sourceModes(next, builderEnabled);
    const base = { provider: next.provider, source: next.id };
    const sameLanguage = (next.language ?? 'sql').toLowerCase() === language;
    if (mode === 'builder' && nextModes.builder) onChange({ ...dataset, source: { ...base, model: emptyModel() } });
    else if (mode === 'query' && nextModes.query) onChange({ ...dataset, source: { ...base, query: sameLanguage ? (src.query ?? '') : '' } });
    else if (nextModes.query) onChange({ ...dataset, source: { ...base, query: '' } });
    else if (nextModes.builder) onChange({ ...dataset, source: { ...base, model: emptyModel() } });
    else onChange({ ...dataset, source: base });
  };

  const options = useMemo<SelectItem<string>[]>(() => {
    const items: SelectItem<string>[] = groupSources(providers, sources).map(g => ({
      label: g.provider.title,
      options: g.sources.map(s => ({
        value: sourceKey(s.provider, s.id),
        label: s.title,
        description: [s.description, s.dialect].filter(Boolean).join(' · ') || undefined,
      })),
    }));
    // A source the server no longer offers (or has not listed yet) still shows
    if (src.source && !info) items.push({ value: sourceKey(src.provider, src.source), label: src.source });
    return items;
  }, [providers, sources, src.provider, src.source, info]);

  const toAdd = missingParameters(info?.capabilities.params, draft.parameters);
  const declared = info?.capabilities.params ?? [];

  return (
    <fieldset className="border border-border rounded-lg p-3 space-y-3" data-dataset={dataset.id}>
      <legend className="px-1 text-xs text-muted">{t('reports.builder.datasetN', { n: index + 1 })}</legend>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`ds-id-${index}`} label={t('reports.dataset.id')} error={problemAt('id')} className="w-44">
          <input id={`ds-id-${index}`} value={dataset.id} onChange={e => onChange({ ...dataset, id: e.target.value })} className={`${INPUT} font-mono`} />
        </Field>
        <div className="text-xs space-y-1">
          <span className="block text-muted">{t('reports.dataset.source')}</span>
          <Select<string>
            label={t('reports.dataset.source')}
            size="md"
            width="auto"
            searchable
            placeholder={t('reports.dataset.pickSource')}
            value={src.provider && src.source ? sourceKey(src.provider, src.source) : null}
            onChange={chooseSource}
            options={options}
          />
          {sources.length === 0 && <p className="text-subtle">{t('reports.dataset.noSources')}</p>}
          {problemAt('source') && <p role="alert" className="text-error">{problemAt('source')}</p>}
        </div>
        {modes.builder && modes.query && (
          <div role="group" aria-label={t('reports.dataset.mode')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
            <button type="button" aria-pressed={mode === 'builder'} onClick={mode === 'builder' ? undefined : toVisual} className={`px-2.5 py-1 ${mode === 'builder' ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}>{t('reports.dataset.visual')}</button>
            <button type="button" aria-pressed={mode === 'query'} onClick={mode === 'query' ? undefined : toQuery} className={`px-2.5 py-1 ${mode === 'query' ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}>{isSql ? t('reports.dataset.sql') : t('reports.dataset.queryMode')}</button>
          </div>
        )}
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onRemove}>{t('reports.builder.remove')}</button>
      </div>

      {mode === 'none' && info && (
        <div className="space-y-2" data-testid="code-source">
          <Alert tone="info">{t('reports.dataset.handler', { handler: info.title })}{info.description ? ` ${info.description}` : ''}</Alert>
          {declared.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">{t('reports.dataset.declaredParams', { names: declared.map(p => p.key).join(', ') })}</span>
              <button type="button" className={BUTTON} disabled={toAdd.length === 0} onClick={() => onAddParameters(toAdd)}>{t('reports.dataset.addParams')}</button>
            </div>
          )}
        </div>
      )}

      {mode === 'query' && (
        <div className="space-y-1">
          {isSql ? (
            <SqlEditor
              value={src.query ?? ''}
              onChange={query => onChange({ ...dataset, source: { ...src, query } })}
              onRun={onPreview}
              dialect={dialect}
              schema={completion}
              ariaLabel={t('reports.dataset.query')}
              placeholder={t('reports.dataset.queryPlaceholder')}
              parameters={sqlParameterNames(draft.parameters)}
            />
          ) : (
            <div className="space-y-1">
              <p className="text-xs text-muted" data-testid="query-language">{t('reports.dataset.language', { language: info?.language ?? language })}</p>
              <textarea
                value={src.query ?? ''}
                onChange={e => onChange({ ...dataset, source: { ...src, query: e.target.value } })}
                aria-label={t('reports.dataset.queryOf', { language: info?.language ?? language })}
                rows={6}
                spellCheck={false}
                className={`${INPUT} font-mono`}
              />
            </div>
          )}
          {problemAt('query') && <p role="alert" className="text-xs text-error">{problemAt('query')}</p>}
          {isSql && draft.parameters.length > 0 && <p className="text-[11px] text-subtle">{t('reports.dataset.parametersHint', { names: sqlParameterNames(draft.parameters).map(n => `@${n}`).join(', ') })}</p>}
        </div>
      )}

      {src.model && (
        <div className="space-y-3">
          {schema.loading && !schema.data ? <p className="text-xs text-subtle">{t('reports.dataset.loadingSchema')}</p> : schema.error ? <Alert>{schema.error}</Alert> : (
            <VisualQueryEditor model={src.model} onChange={m => onChange({ ...dataset, source: { ...src, model: m } })} tables={schema.data ?? []} parameters={draft.parameters} />
          )}
          {(problemAt('table') || problemAt('columns') || problemAt('joins[0]') || problemAt('where[0]')) && (
            <p role="alert" className="text-xs text-error">{problemAt('table') ?? problemAt('columns') ?? problemAt('joins[0]') ?? problemAt('where[0]')}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} disabled={compiling || !src.model.from.table || src.model.columns.length === 0} onClick={() => void compile()}>{t('reports.dataset.showSql')}</button>
            {info?.capabilities.query !== false && (
              <button type="button" className={BUTTON} disabled={compiling || !src.model.from.table || src.model.columns.length === 0} onClick={toQuery}>{t('reports.dataset.convert')}</button>
            )}
          </div>
          {compileError && <Alert>{compileError}</Alert>}
          {shown && (
            <pre aria-label={t('reports.dataset.compiledSql')} data-testid="compiled-sql" className="text-xs font-mono bg-control border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">{shown.query}</pre>
          )}
        </div>
      )}

      <div className="space-y-2">
        <button type="button" className={PRIMARY_BUTTON} disabled={preview?.loading || incomplete} title={incomplete ? t('reports.dataset.previewIncomplete') : undefined} onClick={onPreview}>{preview?.loading ? t('reports.dataset.previewing') : t('reports.dataset.preview')}</button>
        {preview?.error && <Alert>{preview.error}</Alert>}
        {preview && !preview.error && !preview.loading && (
          <div className="space-y-1" data-testid="dataset-preview">
            <p className="text-[11px] text-subtle">{t('reports.dataset.previewRows', { count: preview.rows.length })}{preview.truncated ? ` · ${t('reports.dataset.previewTruncated')}` : ''}</p>
            <ReportTable columns={preview.columns} rows={preview.rows} pageSize={10} ariaLabel={t('reports.dataset.previewTable', { id: dataset.id })} />
          </div>
        )}
      </div>
      {dialog}
    </fieldset>
  );
}
