/**
 * The `@name` parameters a query uses, in order of first appearance. `@@name` (SQL Server variables), names inside
 * string literals, quoted identifiers and comments are not parameters.
 */
export function queryParameterNames(query: string): string[] {
  const names: string[] = [];
  let i = 0;
  while (i < query.length) {
    const c = query[i];
    const next = query[i + 1];
    if (c === "'" || c === '"' || c === '`') {
      // A literal or quoted identifier: skip to its end (a doubled quote stays inside)
      i++;
      while (i < query.length) {
        if (query[i] === c) {
          if (query[i + 1] === c) i += 2;
          else break;
        } else i++;
      }
      i++;
    } else if (c === '[') {
      const end = query.indexOf(']', i);
      i = end < 0 ? query.length : end + 1;
    } else if (c === '-' && next === '-') {
      const end = query.indexOf('\n', i);
      i = end < 0 ? query.length : end + 1;
    } else if (c === '/' && next === '*') {
      const end = query.indexOf('*/', i + 2);
      i = end < 0 ? query.length : end + 2;
    } else if (c === '@') {
      if (next === '@') {
        i += 2;
        while (/\w/.test(query[i] ?? '')) i++;
        continue;
      }
      const match = /^[A-Za-z_]\w*/.exec(query.slice(i + 1));
      if (match) {
        if (!names.includes(match[0])) names.push(match[0]);
        i += 1 + match[0].length;
      } else i++;
    } else i++;
  }
  return names;
}

/** The types a parameter can have; the value is sent as the JS type each one names. */
export const PARAMETER_TYPES = ['text', 'number', 'integer', 'boolean', 'date', 'datetime', 'list', 'null'] as const;
export type ParameterType = (typeof PARAMETER_TYPES)[number];

/** The types of a list's items. */
export const ITEM_TYPES = ['text', 'number', 'integer', 'date'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/** Why a value is not valid: the key of the message (`dataExplorer.<key>`). */
export type ParameterProblem = 'errRequired' | 'errNumber' | 'errInteger' | 'errDate' | 'errDateTime' | 'errItem';

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const INTEGER = /^-?\d+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The type a parameter of this name most likely has (a first guess the reader can change). */
export function guessParameterType(name: string): ParameterType {
  const n = name.toLowerCase();
  if (/_at$/.test(n) || n.includes('date') || ['from', 'to', 'since', 'until'].includes(n)) return 'datetime';
  if (/_id$/.test(n) || n === 'limit' || n === 'count') return 'integer';
  if (/^(is|has)_/.test(n)) return 'boolean';
  return 'text';
}

/** One row of the parameters panel: a query parameter's name, type and value as typed. */
export interface ParameterRow {
  name: string;
  type: ParameterType;
  /** The text of the value (`true`/`false` for a boolean, `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` in local time). */
  value: string;
  /** The items of a list. */
  items?: string[];
  itemType?: ItemType;
  /** Added because the query uses the name: it goes away again when the query stops using it (typing `@mi` on the way to `@min`). */
  auto?: boolean;
}

type Typed<T> = { ok: true; value: T } | { ok: false; problem: ParameterProblem };

function parseDate(text: string): Typed<string> {
  const m = DATE.exec(text);
  if (!m) return { ok: false, problem: 'errDate' };
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const valid = d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  return valid ? { ok: true, value: text } : { ok: false, problem: 'errDate' };
}

function parseScalar(type: ItemType | 'number', text: string): Typed<string | number> {
  const t = text.trim();
  if (type === 'text') return { ok: true, value: text };
  if (type === 'date') return t ? parseDate(t) : { ok: false, problem: 'errRequired' };
  if (!t) return { ok: false, problem: 'errRequired' };
  if (type === 'integer') {
    return INTEGER.test(t) && Number.isSafeInteger(Number(t)) ? { ok: true, value: Number(t) } : { ok: false, problem: 'errInteger' };
  }
  return NUMBER.test(t) && Number.isFinite(Number(t)) ? { ok: true, value: Number(t) } : { ok: false, problem: 'errNumber' };
}

/** A local `YYYY-MM-DDTHH:mm[:ss]` as the instant it names in the reader's time zone, ISO in UTC. */
function parseDateTime(text: string): Typed<string> {
  const t = text.trim();
  if (!t) return { ok: false, problem: 'errRequired' };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) return { ok: false, problem: 'errDateTime' };
  const date = new Date(t);
  return Number.isNaN(date.getTime()) ? { ok: false, problem: 'errDateTime' } : { ok: true, value: date.toISOString() };
}

