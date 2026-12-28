import type { ConfigEntry, ConfigEntryType, ConfigItemField, ConfigItems, ConfigValue, ConfigVisibleWhen } from '../../types';
import type { MessageKey, MessageParams } from '../../i18n';

/**
 * What an input holds while the user edits an entry. Text inputs (string, url, duration, enum, secret, number, json)
 * hold the text as typed, so half-typed numbers and JSON stay as they are; booleans hold a boolean, lists a string[].
 */
export type Draft = string | boolean | string[];

/**
 * One pending change of an entry: a draft of the built-in input, a value from a custom editor, or back to the default
 * (a cleared secret, a removed free key).
 */
export type Edit = { kind: 'set'; draft: Draft } | { kind: 'value'; value: ConfigValue } | { kind: 'reset' };

/** A problem with a value, as a translation key of the `config` namespace and its parameters. */
export interface ValueProblem {
  key: MessageKey;
  params?: MessageParams;
}

const DURATION = /^(\d+)(ms|s|m|h|d)$/;
const DURATION_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** Milliseconds of a duration such as `500ms`, `30s`, `15m`, `12h` or `7d`; undefined when it is not one. */
export function parseDuration(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = DURATION.exec(value.trim());
  return match ? Number(match[1]) * DURATION_MS[match[2]] : undefined;
}

/** The shortest whole unit for milliseconds: 90000 → `90s`, 3600000 → `1h`. */
export function formatDuration(ms: number): string {
  const whole = Math.round(ms);
  if (whole === 0) return '0s';
  for (const unit of ['d', 'h', 'm', 's'] as const) {
    if (whole % DURATION_MS[unit] === 0) return `${whole / DURATION_MS[unit]}${unit}`;
  }
  return `${whole}ms`;
}

/** The input's starting content for a value. Secrets start empty: their value is never sent to the Console. */
export function toDraft(type: ConfigEntryType, value: ConfigValue): Draft {
  switch (type) {
    case 'boolean':
      return value === true;
    case 'string[]':
      return Array.isArray(value) ? value.map(String) : [];
    case 'json':
      return value === null || value === undefined ? '' : JSON.stringify(value, null, 2);
    case 'secret':
      return '';
    case 'connection':
      return typeof value === 'string' ? value : '';
    default:
      return value === null || value === undefined ? '' : String(value);
  }
}

/** The value a draft stands for, or the reason it is not one (a number or JSON that does not parse). */
export function fromDraft(type: ConfigEntryType, draft: Draft): { value: ConfigValue } | { problem: ValueProblem } {
  switch (type) {
    case 'boolean':
      return { value: draft === true };
    case 'string[]':
      return { value: Array.isArray(draft) ? draft : [] };
    case 'number': {
      const text = String(draft).trim();
      const n = Number(text);
      if (text === '' || !Number.isFinite(n)) return { problem: { key: 'config.invalidNumber' } };
      return { value: n };
    }
    case 'json': {
      const text = String(draft).trim();
      if (text === '') return { problem: { key: 'config.invalidJson' } };
      try {
        return { value: JSON.parse(text) as ConfigValue };
      } catch {
        return { problem: { key: 'config.invalidJson' } };
      }
    }
    default:
      return { value: String(draft) };
  }
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true; // a pattern the browser cannot read is the server's to check
  }
}

/**
 * The same rules the server applies (`validateCliConfigValue`), checked while typing so most mistakes show before
 * saving; the server checks again and its per-key errors are shown the same way.
 */
