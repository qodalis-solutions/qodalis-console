import { useMemo, useState } from 'react';
import { ReportTable, Select, SqlEditor, detectSqlDialect, errorText, toCompletionSchema, useApi, useAsync, useConfirm, type ReportColumn } from '@qodalis/console-kit';
import { compileModel, getSchema, type ReportDataset, type ReportDefinition, type ReportSource } from './api';
import { useI18n } from './i18n';
import { emptyModel, inlineLiterals, sqlParameterNames, type DefinitionProblem } from './reportsView';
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

/** One dataset of the report: Visual or SQL mode, its 200-row preview. */
export default function DatasetEditor({ dataset, index, draft, sources, builderEnabled, onChange, onRemove, preview, onPreview, problems, text }: {
  dataset: ReportDataset;
  index: number;
  draft: ReportDefinition;
  sources: ReportSource[];
  builderEnabled: boolean;
  onChange: (next: ReportDataset) => void;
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
  const sourceName = src.kind === 'handler' ? '' : src.source;
  const sqlSources = sources.filter(s => s.language.toLowerCase() === 'sql');
  const visualSources = sqlSources.filter(s => s.builder);
  const source = sources.find(s => s.name === sourceName);
  const dialect = source?.dialect;
  const schema = useAsync(async () => (sourceName && src.kind !== 'handler' ? await getSchema(api, sourceName) : []), [api, sourceName]);
  const completion = useMemo(
    () => toCompletionSchema(schema.data ? { tables: schema.data.map(tb => ({ ...tb, type: tb.type ?? 'table' })) } : null, source ? detectSqlDialect({ name: source.name, dialect: source.dialect }) : 'standard'),
    [schema.data, source],
  );
  // A compiled text belongs to the model it was made from: it is not shown once the model changes
  const [compiled, setCompiled] = useState<{ sql: string; bound: unknown; of: unknown } | null>(null);
  const [failure, setFailure] = useState<{ message: string; of: unknown } | null>(null);
  const [compiling, setCompiling] = useState(false);
  const model = src.kind === 'builder' ? src.model : null;
  const sql = compiled && compiled.of === model ? compiled : null;
  const compileError = failure && failure.of === model ? failure.message : null;

  // A dataset with problems (no column picked, an empty query...) would only be refused by the server
  const incomplete = problems.some(p => p.path === `datasets[${index}]` || p.path.startsWith(`datasets[${index}].`));
  const problemAt = (suffix: string) => text(problems.find(p => p.path === `datasets[${index}].${suffix}`));
  const compile = async () => {
    if (src.kind !== 'builder') return null;
    setCompiling(true);
    setFailure(null);
    try {
      const result = await compileModel(api, src.source, src.model);
      setCompiled({ sql: result.sql, bound: result.parameters, of: src.model });
      return result;
    } catch (err) {
      setFailure({ message: errorText(err), of: src.model });
      return null;
    } finally {
      setCompiling(false);
    }
  };

  const convert = async () => {
    if (src.kind !== 'builder') return;
    const result = await compile();
    if (!result) return;
    onChange({ ...dataset, source: { kind: 'query', source: src.source, query: inlineLiterals(result.sql, result.parameters, dialect) } });
  };

  const toVisual = () => {
    if (src.kind !== 'query') return;
    const go = () => onChange({ ...dataset, source: { kind: 'builder', source: visualSources.some(s => s.name === src.source) ? src.source : (visualSources[0]?.name ?? ''), model: emptyModel() } });
    if (src.query.trim()) void confirm({ title: t('reports.dataset.toVisualTitle'), message: t('reports.dataset.toVisualMessage'), confirmLabel: t('reports.dataset.toVisual'), onConfirm: go });
    else go();
  };
  const toSql = () => {
    if (src.kind === 'builder') void confirm({ title: t('reports.dataset.convertTitle'), message: t('reports.dataset.convertMessage'), confirmLabel: t('reports.dataset.convert'), onConfirm: convert });
  };

  const chooseSource = (name: string) => {
    if (src.kind === 'query') onChange({ ...dataset, source: { ...src, source: name } });
    else if (src.kind === 'builder') onChange({ ...dataset, source: { ...src, source: name, model: emptyModel() } });
  };
  const pickable = src.kind === 'builder' ? visualSources : sqlSources;

  return (
    <fieldset className="border border-border rounded-lg p-3 space-y-3" data-dataset={dataset.id}>
      <legend className="px-1 text-xs text-muted">{t('reports.builder.datasetN', { n: index + 1 })}</legend>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`ds-id-${index}`} label={t('reports.dataset.id')} error={problemAt('id')} className="w-44">
          <input id={`ds-id-${index}`} value={dataset.id} onChange={e => onChange({ ...dataset, id: e.target.value })} className={`${INPUT} font-mono`} />
        </Field>
        {src.kind !== 'handler' && (
          <div className="text-xs space-y-1">
            <span className="block text-muted">{t('reports.dataset.source')}</span>
            <Select<string>
              label={t('reports.dataset.source')}
              size="md"
              width="auto"
              placeholder={t('reports.dataset.pickSource')}
              value={sourceName || null}
              onChange={chooseSource}
              options={pickable.map(s => ({ value: s.name, label: s.dialect ? `${s.name} (${s.dialect})` : s.name }))}
            />
            {problemAt('source') && <p role="alert" className="text-error">{problemAt('source')}</p>}
          </div>
        )}
        {src.kind !== 'handler' && (
          <div role="group" aria-label={t('reports.dataset.mode')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
            <button type="button" aria-pressed={src.kind === 'builder'} disabled={!builderEnabled || visualSources.length === 0} title={!builderEnabled ? t('reports.dataset.noBuilder') : undefined} onClick={toVisual} className={`px-2.5 py-1 disabled:opacity-50 ${src.kind === 'builder' ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}>{t('reports.dataset.visual')}</button>
            <button type="button" aria-pressed={src.kind === 'query'} onClick={toSql} className={`px-2.5 py-1 ${src.kind === 'query' ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}>{t('reports.dataset.sql')}</button>
          </div>
        )}
        <button type="button" className={`${BUTTON} ml-auto`} onClick={onRemove}>{t('reports.builder.remove')}</button>
      </div>

      {src.kind === 'handler' && <Alert tone="info">{t('reports.dataset.handler', { handler: src.handler })}</Alert>}

      {src.kind === 'query' && (
        <div className="space-y-1">
          <SqlEditor
            value={src.query}
            onChange={query => onChange({ ...dataset, source: { ...src, query } })}
            onRun={onPreview}
            dialect={source ? detectSqlDialect({ name: source.name, dialect: source.dialect }) : 'standard'}
            schema={completion}
            ariaLabel={t('reports.dataset.query')}
            placeholder={t('reports.dataset.queryPlaceholder')}
            parameters={sqlParameterNames(draft.parameters)}
          />
          {problemAt('query') && <p role="alert" className="text-xs text-error">{problemAt('query')}</p>}
          {draft.parameters.length > 0 && <p className="text-[11px] text-subtle">{t('reports.dataset.parametersHint', { names: sqlParameterNames(draft.parameters).map(n => `@${n}`).join(', ') })}</p>}
        </div>
      )}

      {src.kind === 'builder' && (
        <div className="space-y-3">
          {schema.loading && !schema.data ? <p className="text-xs text-subtle">{t('reports.dataset.loadingSchema')}</p> : schema.error ? <Alert>{schema.error}</Alert> : (
            <VisualQueryEditor model={src.model} onChange={m => onChange({ ...dataset, source: { ...src, model: m } })} tables={schema.data ?? []} parameters={draft.parameters} />
          )}
          {(problemAt('table') || problemAt('columns') || problemAt('joins[0]') || problemAt('where[0]')) && (
            <p role="alert" className="text-xs text-error">{problemAt('table') ?? problemAt('columns') ?? problemAt('joins[0]') ?? problemAt('where[0]')}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} disabled={compiling || !src.model.from.table || src.model.columns.length === 0} onClick={() => void compile()}>{t('reports.dataset.showSql')}</button>
            <button type="button" className={BUTTON} disabled={compiling || !src.model.from.table || src.model.columns.length === 0} onClick={toSql}>{t('reports.dataset.convert')}</button>
          </div>
          {compileError && <Alert>{compileError}</Alert>}
          {sql && (
            <pre aria-label={t('reports.dataset.compiledSql')} data-testid="compiled-sql" className="text-xs font-mono bg-control border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">{sql.sql}</pre>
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
