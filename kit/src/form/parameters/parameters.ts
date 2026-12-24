import type { FormError } from '../rules';
import { validateAgainstSchema, type JsonSchemaSubset } from '../schema/schema';

export const PARAMETER_TYPES = ['string', 'text', 'number', 'boolean', 'select', 'json'] as const;
export type ParameterType = (typeof PARAMETER_TYPES)[number];

/** One parameter of a flow, a job or an action (spec section 7b). */
export interface ParameterDef {
  /** `^[a-z][a-zA-Z0-9_]{0,39}$`. */
  name: string;
  title?: string;
  description?: string;
  type: ParameterType;
  required?: boolean;
  /** Of the declared type: text, number, boolean, one of `options`, or a JSON value. */
  default?: unknown;
  /** For `select`. */
  options?: string[];
}

export const PARAMETER_NAME = /^[a-z][a-zA-Z0-9_]{0,39}$/;
export const MAX_PARAMETERS = 30;

export const emptyParameter = (): ParameterDef => ({ name: '', type: 'string' });

const isBlank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** The list as stored: blanks left out (empty titles, defaults, options). */
export function cleanParameters(params: readonly ParameterDef[]): ParameterDef[] {
  return params.map(p => {
    const out: ParameterDef = { name: p.name.trim(), type: p.type };
    if (p.title?.trim()) out.title = p.title.trim();
    if (p.description?.trim()) out.description = p.description.trim();
    if (p.required) out.required = true;
    if (p.type === 'select') out.options = (p.options ?? []).map(o => o.trim()).filter(Boolean);
    if (!isBlank(p.default)) out.default = p.default;
    return out;
  });
}

/** What is wrong with the list, by `<index>.<property>` (`0.name`, `1.options`) or `list`; kit message keys. */
export function validateParameters(params: readonly ParameterDef[]): Record<string, FormError> {
  const errors: Record<string, FormError> = {};
  if (params.length > MAX_PARAMETERS) errors.list = { key: 'paramTooMany' };
  const seen = new Set<string>();
  params.forEach((p, i) => {
    const name = p.name.trim();
    if (!name) errors[`${i}.name`] = { key: 'formRequired' };
    else if (!PARAMETER_NAME.test(name)) errors[`${i}.name`] = { key: 'paramNameInvalid' };
    else if (seen.has(name)) errors[`${i}.name`] = { key: 'paramNameTaken' };
    seen.add(name);
    if (p.type === 'select' && (p.options ?? []).filter(o => o.trim()).length === 0) errors[`${i}.options`] = { key: 'paramOptionsNeeded' };
    if (p.type === 'number' && !isBlank(p.default) && typeof p.default !== 'number') errors[`${i}.default`] = { key: 'formNumber' };
    if (p.type === 'select' && !isBlank(p.default) && !(p.options ?? []).includes(String(p.default))) errors[`${i}.default`] = { key: 'schemaPickListed' };
  });
  return errors;
}

/** The JSON Schema a form for these parameters is drawn from (and values are checked against). Unnamed or badly named ones are skipped. */
export function parametersToSchema(params: readonly ParameterDef[]): JsonSchemaSubset {
  const named = params.filter(p => PARAMETER_NAME.test(p.name));
  const property = (p: ParameterDef): JsonSchemaSubset => {
    const base: JsonSchemaSubset = { title: p.title || p.name, ...(p.description ? { description: p.description } : {}) };
    const def = p.default;
    switch (p.type) {
      case 'number': return { ...base, type: 'number', ...(typeof def === 'number' ? { default: def } : {}) };
      case 'boolean': return { ...base, type: 'boolean', ...(typeof def === 'boolean' ? { default: def } : {}) };
      case 'select': return { ...base, type: 'string', enum: (p.options ?? []).filter(Boolean), ...(typeof def === 'string' && def ? { default: def } : {}) };
      case 'json': return { ...base, type: 'string', format: 'json', ...(isBlank(def) ? {} : { default: def }) };
      case 'text': return { ...base, type: 'string', format: 'multiline', ...(typeof def === 'string' && def ? { default: def } : {}) };
      default: return { ...base, type: 'string', ...(typeof def === 'string' && def ? { default: def } : {}) };
    }
  };
  return { type: 'object', properties: Object.fromEntries(named.map(p => [p.name, property(p)])), required: named.filter(p => p.required).map(p => p.name) };
}

/** `values` with the default of every parameter that has none (what a run does for a value left out). */
export function applyParameterDefaults(params: readonly ParameterDef[], values: Record<string, unknown>): Record<string, unknown> {
  const out = { ...values };
  for (const p of params) if (out[p.name] === undefined && !isBlank(p.default)) out[p.name] = p.default;
  return out;
}

/** The problems of `values` for the parameters (kit message keys by parameter name), defaults applied first. */
export const validateParameterValues = (params: readonly ParameterDef[], values: Record<string, unknown>) =>
  validateAgainstSchema(parametersToSchema(params), applyParameterDefaults(params, values));

/** The schema of a raw JSON Schema `inputSchema` as parameters, or null when it is not simple enough (nothing is lost converting it). */
export function schemaToParameters(schema: unknown): ParameterDef[] | null {
  const s = schema as { type?: string; properties?: Record<string, Record<string, unknown>>; required?: unknown; [k: string]: unknown } | null;
  if (!s || typeof s !== 'object' || s.type !== 'object' || !s.properties || typeof s.properties !== 'object') return null;
  const allowedTop = new Set(['type', 'properties', 'required', 'title', 'description', 'additionalProperties', '$schema']);
  if (Object.keys(s).some(k => !allowedTop.has(k))) return null;
  const required = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
  const out: ParameterDef[] = [];
  for (const [name, raw] of Object.entries(s.properties)) {
    if (!PARAMETER_NAME.test(name) || !raw || typeof raw !== 'object') return null;
    const allowed = new Set(['type', 'title', 'description', 'default', 'enum', 'format']);
    if (Object.keys(raw).some(k => !allowed.has(k))) return null;
    const p: ParameterDef = { name, type: 'string' };
    if (typeof raw.title === 'string') p.title = raw.title;
    if (typeof raw.description === 'string') p.description = raw.description;
    if (required.has(name)) p.required = true;
    if (Array.isArray(raw.enum)) {
      if (raw.type !== 'string' || !raw.enum.every(o => typeof o === 'string')) return null;
      p.type = 'select';
      p.options = raw.enum as string[];
    } else if (raw.type === 'string') {
      p.type = raw.format === 'multiline' ? 'text' : 'string';
      if (raw.format !== undefined && raw.format !== 'multiline') return null;
    } else if (raw.type === 'number' || raw.type === 'integer') {
      if (raw.type === 'integer') return null;
      p.type = 'number';
    } else if (raw.type === 'boolean') {
      p.type = 'boolean';
    } else {
      return null;
    }
    if (raw.default !== undefined) p.default = raw.default;
    out.push(p);
  }
  return out.length <= MAX_PARAMETERS ? out : null;
}
