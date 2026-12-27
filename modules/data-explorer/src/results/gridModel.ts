import type { DataGridColumn } from '@qodalis/console-kit';
import type { DataExplorerResultSet } from '../api';

/** A result set as the grid, the copy formats and the chart read it: one array of cells per row, columns by position. */
export interface RowsModel {
  columns: string[];
  /** The database type of each column, or null. */
  types: (string | null)[];
  rows: unknown[][];
}

export type SortDirection = 'asc' | 'desc';

/** What a source writes instead of the value of a column it hides. */
export const MASKED_VALUE = '***';

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `{ $binary, size }`: the size of bytes the server did not send (only the base64 of the first 4096 are in `$binary`). */
export function binarySize(value: unknown): number | undefined {
  return isRecord(value) && '$binary' in value && typeof value.size === 'number' ? value.size : undefined;
}

const NUMERIC_TYPE = /^(u?(tiny|small|medium|big)?int(eger)?\d*|(small|big)?serial\d*|dec(imal)?|numeric|number|float\d*|double|real|(small)?money)\b/;

/** Whether a database type names numbers (`int4`, `bigint`, `decimal(10,2)`, `double precision`, `number`). */
export function isNumericType(type: string | null | undefined): boolean {
  return !!type && NUMERIC_TYPE.test(type.trim().toLowerCase());
}

/** Whether a database type names dates or times (`date`, `timestamp`, `datetime2`, `timestamptz`). */
export function isDateType(type: string | null | undefined): boolean {
  return !!type && /date|time/i.test(type);
}

/** A number written out in full (what the servers send for integers beyond 2^53 and decimals): digits, a point, no exponent. */
export const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** An ISO 8601 date, or date and time with an optional zone. */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * The columns and cells of a result set. Rows that are arrays are read by position with `columns`; rows that are objects
 * (documents) by name, the columns being their keys in order of first appearance when `columns` is null; a row that is
 * a single value is one `value` column. Without `columns`, array rows get the names `1`, `2`, ... .
 */
export function modelOf(set: Pick<DataExplorerResultSet, 'columns' | 'columnTypes' | 'rows'> | undefined): RowsModel {
  if (!set) return { columns: [], types: [], rows: [] };
  const rows: unknown[] = Array.isArray(set.rows) ? set.rows : [];
  let names: string[];
  if (set.columns && set.columns.length > 0) names = set.columns.map(String);
  else {
    const seen = new Set<string>();
    for (const row of rows) {
      if (Array.isArray(row)) for (let i = 0; i < row.length; i++) seen.add(String(i + 1));
      else if (isRecord(row)) for (const key of Object.keys(row)) seen.add(key);
      else seen.add('value');
    }
    names = [...seen];
  }
  const cells = rows.map(row => {
    if (Array.isArray(row)) return names.map((_, i) => row[i] as unknown);
    if (isRecord(row)) return names.map(name => row[name]);
    return names.map((_, i) => (i === 0 ? row : undefined));
  });
  return { columns: names, types: names.map((_, i) => set.columnTypes?.[i] ?? null), rows: cells };
}

/** A cell as the filter and the record view read it: `NULL`, the text, JSON for objects, the size of bytes. */
export function plainText(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  const size = binarySize(value);
  if (size !== undefined) return `${size} B`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

interface Decimal { negative: boolean; whole: string; fraction: string }

function parseDecimal(text: string): Decimal | undefined {
  if (!PLAIN_NUMBER.test(text)) return undefined;
  const negative = text.startsWith('-');
  const [whole = '', fraction = ''] = text.replace(/^[+-]/, '').split('.');
  const w = whole.replace(/^0+/, '');
  const f = fraction.replace(/0+$/, '');
  return { negative: negative && (w !== '' || f !== ''), whole: w, fraction: f };
}

/** Compares two numbers written in full without going through `Number` (digits beyond 2^53 count). */
function compareDecimal(a: Decimal, b: Decimal): number {
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  let order = a.whole.length - b.whole.length;
  if (order === 0) order = a.whole < b.whole ? -1 : a.whole > b.whole ? 1 : 0;
  if (order === 0) {
    const width = Math.max(a.fraction.length, b.fraction.length);
    const fa = a.fraction.padEnd(width, '0');
    const fb = b.fraction.padEnd(width, '0');
    order = fa < fb ? -1 : fa > fb ? 1 : 0;
  }
  return a.negative ? -order : order;
}

/** A number, or a number written in full, as a decimal to compare; undefined for anything else (or an exponent). */
function decimalOf(value: unknown): Decimal | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && !/e/i.test(String(value)) ? parseDecimal(String(value)) : undefined;
  if (typeof value === 'string') return parseDecimal(value.trim());
  return undefined;
}

