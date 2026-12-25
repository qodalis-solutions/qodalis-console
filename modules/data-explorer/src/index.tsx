import './styles.css';
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  SearchBox,
  Badge, ErrorBoundary, MultiSelect, ErrorState, PageHeader, Pagination, Select, Skeleton, SkeletonGroup, SkeletonList, Spinner, defineExtension, pageSlice,
  SqlEditor, detectSqlDialect, toCompletionSchema, type SqlDialectName,
  useAsync, useClampPage, useConsole, useKitText, useQueryPaging, useQueryParams, serverPluginMarketplaceHref, useTranslations,
} from '@qodalis/console-kit';
import {
  executeDataExplorerQuery, getDataExplorerSchema, getDataExplorerSchemaPage, getDataExplorerSources,
  type DataExplorerResult, type DataExplorerSchema, type DataExplorerSource, type QueryOutcome,
} from './api';
import { messages } from './messages';
import {
  ITEM_TYPES, PARAMETER_TYPES, buildParameters, loadParameters, parameterProblems, queryParameterNames, saveParameters, withDetectedNames,
  type ParameterRow, type ParameterType,
} from './parameters';
import { tableQuery, toResultTable } from './resultTable';
import { SERVER_PLUGIN } from './serverPlugin';

const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40';
const useI18n = () => useTranslations(messages);

/** The source in the extension's path (`/?source=demo`), if any. */
export function sourceOf(path: string): string | null {
  const query = path.split('#')[0].split('?')[1] ?? '';
  return new URLSearchParams(query).get('source');
}

const PRIMARY_BUTTON = 'px-4 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-40';

/** The whole schema of a SQL source, loaded for the editor's completion (the panel pages its own view). */
type SchemaState = { status: 'loading' } | { status: 'loaded'; schema: DataExplorerSchema | null } | { status: 'error'; message: string };

function SourceBadges({ source }: { source: DataExplorerSource }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="neutral">{source.language}</Badge>
      {source.dialect && <Badge variant="neutral">{source.dialect}</Badge>}
      {source.readOnly === true && <Badge variant="info">{t('dataExplorer.readOnly')}</Badge>}
      {source.readOnly === false && <Badge variant="warning">{t('dataExplorer.writable')}</Badge>}
      {source.canExport === true && <Badge variant="success">{t('dataExplorer.canExport')}</Badge>}
    </span>
  );
}

/** The reader's time zone as shown next to a date-and-time value ("Europe/Bucharest"). */
const localZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** The value control of a row, fitting its type (a text field, a number field, a Yes/No toggle, a date input, chips for a list; none for null). */
function ParameterValue({ row, invalid, errorId, onChange }: { row: ParameterRow; invalid: boolean; errorId: string | undefined; onChange: (patch: Partial<ParameterRow>) => void }) {
  const { t } = useI18n();
  const label = t('dataExplorer.parameterValue');
  const aria = { 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? errorId : undefined } as const;
  const input = `w-full min-w-[8rem] px-2 py-1 text-xs font-mono bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error`;
  switch (row.type) {
    case 'boolean': {
      const on = row.value === 'true';
      return (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          onClick={() => onChange({ value: on ? 'false' : 'true' })}
          className={`${BUTTON} min-w-[4rem] ${on ? 'ring-1 ring-primary/50' : ''}`}
        >
          {on ? t('dataExplorer.yes') : t('dataExplorer.no')}
        </button>
      );
    }
    case 'null':
      return <span className="text-xs text-subtle italic">{t('dataExplorer.nullHint')}</span>;
    case 'list':
      return (
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[12rem]">
          <MultiSelect
            label={label}
            size="sm"
            width="full"
            className="flex-1 min-w-[10rem]"
            options={(row.items ?? []).map(item => ({ value: item, label: item }))}
            value={row.items ?? []}
            onChange={items => onChange({ items })}
            searchable
            onCreate={text => (text.trim() ? text.trim() : undefined)}
            placeholder={t('dataExplorer.listPlaceholder')}
            invalid={invalid}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
          />
          <Select
            label={t('dataExplorer.parameterItemType')}
            size="sm"
            width="auto"
            options={ITEM_TYPES.map(type => ({ value: type, label: t(`dataExplorer.ptype_${type}`) }))}
            value={row.itemType ?? 'text'}
            onChange={itemType => onChange({ itemType })}
          />
        </div>
      );
    case 'date':
      return <input type="date" aria-label={label} value={row.value} onChange={e => onChange({ value: e.target.value })} className={input} {...aria} />;
    case 'datetime':
      return (
        <span className="flex items-center gap-2 flex-1 min-w-[12rem]">
          <input type="datetime-local" step={1} aria-label={label} value={row.value} onChange={e => onChange({ value: e.target.value })} className={input} {...aria} />
          <span className="shrink-0 text-[10px] text-subtle">{t('dataExplorer.timeZone', { zone: localZone() })}</span>
        </span>
      );
    case 'number':
    case 'integer':
      return (
        <input
          type="text"
          inputMode={row.type === 'integer' ? 'numeric' : 'decimal'}
          aria-label={label}
          placeholder={label}
          value={row.value}
          onChange={e => onChange({ value: e.target.value })}
          className={input}
          {...aria}
        />
      );
    default:
      return <input aria-label={label} placeholder={label} value={row.value} onChange={e => onChange({ value: e.target.value })} className={input} {...aria} />;
  }
}

