// The schema list of a server that has no `capabilities` (before the workbench routes): kept for it, in the left pane; a newer server shows the object tree instead.
import { ErrorState, Pagination, SearchBox, SkeletonList, useAsync, useClampPage, useConsole, useQueryPaging, useQueryParams, type SqlDialectName } from '@qodalis/console-kit';
import { getDataExplorerSchemaPage } from '../api';
import { useI18n } from '../i18n';
import { tableQuery } from '../resultTable';

/**
 * The source's tables, one page at a time from the server (`?schemapage=`, `?schemasize=`), with a box that filters on the
 * table name (`?schemaq=`); each table brings its columns.
 */
export function SchemaPanel({ source, language, dialect, onPick }: { source: string; language: string; dialect: SqlDialectName; onPick: (query: string) => void }) {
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
