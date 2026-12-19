import { useMemo, useState } from 'react';
import { useKitLocale, useKitText } from '../../i18n/text';
import Badge from '../Badge';
import Pagination from '../Pagination';
import { pageSlice } from '../paging';
import { sortRows, type SortValue } from '../sortRows';
import { columnLabel, formatReportValue } from './formatReportValue';
import type { ReportColumn } from './types';

interface Props {
  /** The dataset's columns (`hidden` ones are not shown). */
  columns: ReportColumn[];
  /** Rows as arrays in the order of `columns`. */
  rows: unknown[][];
  sort?: { column: string; desc?: boolean };
  /** Column keys to add up in a last row. */
  totals?: string[];
  /** Rows per page (default 25; a short table has no pager). */
  pageSize?: number;
  ariaLabel?: string;
}

const NUMERIC = new Set(['number', 'integer', 'duration']);
const isNumeric = (c: ReportColumn) => (c.format ? ['number', 'currency', 'percent', 'duration', 'bytes'].includes(c.format) : NUMERIC.has(c.type));

function sortValue(value: unknown, column: ReportColumn): SortValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (column.type === 'date' || column.type === 'datetime') return String(value);
  const n = Number(value);
  return isNumeric(column) && Number.isFinite(n) ? n : String(value);
}

/**
 * A dataset as a table: cells formatted by the column (number, currency, percent, date, datetime, duration, bytes,
 * badge, link), sortable headers, an optional totals row and a pager for long ones. Totals add up the whole dataset,
 * not just the page.
 */
export default function ReportTable({ columns, rows, sort, totals, pageSize = 25, ariaLabel }: Props) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const shown = useMemo(() => columns.map((column, index) => ({ column, index })).filter(c => !c.column.hidden), [columns]);
  const [order, setOrder] = useState<{ key: string; desc: boolean } | null>(sort ? { key: sort.column, desc: !!sort.desc } : null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(pageSize);

  const sorted = useMemo(() => {
    const found = order ? shown.find(c => c.column.key === order.key) : undefined;
    return found && order ? sortRows(rows, row => sortValue(row[found.index], found.column), order.desc ? 'desc' : 'asc') : rows;
  }, [rows, shown, order]);
  const visible = sorted.length > size ? pageSlice(sorted, page, size) : sorted;

  const totalRow = useMemo(() => {
    if (!totals || totals.length === 0) return null;
    return shown.map(({ column, index }) => {
      if (!totals.includes(column.key)) return null;
      let sum = 0;
      for (const row of rows) {
        const n = Number(row[index]);
        if (Number.isFinite(n)) sum += n;
      }
      return sum;
    });
  }, [totals, shown, rows]);

  /** A total has one currency only when every row has the same (mixed currencies are summed as plain numbers). */
  const sharedCurrency = (column: ReportColumn): Record<string, unknown> | undefined => {
    if (!column.currencyColumn) return undefined;
    const at = columns.findIndex(c => c.key === column.currencyColumn);
    const codes = new Set(rows.map(row => row[at]));
    return at >= 0 && codes.size === 1 ? { [column.currencyColumn]: [...codes][0] } : undefined;
  };

  const toggle = (key: string) => {
    setOrder(prev => (prev?.key !== key ? { key, desc: false } : prev.desc ? null : { key, desc: true }));
    setPage(0);
  };

  if (shown.length === 0 || rows.length === 0) {
    return <div role="status" className="px-4 py-6 text-center text-sm text-subtle">{t('reportNoData')}</div>;
  }

  const cell = (column: ReportColumn, value: unknown, row: unknown[]) => {
    const record = Object.fromEntries(columns.map((c, i) => [c.key, row[i]]));
    const text = formatReportValue(value, column, locale, record);
    if (value === null || value === undefined) return <span className="text-subtle">{text}</span>;
    if (column.format === 'badge') return <Badge variant="neutral">{text}</Badge>;
    if (column.format === 'link' && /^https?:\/\//i.test(String(value))) {
      return <a href={String(value)} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{text}</a>;
    }
    return text;
  };

  return (
    <div>
      <div className="overflow-x-auto border border-border rounded-lg">
        <table aria-label={ariaLabel} className="w-full text-xs">
          <thead className="bg-surface">
            <tr className="border-b border-border/75">
              {shown.map(({ column }) => {
                const on = order?.key === column.key;
                return (
                  <th key={column.key} scope="col" aria-sort={on ? (order.desc ? 'descending' : 'ascending') : 'none'} className={`px-3 py-2 font-medium text-subtle whitespace-nowrap ${isNumeric(column) ? 'text-right' : 'text-left'}`}>
                    <button type="button" onClick={() => toggle(column.key)} className="inline-flex items-center gap-1 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded">
                      {columnLabel(column)}
                      <span aria-hidden className="text-[9px]">{on ? (order.desc ? '▼' : '▲') : ''}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, r) => (
              <tr key={r} className="border-b border-border/50 last:border-0 hover:bg-control/40">
                {shown.map(({ column, index }) => (
                  <td key={column.key} className={`px-3 py-1.5 whitespace-nowrap ${isNumeric(column) ? 'text-right tabular-nums' : 'text-left'} text-text`}>
                    {cell(column, row[index], row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {totalRow && (
            <tfoot className="bg-surface">
              <tr className="border-t border-border font-semibold text-heading">
                {shown.map(({ column }, i) => (
                  <td key={column.key} data-total={column.key} className={`px-3 py-2 whitespace-nowrap ${isNumeric(column) ? 'text-right tabular-nums' : 'text-left'}`}>
                    {totalRow[i] !== null ? formatReportValue(totalRow[i], column, locale, sharedCurrency(column)) : i === 0 ? t('reportTotal') : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {sorted.length > size && (
        <Pagination page={page} pageSize={size} total={sorted.length} onPage={setPage} onPageSize={s => { setSize(s); setPage(0); }} />
      )}
    </div>
  );
}
