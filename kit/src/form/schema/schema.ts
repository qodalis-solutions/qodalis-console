import type { FormError } from '../rules';

/** What the server says an input can be chosen from (the keyword `choices` of a step's schema or a parameter). */
export interface SchemaChoices {
  provider: string;
  params?: Record<string, string | number | boolean>;
  /** Provider parameter → key of a sibling input of the same form; an empty sibling or a template leaves the parameter out. */
  paramsFrom?: Record<string, string>;
  allowCustom?: boolean;
}

/** The JSON Schema subset the flows and jobs plugins describe their settings with (spec section 7). */
export interface JsonSchemaSubset {
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchemaSubset>;
  required?: string[];
  enum?: readonly (string | number | boolean)[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  items?: JsonSchemaSubset;
  /** `file`: a path in the server's file storage, chosen with the file picker. */
  format?: string;
  /** `format: file`: the kind of file to choose (`image`, `video`, `audio`, `font`, `document`, `any`). */
  fileKind?: string;
  /** `format: file`: extensions to accept (`['.png', '.jpg']`). */
  accept?: string[];
  /** The server's list this input is chosen from (`GET /choices/{provider}`); `paramsFrom` takes a provider parameter from a sibling input of the same form. */
  choices?: SchemaChoices;
  /** An object that allows keys beyond its `properties` (`true` or a schema) is a key/value editor, not a group. */
  additionalProperties?: boolean | JsonSchemaSubset;
}

/** The kinds of field the form can draw; anything else is a JSON textarea. */
export type FieldKind =
  | 'text' | 'enum' | 'number' | 'boolean' | 'list' | 'map' | 'json' | 'multiline'
  | 'choice' | 'choice-list' | 'group' | 'template' | 'expression' | 'cron' | 'duration' | 'command' | 'event-type' | 'time-zone' | 'permission' | 'sql' | 'file';

const STRING_FORMATS = new Set(['template', 'expression', 'multiline', 'cron', 'duration', 'command', 'event-type', 'time-zone', 'permission', 'json', 'sql', 'file']);

/** How a property is drawn (and checked). Unknown type/keyword combinations are `json`. */
export function fieldKind(prop: JsonSchemaSubset): FieldKind {
  switch (prop.type) {
    case 'string':
      if (prop.enum && prop.enum.length > 0) return 'enum';
      if (prop.choices?.provider) return 'choice';
      if (prop.format === undefined) return 'template';
      return STRING_FORMATS.has(prop.format) ? (prop.format as FieldKind) : 'template';
    case 'number':
    case 'integer':
      return prop.enum && prop.enum.length > 0 ? 'enum' : 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      if ((prop.choices?.provider || prop.items?.choices?.provider) && (prop.items === undefined || prop.items.type === 'string')) return 'choice-list';
      return prop.items?.type === 'string' || prop.items?.type === 'number' || prop.items?.type === 'integer' ? 'list' : 'json';
    case 'object':
      // An object that names its members is a group of fields (a collapsed section); one without is free key/value pairs
      return prop.format === 'json' ? 'json' : prop.properties && Object.keys(prop.properties).length > 0 && (prop.additionalProperties === undefined || prop.additionalProperties === false) ? 'group' : 'map';
    default:
      return 'json';
  }
}


export function isValidCron(text: string): boolean {
  const fields = text.trim().split(/\s+/);
  return fields.length === 5 && fields.every(f => /^[\d*/,-]+$/.test(f));
}

export const isValidDuration = (text: string): boolean => /^\d+(\.\d+)?(ms|s|m|h|d)$/.test(text.trim());

export function isValidTimeZone(text: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: text.trim() });
    return true;
  } catch {
    return false;
  }
}

function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a value counts as not given. `{}` is blank only for an optional key/value input: a required one that holds `{}`
 * is given (the server accepts it), and a group holding `{}` is checked member by member (the server reports its
 * missing members), so the form and the server agree.
 */
const isBlankValue = (v: unknown, prop: JsonSchemaSubset, required: boolean) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0 && !required && fieldKind(prop) !== 'group');

/** The text of an object or list that a JSON textarea shows. */
export const jsonText = (v: unknown): string => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2));

function checkValue(prop: JsonSchemaSubset, value: unknown): FormError | null {
  const kind = fieldKind(prop);
  const numeric = (n: number): FormError | null => {
    if (prop.minimum !== undefined && n < prop.minimum) return { key: 'formMin', params: { min: prop.minimum } };
    if (prop.maximum !== undefined && n > prop.maximum) return { key: 'formMax', params: { max: prop.maximum } };
    return null;
  };
  switch (kind) {
    case 'enum':
      return prop.enum!.some(option => option === value || String(option) === String(value)) ? null : { key: 'schemaPickListed' };
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
      if (!Number.isFinite(n)) return { key: 'formNumber' };
      if (prop.type === 'integer' && !Number.isInteger(n)) return { key: 'formInteger' };
      return numeric(n);
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : { key: 'schemaBoolean' };
    case 'list':
    case 'choice-list': {
      if (!Array.isArray(value)) return { key: 'schemaList' };
      // A number in a list of text stays as written (an expected status of 200 beside "2xx")
      if (prop.items?.enum && !value.every(v => prop.items!.enum!.some(o => o === v || String(o) === String(v)))) return { key: 'schemaPickListed' };
      if (prop.items?.type === 'string') return value.every(v => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) ? null : { key: 'schemaItemsText' };
      return value.every(v => typeof v === 'number' && Number.isFinite(v)) ? null : { key: 'schemaItemsNumber' };
    }
    case 'map':
      // A string is text the person typed that is not JSON (the form keeps it as typed)
      return typeof value === 'string' ? { key: 'formJson' } : typeof value === 'object' && value !== null && !Array.isArray(value) ? null : { key: 'schemaObject' };
    case 'group': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return { key: 'schemaObject' };
      // The first problem of a member stands for the group (its fields show their own)
      return Object.values(validateAgainstSchema(prop, value as Record<string, unknown>))[0] ?? null;
    }
    case 'json':
      return typeof value !== 'string' || parsesAsJson(value) ? null : { key: 'formJson' };
    default: {
      if (typeof value !== 'string') return { key: 'schemaText' };
      if (kind === 'cron') return isValidCron(value) ? null : { key: 'schemaCronHint' };
      if (kind === 'duration') return isValidDuration(value) ? null : { key: 'schemaDurationHint' };
      if (kind === 'time-zone') return isValidTimeZone(value) ? null : { key: 'schemaTimeZone' };
      return null;
    }
  }
}

/**
 * The problems of `value` against `schema`, by property name (kit message keys, translated by the form; `custom()` takes them as they are).
 * Expression and template syntax is not checked: the server does that.
 */
export function validateAgainstSchema(schema: JsonSchemaSubset, value: Record<string, unknown>): Record<string, FormError> {
  const errors: Record<string, FormError> = {};
  const required = new Set(schema.required ?? []);
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const v = value?.[name];
    if (isBlankValue(v, prop, required.has(name))) {
      if (required.has(name)) errors[name] = { key: 'formRequired' };
      continue;
    }
    const problem = checkValue(prop, v);
    if (problem) errors[name] = problem;
  }
  return errors;
}
