import type { Form, FormField, FormFieldRecord, FormInput, Submission } from './api';

export const FIELD_TYPES = ['text', 'email', 'tel', 'url', 'number', 'date', 'textarea', 'select', 'checkbox'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** Names the public form endpoint uses itself. */
export const RESERVED_NAMES = ['website', '_page', '_block', '_consent'];
export const NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const MAX_FIELDS = 30;
export const MAX_OPTIONS = 50;
export const MAX_NAME = 100;
export const MAX_LABEL = 100;
export const MAX_SUBMIT_LABEL = 60;
export const MAX_TEXT = 500;
export const MAX_CONSENT = 300;
export const MAX_PLACEHOLDER = 200;
/** The longest option of a select. */
export const MAX_OPTION = 200;
export const MAX_RETENTION_DAYS = 3650;
/** The longest `maxLength` a field may ask for (the server stores `textarea` values up to 5000). */
export const MAX_FIELD_LENGTH = 5000;
/** The types that take a `maxLength`. */
export const LENGTH_TYPES: FieldType[] = ['text', 'email', 'tel', 'url', 'textarea'];

let sequence = 0;
export const newKey = () => `f${++sequence}`;

/** A field while it is edited: numbers and the option list as the text of their inputs. */
export interface EditField {
  key: string;
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  maxLength: string;
  placeholder: string;
  /** One option per line (select only). */
  options: string;
  /** Not on the public form: a flow (or a person here) fills it in. */
  setByFlow: boolean;
}

export type FormValues = {
  name: string;
  fields: EditField[];
  submitLabel: string;
  successMessage: string;
  errorMessage: string;
  consentLabel: string;
  notify: boolean;
  retentionDays: string;
  /** Entries are reviewed (approved) before a public list shows them. */
  moderation: boolean;
  /** Names of the form's fields shown publicly once an entry is approved. */
  publicFields: string[];
};

export const blankField = (): EditField => ({ key: newKey(), name: '', label: '', type: 'text', required: false, maxLength: '', placeholder: '', options: '', setByFlow: false });

export const toEditField = (field: FormField): EditField => ({
  key: newKey(),
  name: field.name,
  label: field.label,
  type: field.type,
  required: field.required,
  maxLength: field.maxLength === undefined ? '' : String(field.maxLength),
  placeholder: field.placeholder ?? '',
  options: (field.options ?? []).join('\n'),
  setByFlow: (field as { setByFlow?: boolean }).setByFlow === true,
});

export function emptyFormValues(): FormValues {
  return { name: '', fields: [blankField()], submitLabel: 'Send', successMessage: '', errorMessage: '', consentLabel: '', notify: false, retentionDays: '0', moderation: true, publicFields: [] };
}

export const formValuesFrom = (form: Form): FormValues => ({
  name: form.name,
  fields: form.fields.map(toEditField),
  submitLabel: form.submitLabel,
  successMessage: form.successMessage,
  errorMessage: form.errorMessage,
  consentLabel: form.consentLabel ?? '',
  notify: form.notify,
  retentionDays: String(form.retentionDays),
  moderation: form.moderation !== false,
  publicFields: [...(form.publicFields ?? [])],
});

/** The most fields a form can show publicly. */
export const MAX_PUBLIC_FIELDS = 30;

/** Names a public field may not have: the collection adds its own `id` (the key) and `createdAt`. */
export const RESERVED_PUBLIC: readonly string[] = ['id', 'createdAt'];

/** The public fields that still name a field of the form, once each, in the order of the form's fields. */
export const prunePublicFields = (publicFields: readonly string[], fields: readonly Pick<EditField, 'name'>[]): string[] => {
  const names = new Set(fields.map(f => f.name).filter(n => n && !RESERVED_PUBLIC.includes(n)));
  const wanted = new Set(publicFields);
  return [...names].filter(n => wanted.has(n));
};

/** Whether `publicFields` is a short list of names of existing fields (the Save rule: a field removed or renamed is dropped before). */
export const publicFieldsProblem = (publicFields: readonly string[], fields: readonly Pick<EditField, 'name'>[]): 'count' | 'unknown' | 'reserved' | null => {
  if (publicFields.length > MAX_PUBLIC_FIELDS) return 'count';
  if (publicFields.some(n => RESERVED_PUBLIC.includes(n))) return 'reserved';
  const names = new Set(fields.map(f => f.name));
  return publicFields.some(n => !names.has(n)) ? 'unknown' : null;
};

/** The option lines of a select, trimmed, without blank lines. */
export const optionLines = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean);

/** The API's field from the editor's (empty optional values left out; `maxLength` only for the types that take one; options only for select). */
export function toFormField(field: EditField): FormFieldRecord {
  const length = field.maxLength.trim();
  return {
    name: field.name,
    label: field.label.trim(),
    type: field.type,
    required: field.setByFlow ? false : field.required,
    ...(field.setByFlow ? { setByFlow: true } : {}),
    ...(length !== '' && LENGTH_TYPES.includes(field.type) ? { maxLength: Number(length) } : {}),
    ...(field.placeholder.trim() !== '' ? { placeholder: field.placeholder.trim() } : {}),
    ...(field.type === 'select' ? { options: optionLines(field.options) } : {}),
  };
}

export const formInputFrom = (v: FormValues): FormInput => ({
  name: v.name.trim(),
  fields: v.fields.map(toFormField),
  submitLabel: v.submitLabel.trim(),
  successMessage: v.successMessage.trim(),
  errorMessage: v.errorMessage.trim(),
  consentLabel: v.consentLabel.trim() === '' ? null : v.consentLabel.trim(),
  notify: v.notify,
  retentionDays: Number(v.retentionDays),
  moderation: v.moderation,
  publicFields: prunePublicFields(v.publicFields, v.fields),
});

