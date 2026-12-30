import type { CollectionFieldInfo, CollectionFieldType, DatasetInput, DatasetTestResult } from './api';

/** The types of a collection field, in the order the picker shows them. */
export const FIELD_TYPES: CollectionFieldType[] = ['text', 'longtext', 'markdown', 'number', 'boolean', 'date', 'url', 'image', 'list'];
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const COLUMN_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
export const MAX_NAME = 100;
export const MAX_QUERY = 20000;
export const MAX_LABEL = 100;
export const MAX_FIELDS = 64;
/** How many rows the preview of a collection asks for. */
export const PREVIEW_ROWS = 20;

/** Whether a collection is a form of the site itself (always allowed, nothing to switch). */
export const isFormCollection = (id: string) => id.startsWith('forms/');

/** The site's allowed collections after turning one on or off (the whole new list is what the server wants). */
export function toggled(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter(x => x !== id);
  return on ? [...rest, id] : rest;
}

/** The allowed collections the server no longer offers (a source that was removed), in the site's order. */
export const notOffered = (allowed: readonly string[], offered: ReadonlySet<string>) => allowed.filter(id => !offered.has(id) && !isFormCollection(id));

/** The query without one trailing `;` and the whitespace around it. */
export const stripStatementEnd = (query: string) => query.trim().replace(/;\s*$/, '').trim();

/** One statement only: after one trailing `;` is removed no `;` may be left (a `;` in a string literal is refused too, as the server does). */
export const hasSeveralStatements = (query: string) => stripStatementEnd(query).includes(';');

export type IdProblem = 'required' | 'pattern';
export function validateId(id: string): IdProblem | null {
  if (id === '') return 'required';
  return ID_PATTERN.test(id) ? null : 'pattern';
}

/** A column of the query while the data set is edited: `selected` columns are the public fields. */
export interface ColumnDraft {
  name: string;
  selected: boolean;
  label: string;
  type: CollectionFieldType;
}

/** Whether a column can be a public field (names are `[A-Za-z][A-Za-z0-9_]{0,63}`). */
export const validColumnName = (name: string) => COLUMN_PATTERN.test(name);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const HTTP_URL = /^https?:\/\/\S+$/i;

/** The type that fits the values of a column (its first rows): number, boolean, ISO date, http url, list, long text, else text. */
export function guessType(values: readonly unknown[]): CollectionFieldType {
  const present = values.filter(v => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return 'text';
  if (present.every(v => typeof v === 'number')) return 'number';
  if (present.every(v => typeof v === 'boolean')) return 'boolean';
  if (present.every(v => Array.isArray(v))) return 'list';
  const strings = present.every(v => typeof v === 'string') ? (present as string[]) : null;
  if (!strings) return 'text';
  if (strings.every(v => ISO_DATE.test(v))) return 'date';
  if (strings.every(v => HTTP_URL.test(v))) return 'url';
  if (strings.some(v => v.length > 200 || v.includes('\n'))) return 'longtext';
  return 'text';
}

/** The columns of a stored data set: its fields, all ticked. */
export const columnsFromFields = (fields: readonly CollectionFieldInfo[]): ColumnDraft[] => fields.map(f => ({ name: f.name, selected: true, label: f.label, type: f.type }));

/** The columns of a test: a column that was a field before keeps its tick, label and type; the others start unticked with a guessed type. */
export function columnsFromTest(result: Pick<DatasetTestResult, 'columns' | 'rows'>, before: readonly ColumnDraft[] = []): ColumnDraft[] {
  return result.columns.map(name => {
    const known = before.find(c => c.name === name);
    if (known) return { ...known, selected: known.selected && validColumnName(name) };
    return { name, selected: false, label: name, type: guessType(result.rows.map(r => r[name])) };
  });
}

export type FieldsProblem = 'none' | 'tooMany';
/** `fields` of the form must have 1..64 ticked columns. */
export function validateColumns(columns: readonly ColumnDraft[]): FieldsProblem | null {
  const n = columns.filter(c => c.selected).length;
  if (n < 1) return 'none';
  return n > MAX_FIELDS ? 'tooMany' : null;
}

/** The key field must be one of the ticked columns (or none). */
export const keyOutsideFields = (key: string, columns: readonly ColumnDraft[]) => key !== '' && !columns.some(c => c.selected && c.name === key);

/** The body of a save: the ticked columns as fields (a blank label is the name), the key or null. */
export function toInput(v: { name: string; source: string; query: string; keyField: string; fields: readonly ColumnDraft[] }): Required<Omit<DatasetInput, 'id'>> {
  const fields = v.fields.filter(c => c.selected).map(c => ({ name: c.name, label: c.label.trim() || c.name, type: c.type }));
  return { name: v.name.trim(), source: v.source, query: v.query.trim(), keyField: v.keyField && fields.some(f => f.name === v.keyField) ? v.keyField : null, fields };
}

/** A cell of a rows table as text. */
export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(formatCell).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

