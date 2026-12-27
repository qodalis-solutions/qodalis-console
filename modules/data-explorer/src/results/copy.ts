import { quoteIdentifier, quoteQualified, type SqlDialectName } from '@qodalis/console-kit';
import { MASKED_VALUE, PLAIN_NUMBER, binarySize, isNumericType } from './gridModel';

/** What the copy formats write: the columns (by position; names may repeat), their types and the rows. */
export interface CopyTable {
  columns: readonly string[];
  types: readonly (string | null)[];
  rows: readonly (readonly unknown[])[];
}

export type CopyFormat = 'tsv' | 'csv' | 'json' | 'insert';

/** The text of a cell: empty for null (`nullText` to say otherwise), JSON for objects, `[binary N bytes]` for bytes. */
export function cellText(value: unknown, nullText = ''): string {
  if (value === null || value === undefined) return nullText;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  const size = binarySize(value);
  if (size !== undefined) return `[binary ${size} bytes]`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** A number as text (bigint and decimal values travel as strings): such a string is not a formula. The server's export reads it the same way. */
const NUMBER_TEXT = /^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/;

/**
 * Spreadsheet-injection guard, the same rule as the server's CSV export (`guardCsvText`): text that starts with `=`, `+`, `-`,
 * `@`, a tab or a carriage return gets a single quote in front, so a spreadsheet shows it as text instead of running it as a
 * formula. Text that is a plain number is left as it is.
 */
export function guardCellText(text: string): string {
  if (text === '' || NUMBER_TEXT.test(text)) return text;
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** What the delimited formats write: `raw` leaves the text of the cells as it is (no guard against formulas). */
export interface CopyOptions {
  raw?: boolean;
}

/** A field as RFC 4180 writes it: quoted, with quotes doubled, when it holds one of `special`, a quote or a line break. */
function field(text: string, special: string): string {
  return new RegExp(`[${special}"\\r\\n]`).test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The text of a cell for a spreadsheet: only text (a JS string) can be a formula; numbers, booleans, null and objects are not. */
function delimitedCell(value: unknown, raw: boolean): string {
  const text = cellText(value);
  return !raw && typeof value === 'string' ? guardCellText(text) : text;
}

function delimited(table: CopyTable, separator: string, raw: boolean): string {
  const special = separator === '\t' ? '\\t' : separator;
  const line = (cells: readonly string[]) => cells.map(c => field(c, special)).join(separator);
  const names = raw ? table.columns : table.columns.map(guardCellText);
  return [line(names), ...table.rows.map(row => line(table.columns.map((_, i) => delimitedCell(row[i], raw))))].join('\n');
}

/**
 * Tab-separated, a header row first (a field with a tab, a quote or a line break is quoted, as spreadsheets read it). Text that
 * could run as a formula gets a leading quote, as in the server's CSV export, unless `raw`.
 */
export const toTsv = (table: CopyTable, options: CopyOptions = {}): string => delimited(table, '\t', !!options.raw);

/**
 * Comma-separated by RFC 4180 (a header row; fields with a comma, quote or line break quoted, quotes doubled; lines end with LF).
 * Text that could run as a formula gets a leading quote, as in the server's CSV export, unless `raw`.
 */
export const toCsv = (table: CopyTable, options: CopyOptions = {}): string => delimited(table, ',', !!options.raw);

/**
 * JSON, two spaces deep: an array of objects when the column names are all different; when two columns share a name
 * (`SELECT a.id, b.id`) an object with `columns` and `rows` (arrays), so no value is lost.
 */
export function toJson(table: CopyTable): string {
  const names = new Set(table.columns);
  if (names.size === table.columns.length) {
    const objects = table.rows.map(row => Object.fromEntries(table.columns.map((name, i) => [name, row[i] ?? null])));
    return JSON.stringify(objects, null, 2);
  }
  return JSON.stringify({ columns: table.columns, rows: table.rows.map(row => table.columns.map((_, i) => row[i] ?? null)) }, null, 2);
}

/** The name an INSERT of a query result is written for. */
export const INSERT_PLACEHOLDER_TABLE = 'table_name';

interface SqlValue { text: string; omitted?: boolean; masked?: boolean }

function sqlString(value: string, dialect: SqlDialectName): string {
  const escaped = value.replace(/'/g, "''");
  return `'${dialect === 'mysql' ? escaped.replace(/\\/g, '\\\\') : escaped}'`;
}

function sqlValue(value: unknown, type: string | null, dialect: SqlDialectName): SqlValue {
  if (value === null || value === undefined) return { text: 'NULL' };
  if (typeof value === 'number') return { text: Number.isFinite(value) ? String(value) : 'NULL' };
  if (typeof value === 'bigint') return { text: String(value) };
  if (typeof value === 'boolean') return { text: dialect === 'mssql' || dialect === 'sqlite' ? (value ? '1' : '0') : value ? 'TRUE' : 'FALSE' };
  // The source hid this value: the mask text is not data, so cloning the row must not plant it
  if (value === MASKED_VALUE) return { text: 'NULL', masked: true };
  if (typeof value === 'string') {
    // bigint and decimal travel as strings: a numeric column's number is written as a number
    return { text: isNumericType(type) && PLAIN_NUMBER.test(value.trim()) ? value.trim() : sqlString(value, dialect) };
  }
  if (binarySize(value) !== undefined) return { text: 'NULL', omitted: true };
  return { text: sqlString(JSON.stringify(value) ?? String(value), dialect) };
}

/**
 * One `INSERT INTO <table> (<columns>) VALUES (...);` per row, names quoted for the dialect, strings in single quotes
 * with quotes doubled, numbers (also bigint and decimal strings of a numeric column) unquoted, booleans as the dialect
 * writes them, dates as quoted ISO text, objects as quoted JSON; bytes and values the source masks (`***`) are written as
 * NULL with a comment after the statement (`-- binary omitted`, `-- masked values written as NULL`).
 */
export function toInsert(table: string, data: CopyTable, dialect: SqlDialectName, quoted = false): string {
  const target = quoted ? table : quoteQualified(table, dialect);
  const names = data.columns.map(name => quoteIdentifier(name, dialect)).join(', ');
  return data.rows
    .map(row => {
      const values = data.columns.map((_, i) => sqlValue(row[i], data.types[i] ?? null, dialect));
      const note = [values.some(v => v.omitted) ? 'binary omitted' : '', values.some(v => v.masked) ? 'masked values written as NULL' : ''].filter(Boolean).join(', ');
      return `INSERT INTO ${target} (${names}) VALUES (${values.map(v => v.text).join(', ')});${note ? ` -- ${note}` : ''}`;
    })
    .join('\n');
}

/** The text of `table` in a format. */
export function formatRows(format: CopyFormat, table: CopyTable, insert?: { table: string; dialect: SqlDialectName; quoted?: boolean }, options: CopyOptions = {}): string {
  switch (format) {
    case 'tsv': return toTsv(table, options);
    case 'csv': return toCsv(table, options);
    case 'json': return toJson(table);
    case 'insert': return toInsert(insert?.table ?? 'table_name', table, insert?.dialect ?? 'standard', insert?.quoted);
  }
}