export function validateValue(entry: Pick<ConfigEntry, 'type' | 'validation'> & { items?: ConfigItems }, value: ConfigValue): ValueProblem | null {
  const rules = entry.validation ?? {};
  if (rules.required && isEmpty(value)) return { key: 'config.required' };
  const text = (s: string): ValueProblem | null => {
    if (rules.min !== undefined && s.length < rules.min) return { key: 'config.minLength', params: { min: rules.min } };
    if (rules.max !== undefined && s.length > rules.max) return { key: 'config.maxLength', params: { max: rules.max } };
    if (rules.pattern !== undefined && !matches(rules.pattern, s)) return { key: 'config.pattern', params: { pattern: rules.pattern } };
    return null;
  };
  switch (entry.type) {
    case 'string':
    case 'secret': {
      if (typeof value !== 'string') return null;
      if (value === '' && !rules.required) return null;
      const problem = text(value);
      if (problem) return problem;
      if (rules.options?.length && !rules.options.includes(value)) return { key: 'config.oneOf', params: { options: rules.options.join(', ') } };
      return null;
    }
    case 'url': {
      if (typeof value !== 'string' || value === '') return null;
      let ok = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
      if (ok) {
        try {
          new URL(value);
        } catch {
          ok = false;
        }
      }
      return ok ? text(value) : { key: 'config.invalidUrl' };
    }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { key: 'config.invalidNumber' };
      if (rules.min !== undefined && value < rules.min) return { key: 'config.min', params: { min: rules.min } };
      if (rules.max !== undefined && value > rules.max) return { key: 'config.max', params: { max: rules.max } };
      return null;
    }
    case 'enum': {
      const options = rules.options ?? [];
      return typeof value === 'string' && options.includes(value) ? null : { key: 'config.oneOf', params: { options: options.join(', ') } };
    }
    case 'string[]': {
      if (!Array.isArray(value)) return null;
      if (rules.min !== undefined && value.length < rules.min) return { key: 'config.minItems', params: { min: rules.min } };
      if (rules.max !== undefined && value.length > rules.max) return { key: 'config.maxItems', params: { max: rules.max } };
      for (const item of value as string[]) {
        if (rules.pattern !== undefined && !matches(rules.pattern, item)) return { key: 'config.itemPattern', params: { item, pattern: rules.pattern } };
        if (rules.options?.length && !rules.options.includes(item)) return { key: 'config.itemOneOf', params: { item, options: rules.options.join(', ') } };
      }
      return null;
    }
    case 'duration': {
      const ms = parseDuration(value);
      if (ms === undefined) return { key: 'config.invalidDuration' };
      if (rules.min !== undefined && ms < rules.min) return { key: 'config.min', params: { min: formatDuration(rules.min) } };
      if (rules.max !== undefined && ms > rules.max) return { key: 'config.max', params: { max: formatDuration(rules.max) } };
      return null;
    }
    case 'json':
      return entry.items ? validateItems(entry.items, value) : null;
    default:
      return null;
  }
}

/** The rows of an `items` setting as objects: the array as it is, or the object's entries with their key in `keyField`. */
export function itemsToRows(items: ConfigItems, value: ConfigValue): Record<string, unknown>[] {
  if (items.keyField && value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>).map(([key, row]) => ({ ...(row && typeof row === 'object' ? row as Record<string, unknown> : {}), [items.keyField as string]: key }));
  }
  return Array.isArray(value) ? value.map(row => (row && typeof row === 'object' ? { ...(row as Record<string, unknown>) } : {})) : [];
}

/** The stored JSON for rows: an array, or with `keyField` an object keyed by that field (the key is not repeated in the row). */
export function rowsToValue(items: ConfigItems, rows: readonly Record<string, unknown>[]): ConfigValue {
  const keyField = items.keyField;
  if (!keyField) return rows.map(row => ({ ...row }));
  const keys = rows.map(row => String(row[keyField] ?? '').trim());
  // A blank or repeated key cannot be an object's key: the rows stay an array so the check can name the problem
  if (keys.some(key => key === '') || new Set(keys).size !== keys.length) return rows.map(row => ({ ...row }));
  const out: Record<string, unknown> = {};
  rows.forEach((row, i) => {
    const { [keyField]: _key, ...rest } = row;
    void _key;
    out[keys[i]] = rest;
  });
  return out;
}

/** A row's field as a setting entry, to check a cell with the same rules as a setting. */
function fieldRules(field: ConfigItemField): Pick<ConfigEntry, 'type' | 'validation'> {
  return { type: field.type, validation: field.validation };
}

