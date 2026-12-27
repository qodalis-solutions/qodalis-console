import { useDeferredValue, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Badge, DataGrid, PAGE_SIZES, Pagination, copyText, pageSlice, useClampPage, useConsole, useQueryPaging, type DataGridColumn } from '@qodalis/console-kit';
import type { DataExplorerResultSet, DataExplorerSource, WireParameterType } from '../api';
import { capabilitiesOf } from '../capabilities';
import { useI18n } from '../i18n';
import { useCellRenderer } from './cells';
import CopyMenu from './CopyMenu';
import { cellText, INSERT_PLACEHOLDER_TABLE } from './copy';
import ExportMenu from './ExportMenu';
import { autoColumnWidths, columnIndexOf, columnKey, filterRows, gridColumns, modelOf, sortRows, type SortDirection } from './gridModel';
import { useRowsView } from './rowsView';

/** The key of the grid's row-number column. */
const ROW_NUMBER = '#';
const ROW_NUMBER_WIDTH = 56;
const INPUT = 'px-3 py-1.5 text-xs bg-control border border-border rounded-lg text-text placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export interface ResultGridProps {
  set: DataExplorerResultSet;
  source: DataExplorerSource | undefined;
  /** The page's own parameters in the URL start with this (the tab's: `rows-<tab>-`), so another tab has its own page. */
  pagingPrefix: string;
  /** What an export of this result sends: the query (and parameters) that ran, or an object. Without it the grid offers no Export. */
  exportRequest?: { query?: string; parameters?: Record<string, unknown>; parameterTypes?: Record<string, WireParameterType>; object?: string };
  /** The table SQL INSERT is written for (default `table_name`). */
  table?: string;
  /** Column widths kept by the caller (per tab). */
  widths?: Record<string, number>;
  onWidths?: (widths: Record<string, number>) => void;
}

/**
 * The rows of a result set: a grid with the type under each column name, row numbers, header-click sort (ascending,
 * descending, none), a quick filter, typed cells, and paging in the browser over the rows the server sent (the page in
 * the URL). A row opens in the record view. Copy and Export are in the toolbar. Sort and filter work on the loaded rows.
 */
