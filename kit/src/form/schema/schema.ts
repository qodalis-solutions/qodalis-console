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
  format?: string;
}

/** The kinds of field the form can draw; anything else is a JSON textarea. */
export type FieldKind =
  | 'text' | 'enum' | 'number' | 'boolean' | 'list' | 'map' | 'json' | 'multiline'
  | 'template' | 'expression' | 'cron' | 'duration' | 'command' | 'event-type' | 'time-zone' | 'permission';

const STRING_FORMATS = new Set(['template', 'expression', 'multiline', 'cron', 'duration', 'command', 'event-type', 'time-zone', 'permission', 'json']);

/** How a property is drawn (and checked). Unknown type/keyword combinations are `json`. */
export function fieldKind(prop: JsonSchemaSubset): FieldKind {
  switch (prop.type) {
    case 'string':
      if (prop.enum && prop.enum.length > 0) return 'enum';
      if (prop.format === undefined) return 'template';
      return STRING_FORMATS.has(prop.format) ? (prop.format as FieldKind) : 'template';
    case 'number':
    case 'integer':
      return prop.enum && prop.enum.length > 0 ? 'enum' : 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return prop.items?.type === 'string' || prop.items?.type === 'number' || prop.items?.type === 'integer' ? 'list' : 'json';
    case 'object':
      return prop.format === 'json' ? 'json' : 'map';
    default:
      return 'json';
  }
}

export const CRON_HINT = 'Five fields: minute hour day month weekday, e.g. 0 9 * * 1-5';
export const DURATION_HINT = 'A number and a unit: ms, s, m, h or d, e.g. 30s';

export function isValidCron(text: string): boolean {
  return text.trim().split(/\s+/).length === 5 && /^[\d*/,\-a-zA-Z?LW#]+$/.test(text.trim().replace(/\s+/g, ''));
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

const isBlankValue = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** The text of an object or list that a JSON textarea shows. */
export const jsonText = (v: unknown): string => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2));

function checkValue(prop: JsonSchemaSubset, value: unknown): string | null {
  const kind = fieldKind(prop);
  const numeric = (n: number): string | null => {
    if (prop.minimum !== undefined && n < prop.minimum) return `At least ${prop.minimum}`;
    if (prop.maximum !== undefined && n > prop.maximum) return `At most ${prop.maximum}`;
    return null;
  };
  switch (kind) {
    case 'enum':
      return prop.enum!.some(option => option === value || String(option) === String(value)) ? null : 'Pick one of the listed values';
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
      if (!Number.isFinite(n)) return 'Enter a number';
      if (prop.type === 'integer' && !Number.isInteger(n)) return 'Enter a whole number';
      return numeric(n);
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : 'Must be true or false';
    case 'list': {
      if (!Array.isArray(value)) return 'Must be a list';
      if (prop.items?.type === 'string') return value.every(v => typeof v === 'string') ? null : 'Every item must be text';
      return value.every(v => typeof v === 'number' && Number.isFinite(v)) ? null : 'Every item must be a number';
    }
    case 'map':
      // A string is text the person typed that is not JSON (the form keeps it as typed)
      return typeof value === 'string' ? 'Not valid JSON' : typeof value === 'object' && value !== null && !Array.isArray(value) ? null : 'Must be an object';
    case 'json':
      return typeof value !== 'string' || parsesAsJson(value) ? null : 'Not valid JSON';
    default: {
      if (typeof value !== 'string') return 'Must be text';
      if (kind === 'cron') return isValidCron(value) ? null : CRON_HINT;
      if (kind === 'duration') return isValidDuration(value) ? null : DURATION_HINT;
      if (kind === 'time-zone') return isValidTimeZone(value) ? null : 'Not a known time zone, e.g. Europe/Berlin';
      return null;
    }
  }
}

/**
 * The problems of `value` against `schema`, by property name (English texts; `custom()` takes them as they are).
 * Expression and template syntax is not checked: the server does that.
 */
export function validateAgainstSchema(schema: JsonSchemaSubset, value: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  const required = new Set(schema.required ?? []);
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const v = value?.[name];
    if (isBlankValue(v)) {
      if (required.has(name)) errors[name] = 'Required';
      continue;
    }
    const problem = checkValue(prop, v);
    if (problem) errors[name] = problem;
  }
  return errors;
}