/** The problem with one cell of a row (a missing required value, a number that is not one, a bound), or nothing. */
export function validateCell(field: ConfigItemField, value: unknown): ValueProblem | null {
  const rules = field.validation ?? {};
  if (isEmpty(value)) return rules.required ? { key: 'config.required' } : null;
  if (field.type === 'boolean' || field.type === 'secret' || field.type === 'connection') return null;
  if (field.type === 'number' && typeof value === 'string') {
    const n = Number(value.trim());
    if (value.trim() === '' || !Number.isFinite(n)) return { key: 'config.invalidNumber' };
    return validateValue(fieldRules(field), n);
  }
  return validateValue(fieldRules(field), value as ConfigValue);
}

/** Checks every row of an `items` setting against its fields; the first problem names the row and the field. */
export function validateItems(items: ConfigItems, value: ConfigValue): ValueProblem | null {
  const rows = itemsToRows(items, value);
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    for (const field of items.fields) {
      if (!cellVisible(items, rows[i], field)) continue;
      const cell = rows[i][field.key];
      if (validateCell(field, cell ?? field.default ?? '')) return { key: 'config.itemsInvalid', params: { row: i + 1, field: field.label || field.key } };
    }
    if (items.keyField) {
      const key = String(rows[i][items.keyField] ?? '').trim();
      if (key === '') return { key: 'config.itemsInvalid', params: { row: i + 1, field: items.fields.find(f => f.key === items.keyField)?.label || items.keyField } };
      if (seen.has(key)) return { key: 'config.itemsDuplicate', params: { row: i + 1, key } };
      seen.add(key);
    }
  }
  return null;
}

/** The value an entry has right now: the pending edit if there is one, else the stored value (a secret: whether it is set). */
export function effectiveValue(entry: ConfigEntry, edit: Edit | undefined): ConfigValue {
  if (edit?.kind === 'reset') return entry.sensitive || entry.type === 'secret' ? null : entry.default;
  if (edit?.kind === 'value') return edit.value;
  if (edit?.kind === 'set') {
    if (entry.type === 'secret' || entry.sensitive) return String(edit.draft) === '' ? null : String(edit.draft);
    const parsed = fromDraft(entry.type, edit.draft);
    return 'value' in parsed ? parsed.value : (edit.draft as ConfigValue);
  }
  return entry.sensitive || entry.type === 'secret' ? (entry.isSet || entry.secretRef ? true : null) : entry.value;
}

function sameScalar(a: unknown, b: unknown): boolean {
  return a === b || (a != null && b != null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b));
}

/**
 * Whether a `visibleWhen` condition holds, given the value of a setting by key (a key nothing has is `null`). As the
 * server judges it: every form the condition has must hold, and a condition with none of the known forms holds.
 */
export function conditionHolds(when: ConfigVisibleWhen, valueOf: (key: string) => ConfigValue | undefined): boolean {
  const value = when.key === undefined ? null : (valueOf(when.key) ?? null);
  if (when.notEmpty !== undefined && isEmpty(value) !== !when.notEmpty) return false;
  if (Array.isArray(when.in) && !when.in.some(option => sameScalar(option, value))) return false;
  if ('equals' in when && !(sameScalar(when.equals, value) || (when.equals === null && isEmpty(value)))) return false;
  if (when.startsWith !== undefined) {
    const prefixes = Array.isArray(when.startsWith) ? when.startsWith : [when.startsWith];
    if (!(typeof value === 'string' && prefixes.some(prefix => typeof prefix === 'string' && value.startsWith(prefix)))) return false;
  }
  if (Array.isArray(when.anyOf) && !when.anyOf.some(c => c && typeof c === 'object' && conditionHolds(c, valueOf))) return false;
  return true;
}

/** Whether `value` satisfies a `visibleWhen` condition on one setting. */
export function conditionMet(when: ConfigVisibleWhen, value: ConfigValue): boolean {
  return conditionHolds(when, () => value);
}

/** A row's cell as the editor shows it: the cell, else the field's starting value. */
export function startValue(field: ConfigItemField): unknown {
  if (field.default !== undefined && field.default !== null) return field.default;
  return field.type === 'boolean' ? false : '';
}