export default function ResultGrid({ set, source, pagingPrefix, exportRequest, table = INSERT_PLACEHOLDER_TABLE, widths, onWidths }: ResultGridProps) {
  const { t, formatNumber } = useI18n();
  const { notify } = useConsole();
  const cell = useCellRenderer();
  const caps = capabilitiesOf(source);
  const model = useMemo(() => modelOf(set), [set]);
  const paging = useQueryPaging({ prefix: pagingPrefix, sizes: PAGE_SIZES });
  const [sort, setSort] = useState<{ index: number; direction: SortDirection } | null>(null);
  const [filter, setFilter] = useState('');
  // The box answers each key at once; the filtering of up to 100,000 rows follows when the page is free
  const shownFilter = useDeferredValue(filter);

  const view = useMemo(() => {
    const filtered = filterRows(model.rows, shownFilter);
    return sort ? sortRows(filtered, sort.index, sort.direction, model.types[sort.index]) : filtered;
  }, [model, shownFilter, sort]);
  const rowsView = useRowsView({ source, model, rows: view as unknown[][], table });
  const { selectedAt, setSelected } = rowsView;
  useClampPage(paging, view.length);
  // A new result starts on its first page, unsorted and unfiltered
  const [seen, setSeen] = useState(set);
  if (seen !== set) {
    setSeen(set);
    setSort(null);
    setFilter('');
    setSelected(null);
  }
  useEffect(() => {
    if (paging.page > 0) paging.setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set]);
  const first = paging.page * paging.pageSize;
  const pageRows = pageSlice(view as unknown[][], paging.page, paging.pageSize);

  const columns = useMemo((): DataGridColumn[] => [{ key: ROW_NUMBER, label: '#', align: 'right' }, ...gridColumns(model)], [model]);
  const fitted = useMemo(() => autoColumnWidths(model), [model]);
  const gridRows = useMemo(() => pageRows.map((row, i) => [first + i + 1, ...row]), [pageRows, first]);
  const renderCell = (value: unknown, column: DataGridColumn, rowIndex: number) =>
    column.key === ROW_NUMBER
      ? <span className="text-subtle tabular-nums">{formatNumber(first + rowIndex + 1)}</span>
      : cell(value, column);

  const selectedOnPage = selectedAt >= first && selectedAt < first + paging.pageSize ? selectedAt - first : undefined;

  const sortBy = (key: string) => {
    const index = columnIndexOf(key);
    if (index < 0) return;
    setSort(sort?.index !== index ? { index, direction: 'asc' } : sort.direction === 'asc' ? { index, direction: 'desc' } : null);
    paging.setPage(0);
  };
  const move = (delta: -1 | 1) => {
    const at = rowsView.move(delta);
    if (at !== undefined) paging.setPage(Math.floor(at / paging.pageSize));
  };

  // Ctrl or Cmd+C on a focused cell copies that cell's text
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'c') return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    const el = (e.target as HTMLElement).closest('[role="gridcell"]');
    const row = el?.parentElement;
    if (!el || !row) return;
    const column = Number(el.getAttribute('aria-colindex')) - 2;
    const at = Number(row.getAttribute('aria-rowindex')) - 2 - first;
    if (column < 0 || !pageRows[at]) return;
    e.preventDefault();
    void copyText(cellText(pageRows[at][column], 'NULL')).then(ok => notify(ok ? t('results.copiedCell') : t('results.copyFailed'), ok ? 'success' : 'error'));
  };

  const scopes = rowsView.scopes({ id: 'page', table: rowsView.tableOf(pageRows) }, { id: 'all', table: rowsView.tableOf(view) });
  const insert = rowsView.insert;
  const exportMenu = source && exportRequest && caps.export ? <ExportMenu source={source} {...exportRequest} /> : null;

  return (
    <div className="flex flex-col h-full min-h-min min-w-0 gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={filter}
          onChange={e => { setFilter(e.target.value); paging.setPage(0); }}
          onKeyDown={e => {
            // Escape clears the box (and is the box's: it never reaches the page's Cancel)
            if (e.key === 'Escape' && filter !== '') {
              e.preventDefault();
              setFilter('');
              paging.setPage(0);
            }
          }}
          placeholder={t('results.filter')}
          aria-label={t('results.filter')}
          className={`${INPUT} w-full sm:w-56`}
        />
        <CopyMenu scopes={scopes} insert={insert} />
        {!set.truncated && exportMenu}
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" role="status">
          <span>{t('dataExplorer.rows', { count: set.rowCount ?? model.rows.length })}</span>
          {filter.trim() !== '' && <span>{t('results.filtered', { shown: view.length, total: model.rows.length })}</span>}
          <span aria-hidden>·</span>
          <span>{t('dataExplorer.time', { ms: formatNumber(set.executionTime ?? 0) })}</span>
          {set.truncated && <Badge variant="warning">{t('dataExplorer.truncated')}</Badge>}
        </div>
      </div>
      <div className="flex-1 min-h-[9rem] max-h-[60vh] sm:max-h-none border border-border rounded-xl overflow-hidden bg-surface" onKeyDown={onKeyDown}>
        <DataGrid
          label={t('results.gridLabel')}
          columns={columns}
          rows={gridRows}
          sort={sort ? { key: columnKey(sort.index), direction: sort.direction } : null}
          onSort={sortBy}
          widths={{ [ROW_NUMBER]: ROW_NUMBER_WIDTH, ...fitted, ...widths }}
          onWidths={onWidths}
          selected={selectedOnPage}
          onSelect={i => setSelected(pageRows[i] ?? null)}
          renderCell={renderCell}
          totalRows={view.length}
          firstRow={first}
          emptyMessage={t('results.noRows')}
        />
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <p className="text-subtle">{t('results.loadedNote')}</p>
          {set.truncated && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-warning">
              <span>{t(exportMenu ? 'results.cutNoteExport' : 'results.cutNote', { count: model.rows.length })}</span>
              {exportMenu}
            </p>
          )}
        </div>
        <Pagination page={paging.page} pageSize={paging.pageSize} total={view.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={PAGE_SIZES} />
      </div>
      {rowsView.recordPanel(move)}
    </div>
  );
}