const toNumber = (value: unknown): number => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);

function compareValues(a: unknown, b: unknown, type: string | null | undefined): number {
  const numeric = isNumericType(type) || typeof a === 'number' || typeof b === 'number';
  if (numeric) {
    const da = decimalOf(a);
    const db = decimalOf(b);
    if (da && db) return compareDecimal(da, db);
    const na = toNumber(a);
    const nb = toNumber(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  }
  if (isDateType(type) && typeof a === 'string' && typeof b === 'string') {
    const ta = Date.parse(a);
    const tb = Date.parse(b);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const sa = binarySize(a);
  const sb = binarySize(b);
  if (sa !== undefined && sb !== undefined) return sa - sb;
  return plainText(a).localeCompare(plainText(b));
}

/**
 * The rows ordered by one column (by position): numbers numerically (numbers written as text by their digits, never
 * through `Number`), dates by time, anything else by locale; null last in both directions; rows that compare equal
 * keep their order.
 */
export function sortRows(rows: readonly unknown[][], columnIndex: number, direction: SortDirection, type?: string | null): unknown[][] {
  const sign = direction === 'asc' ? 1 : -1;
  // A value the source masks (`***`) says nothing to order by: it goes with the nulls
  const isNull = (v: unknown) => v === null || v === undefined || v === MASKED_VALUE;
  return rows
    .map((row, at) => ({ row, at }))
    .sort((x, y) => {
      const a = x.row[columnIndex];
      const b = y.row[columnIndex];
      if (isNull(a) || isNull(b)) return isNull(a) && isNull(b) ? x.at - y.at : isNull(a) ? 1 : -1;
      return sign * compareValues(a, b, type) || x.at - y.at;
    })
    .map(entry => entry.row);
}

/** The rows with a cell whose displayed text contains `text`, ignoring case (all of them for an empty filter). */
export function filterRows(rows: readonly unknown[][], text: string): readonly unknown[][] {
  const needle = text.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter(row => row.some(cell => plainText(cell).toLowerCase().includes(needle)));
}

/** The key of the grid column at `index` (the label can repeat, the position cannot). */
export const columnKey = (index: number): string => `c${index}`;

/** The position a grid column key stands for, or -1. */
export function columnIndexOf(key: string): number {
  return /^c\d+$/.test(key) ? Number(key.slice(1)) : -1;
}

/**
 * The grid's columns for a model: one per entry of `columns`, keyed by position (two columns named `id` stay two), with the
 * database type under the name; columns of numbers, and of a numeric type, are right-aligned. The one column builder of the
 * result grid, the object tab and the describe panel's sample.
 */
export function gridColumns(model: RowsModel): DataGridColumn[] {
  return model.columns.map((label, i): DataGridColumn => {
    const type = model.types[i];
    const values = model.rows.map(r => r[i]).filter(v => v !== null && v !== undefined);
    const numeric = isNumericType(type) || (values.length > 0 && values.every(v => typeof v === 'number'));
    return { key: columnKey(i), label, ...(type ? { type } : {}), ...(numeric ? { align: 'right' as const } : {}) };
  });
}

/** A result set as the grid takes it: its columns (`gridColumns`) and one array per row. */
export function toGrid(set: Pick<DataExplorerResultSet, 'columns' | 'columnTypes' | 'rows'> | undefined): { columns: DataGridColumn[]; rows: unknown[][] } {
  const model = modelOf(set);
  return { columns: gridColumns(model), rows: model.rows };
}

/** Column widths in pixels fitted to the header and the first rows (a date shows in full, a long text is cut at 320). */
export function autoColumnWidths(model: RowsModel, sample = 50): Record<string, number> {
  const out: Record<string, number> = {};
  model.columns.forEach((name, i) => {
    // The header carries the name and the sort arrow; the type is under it, in a smaller size
    let chars = Math.max(name.length + 3, (model.types[i] ?? '').length);
    if (isDateType(model.types[i])) chars = Math.max(chars, 23);
    for (const row of model.rows.slice(0, sample)) {
      const text = plainText(row[i]);
      chars = Math.max(chars, ISO_DATE.test(text) ? 23 : Math.min(text.length, 44));
    }
    out[columnKey(i)] = Math.min(320, Math.max(96, Math.round(chars * 7.4 + 32)));
  });
  return out;
}