/** Whether a row's field shows: its `visibleWhen` holds for the other cells of the same row. */
export function cellVisible(items: ConfigItems, row: Record<string, unknown>, field: ConfigItemField): boolean {
  const when = field.visibleWhen;
  if (!when || typeof when !== 'object') return true;
  return conditionHolds(when, key => {
    const sibling = items.fields.find(f => f.key === key);
    return (row[key] ?? (sibling ? startValue(sibling) : null)) as ConfigValue;
  });
}

/**
 * The entries to show and check now: those whose `visibleWhen` holds for the other setting's current value (its pending
 * edit, else its stored value). A hidden entry is not required and keeps its stored value.
 */
export function visibleEntries<T extends ConfigEntry>(entries: readonly T[], edits: Readonly<Record<string, Edit | undefined>>): T[] {
  const byKey = new Map(entries.map(e => [e.key, e]));
  return entries.filter(entry => {
    const when = entry.visibleWhen;
    if (!when || typeof when !== 'object') return true;
    // A condition on a setting that is not there cannot be judged: the entry stays visible
    if (when.key !== undefined && !byKey.has(when.key)) return true;
    return conditionHolds(when, key => {
      const other = byKey.get(key);
      return other ? effectiveValue(other, edits[other.key]) : null;
    });
  });
}

/** A required setting that has no value yet (counting what is being typed). */
export function isMissing(entry: ConfigEntry, edit: Edit | undefined): boolean {
  return entry.required === true && isEmpty(effectiveValue(entry, edit));
}

/** What an edit sends (`null` resets), or the problem that keeps it from being saved. */
export function editChange(entry: ConfigEntry, edit: Edit): { value: ConfigValue } | { problem: ValueProblem } {
  if (edit.kind === 'reset') return { value: null };
  const parsed = edit.kind === 'value' ? { value: edit.value } : fromDraft(entry.type, edit.draft);
  if ('problem' in parsed) return parsed;
  const problem = validateValue(entry, parsed.value);
  return problem ? { problem } : parsed;
}

/** Two values are the same setting (deep, key order of objects included as JSON sees it). */
export function sameValue(a: ConfigValue | undefined, b: ConfigValue | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Whether an edit changes anything: a draft equal to the current value is no change. A secret draft always is. */
export function isChange(entry: ConfigEntry, edit: Edit): boolean {
  if (edit.kind === 'reset') return entry.sensitive ? entry.isSet === true : !sameValue(entry.value, entry.default);
  if (entry.sensitive || entry.type === 'secret') return true;
  const parsed = edit.kind === 'value' ? { value: edit.value } : fromDraft(entry.type, edit.draft);
  return !('value' in parsed) || !sameValue(parsed.value, entry.value);
}

/** A value for the diff and the read-only view; secrets show only whether they are set. */
export function displayValue(value: ConfigValue | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value === '' ? '""' : value;
  if (Array.isArray(value) && value.every(v => typeof v === 'string')) return value.length ? (value as string[]).join(', ') : '[]';
  return JSON.stringify(value);
}

/** Whether an entry matches the search text (key, label, description, case-insensitive). */
export function entryMatches(entry: ConfigEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [entry.key, entry.label, entry.description].some(s => typeof s === 'string' && s.toLowerCase().includes(q));
}

/** The type a new free key gets from what was typed into the "add" row. */
export const FREE_KEY_TYPES: readonly ConfigEntryType[] = ['string', 'number', 'boolean', 'string[]', 'json'];

/** Keys the server accepts (`CLI_CONFIG_KEY`). */
export const CONFIG_KEY = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

/** A free key added in the Console, as an entry of its section until it is saved. */
export function freeEntry(key: string, type: ConfigEntryType): ConfigEntry {
  return {
    key,
    label: key,
    description: '',
    type,
    value: null,
    default: null,
    source: 'runtime',
    mutable: true,
    requiresRestart: false,
    sensitive: false,
  };
}
