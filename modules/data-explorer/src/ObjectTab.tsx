import { useEffect, useMemo, useState } from 'react';
import { Badge, DataGrid, ErrorState, PAGE_SIZES, Pagination, SkeletonList, useClampPage, useConsole, useQueryPaging, type SortState } from '@qodalis/console-kit';
import {
  browseObject, countObject,
  type DataExplorerBrowseRequest, type DataExplorerBrowseResult, type DataExplorerCount, type DataExplorerObject, type DataExplorerSource,
} from './api';
import { capabilitiesOf, termsOf } from './capabilities';
import { useI18n } from './i18n';
import { useCellRenderer } from './results/cells';
import CopyMenu from './results/CopyMenu';
import ExportMenu from './results/ExportMenu';
import { autoColumnWidths, columnIndexOf, columnKey, gridColumns, modelOf } from './results/gridModel';
import { useRowsView } from './results/rowsView';
import { nextSort } from './results/sort';
import { nameForQuery } from './tree/actions';
import type { Tab } from './state/tabs';
import { nouns } from './terms';
import { refusalText } from './tree/refusal';
import { failureOf, useCursorStack, type Failure } from './tree/useObjects';
import { BUTTON } from './ui';

export interface ObjectTabProps {
  tab: Tab;
  source: DataExplorerSource;
  /** What the tree knew of the object when it was opened (its label, type and subtype); absent for a tab restored from storage. */
  known?: DataExplorerObject;
  onDescribe: (object: DataExplorerObject) => void;
  onQuery: (object: DataExplorerObject) => void;
}

/** The last answer to a browse request (named by `key`) or to a count request; a request with no answer yet is loading. */
type View = { key: string; data?: DataExplorerBrowseResult; failure?: Failure };
type CountView = { key: string; count?: DataExplorerCount };

/**
 * The panel of an object tab: the rows of one object, a page at a time from the server (page numbers or, for a cursor
 * source, Previous and Next), with its count, Describe, "Query this" and Refresh. A column header sorts on the server
 * when the source can. A request that was left behind (another page, sort or tab) never writes its answer or its error.
 */