/**
 * The collapsible "Parameters" panel of a SQL source: a row per `@name` placeholder of the query (rows for names found
 * in the query are added by the page) with the name, a type and a value fitting the type; see `typedParameterValue`.
 */
function ParametersPanel({ rows, onChange }: { rows: ParameterRow[]; onChange: (rows: ParameterRow[]) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const baseId = useId();
  const set = rows.filter(r => r.name.trim()).length;
  const problems = parameterProblems(rows);
  const update = (index: number, patch: Partial<ParameterRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch, auto: false } : row)));
  const changeType = (index: number, type: ParameterType) => {
    const row = rows[index];
    const keep = ['text', 'number', 'integer'].includes(row.type) && ['text', 'number', 'integer'].includes(type);
    update(index, {
      type,
      value: type === 'boolean' ? 'false' : keep ? row.value : '',
      items: type === 'list' ? row.items ?? [] : row.items,
      itemType: type === 'list' ? row.itemType ?? 'text' : row.itemType,
    });
  };
  const input = 'w-full px-2 py-1 text-xs font-mono bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';
  return (
    <div className="border border-border rounded-lg">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-text text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
      >
        <span aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="font-medium">{t('dataExplorer.parameters')}</span>
        {set > 0 && <span className="text-subtle">{t('dataExplorer.parametersSet', { count: set })}</span>}
        {problems.length > 0 && <span className="text-error">!</span>}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2">
          <p className="text-xs text-subtle">{t('dataExplorer.parametersHint')}</p>
          {rows.map((row, i) => {
            const problem = problems.find(p => p.index === i);
            const errorId = `${baseId}-${i}-error`;
            return (
              <div key={i} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label={t('dataExplorer.parameterName')} placeholder={t('dataExplorer.parameterName')} value={row.name} onChange={e => update(i, { name: e.target.value })} className={`${input} sm:max-w-[10rem]`} />
                  <Select
                    label={t('dataExplorer.parameterType')}
                    size="sm"
                    width="auto"
                    options={PARAMETER_TYPES.map(type => ({ value: type, label: t(`dataExplorer.ptype_${type}`) }))}
                    value={row.type}
                    onChange={type => changeType(i, type)}
                  />
                  <ParameterValue row={row} invalid={!!problem} errorId={problem ? errorId : undefined} onChange={patch => update(i, patch)} />
                  <button
                    type="button"
                    aria-label={t('dataExplorer.removeParameter', { name: row.name || String(i + 1) })}
                    onClick={() => onChange(rows.filter((_, j) => j !== i))}
                    className="shrink-0 px-2 py-1 text-xs text-muted hover:text-text rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    ✕
                  </button>
                </div>
                {problem && (
                  <p id={errorId} role="alert" className="text-xs text-error break-words">
                    {t(`dataExplorer.${problem.problem}`, { item: problem.item ?? '' })}
                  </p>
                )}
              </div>
            );
          })}
          <button type="button" onClick={() => onChange([...rows, { name: '', type: 'text', value: '' }])} className={BUTTON}>{t('dataExplorer.addParameter')}</button>
        </div>
      )}
    </div>
  );
}

