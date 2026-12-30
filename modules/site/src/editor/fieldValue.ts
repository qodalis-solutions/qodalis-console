import type { Field } from '@qodalis/site-engine';
import { addressProblem } from '../pickers/linkRules';

/** The field's type as text: the catalogue may know types this build does not (they render as plain text). */
export type AnyField = Omit<Field, 'type'> & { type: string; /** Older catalogues: a regular expression for string fields. */ pattern?: string };

/** A client-side check result: a message key (under `site.`) with its placeholders, translated by the component. */
export interface LocalError {
  key: string;
  params?: Record<string, string | number>;
}

export const DEFAULT_MAX_LENGTH: Record<string, number> = { string: 300, text: 2000, markdown: 20000, anchor: 64, anchorRef: 64 };
export const DEFAULT_MAX_ITEMS = 24;
export const ANCHOR_PATTERN = /^[a-z0-9-]{1,64}$/;

/** The length in code points (what the engine counts). */
export const codePointLength = (s: string): number => [...s].length;

export const isTextType = (type: string): boolean => type === 'string' || type === 'text' || type === 'markdown' || type === 'anchor' || type === 'anchorRef';

/** The longest value a text field takes (catalogue `maxLength`, else the type's default), undefined for other types. */
export function maxLengthOf(field: AnyField): number | undefined {
  if (!isTextType(field.type)) return undefined;
  return field.maxLength ?? DEFAULT_MAX_LENGTH[field.type];
}

const clone = <T,>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

/** The value a new field starts with: the catalogue default; a required select with no default takes its first option; else undefined (absent). */
export function defaultFor(field: AnyField): unknown {
  if (field.default !== undefined) return clone(field.default);
  if (field.type === 'select' && field.required && field.options?.length) return field.options[0].value;
  return undefined;
}

/** Whether the value counts as "not filled in" (a `required` field refuses it). `false` is a value. */
export function isEmptyValue(field: AnyField, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  switch (field.type) {
    case 'number': return typeof value !== 'number' || !Number.isFinite(value);
    case 'boolean': return typeof value !== 'boolean';
    case 'list': return !Array.isArray(value) || value.length === 0;
    case 'link': return typeof value !== 'object';
    case 'select': return value === '';
    default: return typeof value === 'string' ? value.trim() === '' : false;
  }
}

type Row = Record<string, unknown>;

/** A new list row: each item field with its default (absent ones left out). */
export function newRow(itemFields: readonly AnyField[]): Row {
  const row: Row = {};
  for (const f of itemFields) {
    const v = defaultFor(f);
    if (v !== undefined) row[f.name] = v;
  }
  return row;
}

const asList = (list: unknown): Row[] => (Array.isArray(list) ? (list as Row[]) : []);

/** Sets or (value undefined) removes one field of a row. */
export function setRow(list: unknown, index: number, patch: Row): Row[] {
  return asList(list).map((row, i) => {
    if (i !== index) return row;
    const next: Row = { ...row, ...patch };
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[k];
    return next;
  });
}

export function moveRow(list: unknown, from: number, to: number): Row[] {
  const rows = [...asList(list)];
  if (from === to || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return rows;
  const [row] = rows.splice(from, 1);
  rows.splice(to, 0, row);
  return rows;
}

export function removeRow(list: unknown, index: number): Row[] {
  return asList(list).filter((_, i) => i !== index);
}

export function duplicateRow(list: unknown, index: number): Row[] {
  const rows = [...asList(list)];
  if (index < 0 || index >= rows.length) return rows;
  rows.splice(index + 1, 0, clone(rows[index]));
  return rows;
}

export function addRow(list: unknown, itemFields: readonly AnyField[]): Row[] {
  return [...asList(list), newRow(itemFields)];
}

/**
 * The first problem the browser can see (the editor's validation is the authority); null when fine. `required` is whether the
 * field must be filled in now (default: the catalogue's `required`; a `requiredWhen` field passes what `isRequiredIn` says).
 */
export function localErrors(field: AnyField, value: unknown, required: boolean = !!field.required): LocalError | null {
  if (isEmptyValue(field, value)) return required && field.type !== 'boolean' ? { key: 'form.error.required' } : null;
  switch (field.type) {
    case 'string': case 'text': case 'markdown': case 'anchor': case 'anchorRef': {
      if (typeof value !== 'string') return null;
      const max = maxLengthOf(field);
      if (max !== undefined && codePointLength(value) > max) return { key: 'form.error.tooLong', params: { max } };
      if ((field.type === 'anchor' || field.type === 'anchorRef') && !ANCHOR_PATTERN.test(value)) return { key: 'form.error.anchor' };
      if (field.pattern) {
        try {
          if (!new RegExp(`^(?:${field.pattern})$`, 'u').test(value)) return { key: field.name === 'anchor' ? 'form.error.anchor' : 'form.error.pattern' };
        } catch { /* an invalid pattern is the catalogue's problem */ }
      }
      return null;
    }
    case 'number': {
      const n = value as number;
      if (field.min !== undefined && n < field.min) return { key: 'form.error.min', params: { min: field.min } };
      if (field.max !== undefined && n > field.max) return { key: 'form.error.max', params: { max: field.max } };
      return null;
    }
    case 'link': {
      const link = value as { type?: string; url?: string; pageId?: string };
      if (link.type === 'url') return addressProblem(link.url ?? '') ? { key: 'form.error.address' } : null;
      if (link.type === 'page') return link.pageId ? null : { key: 'form.error.required' };
      return null;
    }
    case 'list': {
      const max = field.maxItems ?? DEFAULT_MAX_ITEMS;
      return Array.isArray(value) && value.length > max ? { key: 'form.error.tooMany', params: { max } } : null;
    }
    default:
      return null;
  }
}