export default function ObjectTab({ tab, source, known, onDescribe, onQuery }: ObjectTabProps) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const cell = useCellRenderer();
  const caps = capabilitiesOf(source);
  const terms = termsOf(source);
  const name = tab.object ?? '';
  const object: DataExplorerObject = known ?? { name, label: name, type: '' };
  // The page is the tab's own: its parameter in the URL carries the tab's id
  const paging = useQueryPaging({ prefix: `browse-${tab.id}-`, sizes: PAGE_SIZES });
  const { page, pageSize: size } = paging;
  /** `index`: the column that was clicked (two columns may share the name `field`). */
  const [sort, setSort] = useState<{ field: string; descending: boolean; index: number } | null>(null);
  const stack = useCursorStack(`${source.name}\n${name}\n${sort ? `${sort.field}\n${sort.descending}` : ''}\n${size}`);
  const cursor = stack.cursor;
  const mode = caps.browse;
  const [nonce, setNonce] = useState(0);
  const [view, setView] = useState<View | null>(null);
  const [counted, setCounted] = useState<CountView | null>(null);

  const sortField = sort?.field;
  const descending = sort?.descending ?? false;
  const requestKey = JSON.stringify([source.name, name, mode, page, size, cursor ?? '', sortField ?? '', descending, nonce]);
  const countKey = JSON.stringify([source.name, name, nonce]);
  useEffect(() => {
    if (!mode) return;
    const controller = new AbortController();
    const request: DataExplorerBrowseRequest = {
      object: name,
      size,
      ...(sortField ? { sort: { field: sortField, descending } } : {}),
      ...(mode === 'cursor' ? (cursor ? { cursor } : {}) : { page: page + 1 }),
    };
    browseObject(fetch, source.name, request, controller.signal).then(outcome => {
      // A request that was left behind (and one that was aborted) must not write
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      setView(outcome.kind === 'ok' ? { key: requestKey, data: outcome.data } : { key: requestKey, failure: failureOf(outcome) });
    });
    return () => controller.abort();
  }, [fetch, source.name, name, mode, page, size, cursor, sortField, descending, nonce, requestKey]);

  useEffect(() => {
    if (!caps.count) return;
    const controller = new AbortController();
    countObject(fetch, source.name, name, controller.signal).then(outcome => {
      if (controller.signal.aborted || outcome.kind === 'cancelled') return;
      setCounted({ key: countKey, ...(outcome.kind === 'ok' ? { count: outcome.data } : {}) });
    });
    return () => controller.abort();
  }, [fetch, source.name, name, caps.count, countKey]);

  const loading = view?.key !== requestKey;
  const failure = view?.key === requestKey ? view.failure : undefined;
  const data = view?.data;
  const model = useMemo(() => modelOf(data), [data]);
  const columns = useMemo(() => gridColumns(model), [model]);
  // Columns as wide as their header and first rows need (a date or an id shows in full); a dragged width is kept while the columns stay
  const fitted = useMemo(() => autoColumnWidths(model), [model]);
  const columnsKey = model.columns.join('\n');
  const [resized, setResized] = useState<{ columns: string; widths: Record<string, number> }>({ columns: '', widths: {} });
  const widths = useMemo(() => ({ ...fitted, ...(resized.columns === columnsKey ? resized.widths : {}) }), [fitted, resized, columnsKey]);
  const rowsView = useRowsView({ source, model, rows: model.rows, table: nameForQuery(source, name, object.namespace), quoted: true });
  const counts = counted?.count;
  // Page numbers need a total that is exact: the browse answer's, or a count that is not an estimate
  const total = data?.total ?? (counts && !counts.estimated ? counts.count : undefined);
  useClampPage(paging, mode === 'page' ? total : undefined);

  const sortState: SortState | null = useMemo(() => {
    const at = sort && columns[sort.index]?.label === sort.field ? sort.index : sortField ? columns.findIndex(c => c.label === sortField) : -1;
    return at < 0 ? null : { key: columnKey(at), direction: descending ? 'desc' : 'asc' };
  }, [columns, sort, sortField, descending]);
  const sortBy = (key: string) => {
    const index = columnIndexOf(key);
    const column = columns[index];
    if (!column) return;
    const next = nextSort(sort, column.label);
    setSort(next ? { ...next, index } : null);
    paging.setPage(0);
  };

  const countText = counts
    ? t(counts.estimated ? 'tree.rowsAbout' : 'tree.rows', { count: counts.count })
    : data?.total !== undefined
      ? t('tree.rows', { count: data.total })
      : caps.count && counted?.key !== countKey ? t('tree.countLoading') : '';
  const typeText = known ? (known.subtype ?? known.type) : '';

  let body;
  if (!mode) {
    body = <p role="status" className="p-4 text-sm text-muted">{t('tree.browseUnsupported', { things: nouns(t, terms.object) })}</p>;
  } else if (failure) {
    const refusal = refusalText(t, source, failure);
    body = (
      <div className="p-3">
        <ErrorState
          compact
          title={refusal ?? t('tree.browseError')}
          error={refusal ? undefined : failure.message || undefined}
          onRetry={refusal ? undefined : () => setNonce(n => n + 1)}
        />
      </div>
    );
  } else if (!data) {
    body = <div className="p-3"><SkeletonList items={8} label={t('tree.browseLoading')} /></div>;
  } else {
    body = (
      <div aria-busy={loading} className={`flex-1 min-h-[9rem] max-h-[70vh] sm:max-h-none ${loading ? 'opacity-60' : ''}`}>
        <DataGrid
          label={t('tree.browseLabel', { name: object.label })}
          columns={columns}
          rows={model.rows}
          sort={sortState}
          onSort={caps.browseSort ? sortBy : undefined}
          widths={widths}
          onWidths={next => setResized({ columns: columnsKey, widths: next })}
          selected={rowsView.selectedAt >= 0 ? rowsView.selectedAt : undefined}
          onSelect={i => rowsView.setSelected(model.rows[i] ?? null)}
          renderCell={cell}
          totalRows={total}
          firstRow={mode === 'page' ? page * size : 0}
          emptyMessage={t('tree.noRows')}
        />
      </div>
    );
  }

  const scopes = data ? rowsView.scopes({ id: 'page', table: rowsView.tableOf(model.rows) }) : [];
  // Next: a cursor source needs the cursor of the answer; a page source without a total goes on while a full page came back
  const hasNext = data !== undefined && (mode === 'cursor' ? stack.hasNext(data.nextCursor) : model.rows.length >= size);
  let pager = null;
  if (data && mode === 'page' && total !== undefined) {
    pager = <Pagination page={page} pageSize={size} total={total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={PAGE_SIZES} />;
  } else if (data && mode) {
    const first = mode === 'page' ? page === 0 : !stack.hasPrevious;
    const number = mode === 'page' ? page + 1 : stack.page;
    const go = (delta: 1 | -1) => {
      if (mode === 'page') paging.setPage(page + delta);
      else if (delta < 0) stack.previous();
      else stack.next(data.nextCursor);
    };
    pager = (
      <nav aria-label={t('tree.objectsPager', { things: nouns(t, terms.object) })} className="flex items-center justify-between gap-2 mt-3 text-xs text-subtle">
        <button type="button" className={BUTTON} disabled={first} onClick={() => go(-1)}>{t('tree.previous')}</button>
        <span className="tabular-nums">{t('tree.pageN', { page: number })}</span>
        <button type="button" className={BUTTON} disabled={!hasNext} onClick={() => go(1)}>{t('tree.next')}</button>
      </nav>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-min min-w-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 border-b border-border">
        <h2 className="text-sm font-medium text-heading truncate min-w-0" title={object.name}>{object.label}</h2>
        {typeText && typeText !== terms.object && <Badge variant="neutral">{typeText === 'view' ? t('tree.typeView') : typeText}</Badge>}
        {countText && <span className="text-xs text-muted tabular-nums" aria-live="polite">{countText}</span>}
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <CopyMenu scopes={scopes} insert={rowsView.insert} />
          {mode && <ExportMenu source={source} object={name} />}
          {caps.describe && <button type="button" className={BUTTON} onClick={() => onDescribe(object)}>{t('tree.actionDescribe')}</button>}
          <button type="button" className={BUTTON} onClick={() => onQuery(object)}>{t('tree.queryThis')}</button>
          <button type="button" className={BUTTON} onClick={() => setNonce(n => n + 1)}>{t('dataExplorer.refresh')}</button>
        </div>
      </div>
      {body}
      {rowsView.recordPanel()}
      {pager && <div className="px-3 pb-3">{pager}</div>}
    </div>
  );
}
