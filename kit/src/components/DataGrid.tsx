import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useComponentText } from './componentText';
import type { SortState } from './sortRows';

export interface DataGridColumn {
  /** The identity of the column (the label may repeat: `SELECT a.id, b.id`). */
  key: string;
  label: string;
  /** Shown under the name (a database type). */
  type?: string;
  align?: 'left' | 'right';
}

export interface DataGridProps {
  columns: readonly DataGridColumn[];
  /** One array per row, in the order of `columns`. All of them are rendered: paging is the caller's. */
  rows: readonly (readonly unknown[])[];
  rowKey?: (row: readonly unknown[], index: number) => string;
  /** The sorted column; its header gets `aria-sort`. */
  sort?: SortState | null;
  /** A header was clicked (or Enter or Space on it): the caller sorts, or asks the server to. */
  onSort?: (key: string) => void;
  /** Column widths in pixels by column key (160 by default, from 48 to 2000). Resize handles show only with `onWidths`. */
  widths?: Record<string, number>;
  onWidths?: (widths: Record<string, number>) => void;
  /** The index of the selected row. */
  selected?: number;
  /** A click, Enter or Space on a cell of the row. */
  onSelect?: (rowIndex: number) => void;
  /** Replaces the default cell (the text of the value, a dimmed "NULL" for null and undefined). */
  renderCell?: (value: unknown, column: DataGridColumn, rowIndex: number) => ReactNode;
  /** The number of rows in the whole result when `rows` is one page of it (`aria-rowcount`); default: `rows.length`. */
  totalRows?: number;
  /** The index in the whole result of the first row of `rows` (page offset for `aria-rowindex`); default 0. */
  firstRow?: number;
  /** Accessible name of the grid. */
  label: string;
  /** Shown under the header when there are no rows. */
  emptyMessage: ReactNode;
}

export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 2000;
/** Longest value copied into a cell's `title` (the cell itself is truncated by CSS). */
const TITLE_LENGTH = 200;
export const DEFAULT_COLUMN_WIDTH = 160;
const RESIZE_STEP = 16;
const PAGE = 10;

/**
 * A grid for query results (`role="grid"`): a sticky header with the column types under the names, columns resized by
 * dragging the handle at a header's right edge or by Left and Right on it, rows selected by a click, Enter or Space.
 * One cell is tabbable; the arrows, Home, End, PageUp and PageDown (with Ctrl or Cmd: the first and last cell of the grid)
 * move between cells. It renders every row it is given.
 */