/** A field name from its label: `Your e-mail` -> `your_e_mail` (a letter first, at most 40 characters). */
export function slugName(label: string): string {
  const folded = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const named = /^[a-z]/.test(folded) ? folded : folded === '' ? '' : `f_${folded}`;
  return named.slice(0, 40).replace(/_+$/, '');
}

export type NameProblem = 'required' | 'format' | 'reserved' | 'duplicate';
export type TextProblem = 'required' | 'long';
export interface FieldProblems {
  name?: NameProblem;
  label?: TextProblem;
  placeholder?: 'long';
  maxLength?: 'number';
  options?: 'required' | 'many' | 'long';
}

export function textProblem(text: string, max: number, optional = false): TextProblem | null {
  const trimmed = text.trim();
  if (trimmed === '') return optional ? null : 'required';
  return [...trimmed].length > max ? 'long' : null;
}

/** The problems of each field (by key): name format, reserved or repeated, label, maxLength, select options. */
export function fieldProblems(fields: readonly EditField[]): Record<string, FieldProblems> {
  const out: Record<string, FieldProblems> = {};
  const seen = new Map<string, number>();
  for (const f of fields) seen.set(f.name, (seen.get(f.name) ?? 0) + 1);
  for (const f of fields) {
    const p: FieldProblems = {};
    if (f.name === '') p.name = 'required';
    else if (RESERVED_NAMES.includes(f.name)) p.name = 'reserved';
    else if (!NAME_PATTERN.test(f.name)) p.name = 'format';
    else if ((seen.get(f.name) ?? 0) > 1) p.name = 'duplicate';
    const label = textProblem(f.label, MAX_LABEL);
    if (label) p.label = label;
    if ([...f.placeholder.trim()].length > MAX_PLACEHOLDER) p.placeholder = 'long';
    const length = f.maxLength.trim();
    if (length !== '' && LENGTH_TYPES.includes(f.type)) {
      const n = Number(length);
      if (!Number.isInteger(n) || n < 1 || n > MAX_FIELD_LENGTH) p.maxLength = 'number';
    }
    if (f.type === 'select') {
      const count = optionLines(f.options).length;
      if (count === 0) p.options = 'required';
      else if (count > MAX_OPTIONS) p.options = 'many';
      else if (optionLines(f.options).some(o => [...o].length > MAX_OPTION)) p.options = 'long';
    }
    if (Object.keys(p).length > 0) out[f.key] = p;
  }
  return out;
}

/** 0..3650, a whole number (0 keeps submissions for good). */
export function retentionProblem(text: string): 'required' | 'range' | null {
  if (text.trim() === '') return 'required';
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= MAX_RETENTION_DAYS ? null : 'range';
}

export type FormProblem = 'name' | 'fields' | 'count' | 'submitLabel' | 'successMessage' | 'errorMessage' | 'consentLabel' | 'retention' | 'publicFields';
/** Which parts of the form stop a save (empty: valid). */
export function formProblems(v: FormValues): FormProblem[] {
  const out: FormProblem[] = [];
  if (textProblem(v.name, MAX_NAME)) out.push('name');
  if (v.fields.length < 1 || v.fields.length > MAX_FIELDS) out.push('count');
  if (Object.keys(fieldProblems(v.fields)).length > 0) out.push('fields');
  if (textProblem(v.submitLabel, MAX_SUBMIT_LABEL)) out.push('submitLabel');
  if (textProblem(v.successMessage, MAX_TEXT)) out.push('successMessage');
  if (textProblem(v.errorMessage, MAX_TEXT)) out.push('errorMessage');
  if (textProblem(v.consentLabel, MAX_CONSENT, true)) out.push('consentLabel');
  if (retentionProblem(v.retentionDays)) out.push('retention');
  if (publicFieldsProblem(v.publicFields, v.fields)) out.push('publicFields');
  return out;
}

/** Moves the item `step` places (-1 up, 1 down); no change at the ends. */
export function moveItem<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const to = index + step;
  const next = [...list];
  if (!next[index] || to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Edits the field `index`; renaming the label also renames the field while its name still is the one made from the old label. */
export function editField(fields: readonly EditField[], index: number, patch: Partial<EditField>): EditField[] {
  return fields.map((f, i) => {
    if (i !== index) return f;
    const next = { ...f, ...patch };
    if (patch.label !== undefined && (f.name === '' || f.name === slugName(f.label))) next.name = slugName(patch.label);
    return next;
  });
}

/** The text of a submitted value for a table cell or a detail row (`yes`/`no` for a checkbox). */
export const cellText = (value: string | boolean | undefined, yes: string, no: string) => (value === undefined ? '' : typeof value === 'boolean' ? (value ? yes : no) : value);

/** The submissions' fields in the form's order, then the keys of the data the form no longer has (a field that was deleted), without `_consent`. */
export function submissionKeys(form: Pick<Form, 'fields'>, submissions: readonly Submission[]): Array<{ name: string; label: string }> {
  const known = form.fields.map(f => ({ name: f.name, label: f.label }));
  const names = new Set(known.map(k => k.name));
  const extra: string[] = [];
  for (const s of submissions) for (const key of Object.keys(s.data)) if (key !== '_consent' && !names.has(key) && !extra.includes(key)) extra.push(key);
  return [...known, ...extra.map(name => ({ name, label: name }))];
}