/** The value a row sends, or what is wrong with it. */
export function typedParameterValue(row: ParameterRow): Typed<unknown> & { item?: string } {
  switch (row.type) {
    case 'text': return { ok: true, value: row.value };
    case 'number': return parseScalar('number', row.value);
    case 'integer': return parseScalar('integer', row.value);
    case 'boolean': return { ok: true, value: row.value === 'true' };
    case 'date': return row.value.trim() ? parseScalar('date', row.value) : { ok: false, problem: 'errRequired' };
    case 'datetime': return parseDateTime(row.value);
    case 'null': return { ok: true, value: null };
    case 'list': {
      const out: unknown[] = [];
      for (const item of row.items ?? []) {
        const parsed = parseScalar(row.itemType ?? 'text', item);
        if (!parsed.ok) return { ok: false, problem: 'errItem', item };
        out.push(parsed.value);
      }
      return { ok: true, value: out };
    }
  }
}

/** The rows' problems: the row index, the message key and (for a list) the item that is wrong. Rows without a name are not sent, so they have none. */
export function parameterProblems(rows: readonly ParameterRow[]): { index: number; problem: ParameterProblem; item?: string }[] {
  const out: { index: number; problem: ParameterProblem; item?: string }[] = [];
  rows.forEach((row, index) => {
    if (!row.name.trim()) return;
    const typed = typedParameterValue(row);
    if (!typed.ok) out.push({ index, problem: typed.problem, item: typed.item });
  });
  return out;
}

/** The `parameters` of an execute request: the typed rows with a name; undefined when there are none (invalid values are left out: Run is disabled by then). */
export function buildParameters(rows: readonly ParameterRow[]): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const name = row.name.trim().replace(/^@/, '');
    if (!name) continue;
    const typed = typedParameterValue(row);
    if (typed.ok) out[name] = typed.value;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * `rows` plus a row for every name that has none yet (values empty, the type guessed from the name or taken from
 * `restore`), without the rows added earlier for a name the query no longer uses (as long as the reader has not touched them).
 */
export function withDetectedNames(rows: readonly ParameterRow[], names: readonly string[], restore?: (name: string) => ParameterRow | undefined): ParameterRow[] {
  const kept = rows.filter(r => !r.auto || names.includes(r.name));
  const have = new Set(kept.map(r => r.name));
  const added = names.filter(n => !have.has(n)).map((name): ParameterRow => {
    const saved = restore?.(name);
    if (saved) return { ...saved, name, auto: true };
    const type = guessParameterType(name);
    return { name, type, value: type === 'boolean' ? 'false' : '', auto: true };
  });
  return added.length ? [...kept, ...added] : kept;
}

const STORE_KEY = 'qodalis-console.data-explorer.parameters';
const STORE_LIMIT = 50;

function storeKey(source: string, query: string): string {
  let h = 5381;
  for (let i = 0; i < query.length; i++) h = ((h << 5) + h + query.charCodeAt(i)) | 0;
  return `${source}\n${(h >>> 0).toString(36)}\n${query.length}`;
}

function readStore(): Record<string, ParameterRow[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, ParameterRow[]>) : {};
  } catch {
    return {};
  }
}

/** The rows kept for this source and query text (types and values of an earlier run); undefined when there are none. */
export function loadParameters(source: string, query: string): ParameterRow[] | undefined {
  const rows = readStore()[storeKey(source, query)];
  return Array.isArray(rows) ? rows.filter(r => r && typeof r.name === 'string' && PARAMETER_TYPES.includes(r.type)) : undefined;
}

/** Keeps the named rows for this source and query text (the last 50 are kept). */
export function saveParameters(source: string, query: string, rows: readonly ParameterRow[]): void {
  try {
    const store = readStore();
    const key = storeKey(source, query);
    delete store[key];
    const named = rows.filter(r => r.name.trim()).map((r): ParameterRow => ({ ...r, auto: undefined }));
    if (named.length) store[key] = named;
    const keys = Object.keys(store);
    for (const old of keys.slice(0, Math.max(0, keys.length - STORE_LIMIT))) delete store[old];
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // storage unavailable or full: the values just are not kept
  }
}