/** A cell's text when the caller gives no `renderCell`: an object or array as JSON (not `[object Object]`). */
function plain(value: unknown): string {
  if (value !== null && typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export default function DataGrid({
  columns, rows, rowKey, sort, onSort, widths, onWidths, selected, onSelect, renderCell, totalRows, firstRow = 0, label, emptyMessage,
}: DataGridProps) {
  const text = useComponentText();
  const gid = useId();
  const cells = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ pointer: number; start: number; origin: number } | null>(null);
  // Row 0 is the header row, rows 1.. are the data rows
  const [at, setAt] = useState({ row: 0, col: 0 });
  const lastRow = rows.length;
  const lastCol = Math.max(0, columns.length - 1);
  const row = Math.min(at.row, lastRow);
  const col = Math.min(at.col, lastCol);

  const widthOf = (key: string) => Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, widths?.[key] ?? DEFAULT_COLUMN_WIDTH));
  const total = columns.reduce((sum, c) => sum + widthOf(c.key), 0);

  function move(r: number, c: number) {
    const next = { row: Math.min(lastRow, Math.max(0, r)), col: Math.min(lastCol, Math.max(0, c)) };
    setAt(next);
    cells.current.get(`${next.row}:${next.col}`)?.focus();
  }

  function setWidth(key: string, width: number) {
    onWidths?.({ ...widths, [key]: Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width))) });
  }

  function onCellKey(e: KeyboardEvent<HTMLDivElement>, r: number, c: number) {
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case 'ArrowDown': move(r + 1, c); break;
      case 'ArrowUp': move(r - 1, c); break;
      case 'ArrowRight': move(r, c + 1); break;
      case 'ArrowLeft': move(r, c - 1); break;
      case 'Home': if (e.ctrlKey || e.metaKey) move(0, 0); else move(r, 0); break;
      case 'End': if (e.ctrlKey || e.metaKey) move(lastRow, lastCol); else move(r, lastCol); break;
      case 'PageDown': move(r + PAGE, c); break;
      case 'PageUp': move(r - PAGE, c); break;
      case 'Enter':
      case ' ':
        if (r === 0) onSort?.(columns[c].key);
        else onSelect?.(r - 1);
        break;
      default: return;
    }
    e.preventDefault();
  }

  function onHandleDown(e: PointerEvent<HTMLDivElement>, key: string) {
    e.stopPropagation();
    drag.current = { pointer: e.pointerId, start: e.clientX, origin: widthOf(key) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onHandleMove(e: PointerEvent<HTMLDivElement>, key: string) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    setWidth(key, d.origin + e.clientX - d.start);
  }

  function onHandleUp(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  function onHandleKey(e: KeyboardEvent<HTMLDivElement>, key: string) {
    e.stopPropagation();
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setWidth(key, widthOf(key) + (e.key === 'ArrowRight' ? RESIZE_STEP : -RESIZE_STEP));
  }

  const ref = (r: number, c: number) => (el: HTMLDivElement | null) => {
    if (el) cells.current.set(`${r}:${c}`, el);
    else cells.current.delete(`${r}:${c}`);
  };

  return (
    <div className="overflow-auto min-h-0 h-full">
      <div
        role="grid"
        aria-label={label}
        aria-rowcount={(totalRows ?? rows.length) + 1}
        aria-colcount={columns.length}
        // Without columns there is no cell to tab to: the grid itself is the stop
        tabIndex={columns.length === 0 ? 0 : undefined}
        style={{ minWidth: total }} className="text-sm text-text">
        <div role="row" aria-rowindex={1} className="flex sticky top-0 z-10 bg-surface-solid border-b border-border">
          {columns.map((column, c) => {
            const sorted = sort?.key === column.key;
            return (
              <div
                key={column.key}
                ref={ref(0, c)}
                role="columnheader"
                aria-colindex={c + 1}
                aria-labelledby={column.type ? `${gid}-n${c} ${gid}-t${c}` : `${gid}-n${c}`}
                aria-sort={sorted ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                tabIndex={row === 0 && col === c ? 0 : -1}
                style={{ width: widthOf(column.key) }}
                onClick={() => { setAt({ row: 0, col: c }); onSort?.(column.key); }}
                onFocus={e => { if (e.target === e.currentTarget) setAt({ row: 0, col: c }); }}
                onKeyDown={e => onCellKey(e, 0, c)}
                className={`relative shrink-0 min-w-0 px-2 py-1.5 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${onSort ? 'cursor-pointer hover:bg-control-hover' : ''}`}
              >
                <div className={`flex items-center gap-1 ${column.align === 'right' ? 'justify-end' : ''}`}>
                  <span id={`${gid}-n${c}`} className="truncate font-medium text-heading">{column.label}</span>
                  {sorted && <span aria-hidden className="text-xs text-muted">{sort.direction === 'asc' ? '▲' : '▼'}</span>}
                </div>
                {column.type && <div id={`${gid}-t${c}`} className={`truncate text-xs text-subtle ${column.align === 'right' ? 'text-right' : ''}`}>{column.type}</div>}
                {onWidths && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={text('gridResize', { name: column.label })}
                    aria-valuenow={widthOf(column.key)}
                    aria-valuemin={MIN_COLUMN_WIDTH}
                    aria-valuemax={MAX_COLUMN_WIDTH}
                    tabIndex={row === 0 && col === c ? 0 : -1}
                    onClick={e => e.stopPropagation()}
                    onPointerDown={e => onHandleDown(e, column.key)}
                    onPointerMove={e => onHandleMove(e, column.key)}
                    onPointerUp={onHandleUp}
                    onPointerCancel={onHandleUp}
                    onLostPointerCapture={onHandleUp}
                    onKeyDown={e => onHandleKey(e, column.key)}
                    className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary focus-visible:bg-primary focus-visible:outline-none"
                  />
                )}
              </div>
            );
          })}
        </div>
        {rows.map((values, i) => (
          <div
            key={rowKey ? rowKey(values, i) : i}
            role="row"
            aria-rowindex={firstRow + i + 2}
            aria-selected={onSelect || selected !== undefined ? selected === i : undefined}
            className={`flex border-b border-border hover:bg-control-hover ${selected === i ? 'bg-primary/15' : ''}`}
          >
            {columns.map((column, c) => {
              const value = values[c];
              const empty = value === null || value === undefined;
              return (
                <div
                  key={column.key}
                  ref={ref(i + 1, c)}
                  role="gridcell"
                  aria-colindex={c + 1}
                  tabIndex={row === i + 1 && col === c ? 0 : -1}
                  style={{ width: widthOf(column.key) }}
                  title={renderCell || empty ? undefined : plain(value).slice(0, TITLE_LENGTH)}
                  onClick={() => { setAt({ row: i + 1, col: c }); onSelect?.(i); }}
                  onFocus={e => { if (e.target === e.currentTarget) setAt({ row: i + 1, col: c }); }}
                  onKeyDown={e => onCellKey(e, i + 1, c)}
                  className={`shrink-0 min-w-0 px-2 py-1 flex items-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${column.align === 'right' ? 'justify-end text-right' : ''}`}
                >
                  {renderCell
                    ? renderCell(value, column, i)
                    : empty
                      ? <span className="text-subtle italic">{text('gridNull')}</span>
                      : <span className="truncate">{plain(value)}</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {rows.length === 0 && <div className="px-3 py-6 text-center text-sm text-muted">{emptyMessage}</div>}
    </div>
  );
}