/** Place of the page (the sources on the left, the query editor on the right) while the sources load. */
function ExplorerSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-4">
      <div className="space-y-2">
        <Skeleton className="h-2.5 w-16" />
        {[0, 1, 2].map(i => (
          <div key={i} className="p-3 rounded-xl border border-border bg-surface space-y-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-2.5 w-full" />
            <Skeleton className="h-4 w-20 rounded-full" />
          </div>
        ))}
      </div>
      <div className="bg-surface border border-border rounded-xl p-4 space-y-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-7 w-20 rounded-lg ml-auto" />
      </div>
    </SkeletonGroup>
  );
}

/**
 * The source's tables, one page at a time from the server (`?schemapage=`, `?schemasize=`), with a box that filters on the
 * table name (`?schemaq=`); each table brings its columns.
 */
function SchemaPanel({ source, language, dialect, onPick }: { source: string; language: string; dialect: SqlDialectName; onPick: (query: string) => void }) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const paging = useQueryPaging({ prefix: 'schema' });
  const [params, setParams] = useQueryParams();
  const q = params.get('schemaq') ?? '';
  const applyQ = (value: string) =>
    setParams(prev => {
      const out = new URLSearchParams(prev);
      out.delete('schemapage');
      if (value) out.set('schemaq', value);
      else out.delete('schemaq');
      return out;
    });
  const page = useAsync(
    () => getDataExplorerSchemaPage(fetch, source, { page: paging.page + 1, size: paging.pageSize, q }),
    [fetch, source, paging.page, paging.pageSize, q],
  );
  useClampPage(paging, page.data?.total);

  const filter = <SearchBox value={q} onApply={applyQ} label={t('dataExplorer.filterTables')} className="sm:!w-full mb-2" inputClassName="!py-1 !text-xs" />;
  if (page.error) return <ErrorState compact title={t('dataExplorer.schemaError', { message: page.error })} onRetry={page.refetch} />;
  if (page.loading && !page.data) return <SkeletonList items={5} label={t('dataExplorer.schemaLoading')} />;
  if (!page.data) return <div className="text-xs text-subtle">{t('dataExplorer.schemaUnsupported')}</div>;
  const tables = page.data.items;
  return (
    <>
      {filter}
      {tables.length === 0 ? (
        <div className="text-xs text-subtle">{t('dataExplorer.schemaEmpty')}</div>
      ) : (
        <ul className="space-y-1 max-h-80 overflow-y-auto pr-1">
          {tables.map(table => {
            const query = tableQuery(language, table.name, dialect);
            return (
              <li key={table.name}>
                <details className="group">
                  <summary className="cursor-pointer text-xs flex items-center gap-1.5 text-text hover:text-accent">
                    <span className="font-mono truncate">{table.name}</span>
                    <span className="text-subtle">{table.type}</span>
                  </summary>
                  <ul className="ml-3 mt-1 mb-2 space-y-0.5">
                    {table.columns.map(col => (
                      <li key={col.name} className="text-[11px] font-mono flex gap-2">
                        <span className={col.primaryKey ? 'text-accent' : 'text-text'} title={col.primaryKey ? t('dataExplorer.primaryKey') : undefined}>
                          {col.primaryKey ? '🔑 ' : ''}{col.name}
                        </span>
                        <span className="text-subtle">{col.type}{col.nullable ? '?' : ''}</span>
                      </li>
                    ))}
                    {query && (
                      <li>
                        <button type="button" onClick={() => onPick(query)} className="text-[11px] text-accent hover:underline">
                          {t('dataExplorer.useTable')}
                        </button>
                      </li>
                    )}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={page.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </>
  );
}

function ExecutedQuery({ query, onUse }: { query: string; onUse: (query: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1 px-3 py-2 rounded-lg bg-control border border-border text-xs" title={t('dataExplorer.ranAsHint')}>
      <span className="text-subtle shrink-0">{t('dataExplorer.ranAs')}</span>
      <code className="font-mono text-muted break-all min-w-0 flex-1 whitespace-pre-wrap">{query}</code>
      <button type="button" onClick={() => onUse(query)} className="text-accent hover:underline shrink-0">
        {t('dataExplorer.editExecuted')}
      </button>
    </div>
  );
}

function ResultView({ outcome, onUseQuery }: { outcome: QueryOutcome; onUseQuery: (query: string) => void }) {
  const { t } = useI18n();

  const executed = outcome.kind === 'rows' ? outcome.result.executedQuery : outcome.executedQuery;
  const note = executed ? <ExecutedQuery query={executed} onUse={onUseQuery} /> : null;

  if (outcome.kind === 'refused') {
    return (
      <div className="space-y-2">
        {note}
        <div role="alert" className="p-4 rounded-xl border border-warning/40 bg-warning/10">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <Badge variant="warning">{outcome.code}</Badge>
            <span className="text-sm font-medium text-heading">{t(`dataExplorer.refused_${outcome.code}`)}</span>
          </div>
          <div className="text-xs text-muted">{t(`dataExplorer.refusedHint_${outcome.code}`)}</div>
          {outcome.message && <div className="mt-2 text-xs font-mono text-text break-words">{outcome.message}</div>}
        </div>
      </div>
    );
  }
  if (outcome.kind === 'failed') {
    return (
      <div className="space-y-2">
        {note}
        <div role="alert" className="p-4 rounded-xl border border-error/40 bg-error/10">
          <div className="text-sm font-medium text-error mb-1">{t('dataExplorer.failed')}</div>
          <div className="text-xs font-mono text-text break-words whitespace-pre-wrap">{outcome.message || '—'}</div>
        </div>
      </div>
    );
  }

  return <ResultRows result={outcome.result} note={note} />;
}

/** The rows of a result, one page at a time over the rows the server sent (it caps them), the page in the URL (`?rowspage=`). */
function ResultRows({ result, note }: { result: DataExplorerResult; note: ReactNode }) {
  const { t, formatNumber } = useI18n();
  const table = toResultTable(result);
  const paging = useQueryPaging({ prefix: 'rows' });
  useClampPage(paging, table.rows.length);
  // A new result starts on its first page
  useEffect(() => {
    if (paging.page > 0) paging.setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  const rows = pageSlice(table.rows, paging.page, paging.pageSize);
  return (
    <div className="space-y-2">
      {note}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted" role="status">
        <span>{t('dataExplorer.rows', { count: result.rowCount ?? table.rows.length })}</span>
        <span aria-hidden>·</span>
        <span>{t('dataExplorer.time', { ms: formatNumber(result.executionTime ?? 0) })}</span>
        {result.truncated && <Badge variant="warning">{t('dataExplorer.truncated')}</Badge>}
      </div>
      {table.columns.length === 0 || table.rows.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-subtle bg-surface border border-border rounded-xl">{t('dataExplorer.noRows')}</div>
      ) : (
        <div className="bg-surface border border-border rounded-xl overflow-auto max-h-[60vh]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-surface-solid">
              <tr className="border-b border-border">
                {table.columns.map(col => (
                  <th key={col} className="px-3 py-2 text-left font-mono font-medium text-subtle whitespace-nowrap">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-b border-border last:border-0 hover:bg-control">
                  {row.map((cell, j) => (
                    <td key={j} className={`px-3 py-1.5 font-mono whitespace-nowrap max-w-[24rem] truncate ${cell === 'NULL' ? 'text-subtle italic' : 'text-text'}`} title={cell}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={table.rows.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </div>
  );
}

/** Queries the server's data sources: pick a source, write or pick a query, run it and read the rows. */
function DataExplorerPage() {
  const { t } = useI18n();
  const { fetch, path, navigate } = useConsole();
  const { data: sources, loading, error, refetch } = useAsync(() => getDataExplorerSources(fetch), [fetch]);
  // Each source keeps its own query, result and schema while the page is open
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [outcomes, setOutcomes] = useState<Record<string, QueryOutcome>>({});
  const [schemas, setSchemas] = useState<Record<string, SchemaState>>({});
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [schemaRound, setSchemaRound] = useState(0);
  const [running, setRunning] = useState<string | null>(null);
  const [parameters, setParameters] = useState<Record<string, ParameterRow[]>>({});

  const list = Array.isArray(sources) ? sources : [];
  const selected = list.find(s => s.name === sourceOf(path)) ?? list[0] ?? null;
  const query = selected ? queries[selected.name] ?? '' : '';
  const outcome = selected ? outcomes[selected.name] : undefined;
  const schema = selected ? schemas[selected.name] : undefined;
  const isSql = selected?.language.toLowerCase() === 'sql';
  const dialect: SqlDialectName = selected && isSql ? detectSqlDialect(selected) : 'standard';
  const parameterRows = selected ? parameters[selected.name] ?? [] : [];
  const { t: kitT } = useKitText();
  const parameterProblemNames = isSql ? parameterProblems(parameterRows).map(p => parameterRows[p.index].name.trim() || String(p.index + 1)) : [];
  const runBlocked = parameterProblemNames.length > 0 ? kitT('formFixFields', { fields: parameterProblemNames.join(', ') }) : '';
  const loadedSchema = schema?.status === 'loaded' ? schema.schema : null;
  const completionSchema = useMemo(() => toCompletionSchema(loadedSchema, dialect), [loadedSchema, dialect]);

  const select = (name: string) => navigate(`/?source=${encodeURIComponent(name)}`, { replace: true });

  const setQuery = (value: string) => {
    if (selected) setQueries(prev => ({ ...prev, [selected.name]: value }));
  };

  async function loadSchema(source: string, refresh = false) {
    setSchemas(prev => ({ ...prev, [source]: { status: 'loading' } }));
    try {
      const loaded = await getDataExplorerSchema(fetch, source, refresh);
      setSchemas(prev => ({ ...prev, [source]: { status: 'loaded', schema: loaded } }));
      // The open panel then reads its page again, from the fresh schema
      if (refresh) setSchemaRound(round => round + 1);
    } catch (err) {
      setSchemas(prev => ({ ...prev, [source]: { status: 'error', message: err instanceof Error ? err.message : String(err) } }));
    }
  }

  const toggleSchema = () => setSchemaOpen(open => !open);

  const pickSource = (source: DataExplorerSource) => select(source.name);

  // SQL sources load their schema up front: the editor completes table and column names from it
  useEffect(() => {
    if (selected && isSql && !schemas[selected.name]) void loadSchema(selected.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.name, isSql]);

  // The @names the query uses get a row each (values stay as typed; a row the reader removed is not brought back)
  const detected = isSql ? queryParameterNames(query).join(',') : '';
  useEffect(() => {
    if (!selected || !isSql) return;
    const source = selected.name;
    setParameters(prev => {
      const before = prev[source] ?? [];
      const saved = loadParameters(source, query);
      const next = withDetectedNames(before, detected ? detected.split(',') : [], name => saved?.find(r => r.name === name));
      return JSON.stringify(next) === JSON.stringify(before) ? prev : { ...prev, [source]: next };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.name, detected]);

  async function run() {
    if (!selected || !query.trim() || running || runBlocked) return;
    const source = selected.name;
    if (isSql) saveParameters(source, query, parameterRows);
    setRunning(source);
    try {
      const result = await executeDataExplorerQuery(fetch, source, query, isSql ? buildParameters(parameterRows) : undefined);
      setOutcomes(prev => ({ ...prev, [source]: result }));
    } finally {
      setRunning(null);
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void run();
    }
  };

  // Non-SQL sources (MongoDB, Redis, ...) keep the plain text area; SQL sources show it while the editor loads
  const textarea = selected && (
    <textarea
      aria-label={t('dataExplorer.query')}
      value={query}
      onChange={e => setQuery(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={t('dataExplorer.queryPlaceholder', { language: selected.language })}
      spellCheck={false}
      rows={6}
      className="w-full px-3 py-2 font-mono text-xs bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary resize-y"
    />
  );

  return (
    <div>
      <PageHeader
        title={t('dataExplorer.title')}
        subtitle={sources ? t('dataExplorer.subtitle', { count: list.length }) : t('dataExplorer.loadingPage')}
        actions={<button onClick={refetch} className={BUTTON}>{t('dataExplorer.refresh')}</button>}
      />
      <div className="p-4 sm:p-6 space-y-4">
        {loading && !sources && <ExplorerSkeleton label={t('dataExplorer.loading')} />}
        {error && <ErrorState error={error} onRetry={refetch} />}
        {sources && list.length === 0 && (
          <div role="status" className="max-w-lg p-4 rounded-lg bg-surface border border-border text-sm text-muted space-y-2">
            <p>{t('dataExplorer.noSources')}</p>
            <p className="text-xs">{t('dataExplorer.noSourcesHint')}</p>
            <a href={serverPluginMarketplaceHref('data-explorer')} className="inline-flex text-xs text-primary hover:underline">{t('dataExplorer.noSourcesFind')}</a>
          </div>
        )}

        {selected && (
          <div className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-4">
            <nav aria-label={t('dataExplorer.sources')} className="space-y-2">
              <h3 className="text-[10px] text-subtle uppercase tracking-wider font-medium">{t('dataExplorer.sources')}</h3>
              <ul className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-1">
                {list.map(source => {
                  const active = source.name === selected.name;
                  return (
                    <li key={source.name} className="min-w-[13rem] lg:min-w-0">
                      <button
                        type="button"
                        onClick={() => pickSource(source)}
                        aria-current={active ? 'true' : undefined}
                        className={`w-full text-left p-3 rounded-xl border transition-colors ${active ? 'bg-control border-primary/50' : 'bg-surface border-border hover:bg-control'}`}
                      >
                        <div className="font-mono text-sm text-accent truncate">{source.name}</div>
                        {source.description && <div className="text-xs text-muted mt-0.5 line-clamp-2">{source.description}</div>}
                        <div className="mt-2"><SourceBadges source={source} /></div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <section className="space-y-3 min-w-0" aria-label={selected.name}>
              <div className="bg-surface border border-border rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-heading font-mono mr-auto">{selected.name}</h3>
                  {selected.templates && selected.templates.length > 0 && (
                    <Select
                      label={t('dataExplorer.templates')}
                      placeholder={t('dataExplorer.pickTemplate')}
                      options={selected.templates.map(tp => ({ value: tp.name, label: tp.name, description: tp.description }))}
                      // A picker of starting points: it fills the editor and shows no value of its own
                      value={null}
                      onChange={name => {
                        const template = selected.templates?.find(tp => tp.name === name);
                        if (template) setQuery(template.query);
                      }}
                      className="sm:max-w-[14rem]"
                    />
                  )}
                  <button type="button" onClick={toggleSchema} aria-expanded={schemaOpen} className={BUTTON}>
                    {t('dataExplorer.schema')}
                  </button>
                  <button type="button" onClick={() => void loadSchema(selected.name, true)} disabled={schema?.status === 'loading'} className={BUTTON}>
                    {t('dataExplorer.refreshSchema')}
                  </button>
                </div>
                {selected.readOnly === true && <p className="text-xs text-subtle">{t('dataExplorer.readOnlyHint')}</p>}
                <div className={schemaOpen ? 'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_14rem] gap-3' : ''}>
                  {isSql ? (
                    <SqlEditor
                      value={query}
                      onChange={setQuery}
                      onRun={() => void run()}
                      dialect={dialect}
                      schema={completionSchema}
                      placeholder={t('dataExplorer.queryPlaceholder', { language: selected.language })}
                      ariaLabel={t('dataExplorer.query')}
                      parameters={parameterRows.map(r => r.name).filter(Boolean)}
                    />
                  ) : textarea}
                  {schemaOpen && (
                    <div className="bg-control border border-border rounded-lg p-3">
                      <div className="text-[10px] text-subtle uppercase tracking-wider font-medium mb-2">{t('dataExplorer.schema')}</div>
                      <SchemaPanel key={`${selected.name}:${schemaRound}`} source={selected.name} language={selected.language} dialect={dialect} onPick={setQuery} />
                    </div>
                  )}
                </div>
                {isSql && <ParametersPanel rows={parameterRows} onChange={rows => setParameters(prev => ({ ...prev, [selected.name]: rows }))} />}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => void run()} disabled={!query.trim() || running !== null || !!runBlocked} title={runBlocked || undefined} aria-describedby={runBlocked ? 'data-explorer-run-reason' : undefined} className={PRIMARY_BUTTON}>
                    {running === selected.name
                      ? <span className="inline-flex items-center gap-1.5"><Spinner size={12} />{t('dataExplorer.running')}</span>
                      : t('dataExplorer.run')}
                  </button>
                  {runBlocked && <span id="data-explorer-run-reason" className="text-xs text-error">{runBlocked}</span>}
                  <span className="text-xs text-subtle">{t('dataExplorer.runHint')}</span>
                </div>
              </div>

              {outcome && (
                <ErrorBoundary label={t('dataExplorer.result')} resetKeys={[outcome]}>
                  <ResultView outcome={outcome} onUseQuery={setQuery} />
                </ErrorBoundary>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default defineExtension(DataExplorerPage, { serverPlugin: SERVER_PLUGIN });
