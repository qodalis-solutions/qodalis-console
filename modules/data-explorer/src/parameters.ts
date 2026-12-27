import type { WireParameterType } from './api';
import { dialectOfStyle, declaredNamesOf, scanSql } from './editor/sqlScan';

/** One placeholder of a query: its name and where it is (`@name` or `:name`). */
interface Placeholder {
  name: string;
  /** Index of the `@` or `:`. */
  start: number;
  /** Index after the name. */
  end: number;
  prefix: '@' | ':';
}

/**
 * How the server binds a SQL source (`bindNamedParameters`): `dollar` Postgres, `question` MySQL, `named` SQL Server and
 * SQLite. The quoting differs (backslash escapes in MySQL, `E'..'` and `$$` in Postgres, `[x]` in SQL Server and SQLite,
 * `#` comments in MySQL), and so what a parameter is. `generic`: a source of another language.
 */
export type ParameterStyle = 'dollar' | 'question' | 'named' | 'generic';

/** The style of a source, from its dialect. */
export function parameterStyleOf(dialect: string): ParameterStyle {
  if (dialect === 'postgresql') return 'dollar';
  if (dialect === 'mysql') return 'question';
  if (dialect === 'mssql' || dialect === 'sqlite') return 'named';
  return 'generic';
}

/**
 * The placeholders of a query, in order: `@name` (what the servers bind) and `:name` (an alias). Not placeholders: `@@name`
 * (SQL Server and MySQL system variables), an `@` or `:` not followed by a name, a name right after a word (`a@b`,
 * `12:30`, `a[1:n]`), PostgreSQL `::casts`, names inside string literals, quoted identifiers, `$$` strings and comments,
 * and a name the statement itself declares or assigns (matched without regard to case, as the servers do). The text is
 * read by the page's one SQL scanner (`editor/sqlScan.ts`) with the quoting rules of the server's binder for `style`.
 */
function placeholders(query: string, style: ParameterStyle = 'generic'): Placeholder[] {
  const dialect = dialectOfStyle(style);
  const scan = scanSql(query, dialect);
  const found: Placeholder[] = scan.tokens
    .filter(t => t.kind === 'param')
    .map(t => ({ name: t.name!, start: t.start, end: t.end, prefix: t.prefix! }));
  if (!found.length) return found;
  const declared = new Set(declaredNamesOf(scan, dialect).map(n => n.toLowerCase()));
  return declared.size ? found.filter(p => !declared.has(p.name.toLowerCase())) : found;
}

/** The `@name` and `:name` parameters a query uses, in order of first appearance. */
export function queryParameterNames(query: string, style: ParameterStyle = 'generic'): string[] {
  const names: string[] = [];
  for (const p of placeholders(query, style)) if (!names.includes(p.name)) names.push(p.name);
  return names;
}

/** A parameter of the query: its name and the first place it is written (`@name` or `:name`, prefix included). */
export interface QueryParameter {
  name: string;
  prefix: '@' | ':';
  from: number;
  to: number;
}

/** The parameters a query uses, once each, in order of first appearance. */
export function queryParameters(query: string, style: ParameterStyle = 'generic'): QueryParameter[] {
  const out: QueryParameter[] = [];
  for (const p of placeholders(query, style)) if (!out.some(q => q.name === p.name)) out.push({ name: p.name, prefix: p.prefix, from: p.start, to: p.end });
  return out;
}

/**
 * The text as the server takes it: `:name` placeholders written as `@name` (the form every SQL source binds). Text
 * without a `:name` is returned as it is.
 */
export function toWireQuery(query: string, style: ParameterStyle = 'generic'): string {
  const colon = placeholders(query, style).filter(p => p.prefix === ':');
  if (!colon.length) return query;
  let out = '';
  let at = 0;
  for (const p of colon) {
    out += `${query.slice(at, p.start)}@${p.name}`;
    at = p.end;
  }
  return out + query.slice(at);
}

/** The placeholders of a query as ranges of its text (`@name` / `:name`, the prefix included), for highlighting. */
export function placeholderRanges(query: string, style: ParameterStyle = 'generic'): { from: number; to: number; name: string }[] {
  return placeholders(query, style).map(p => ({ from: p.start, to: p.end, name: p.name }));
}

/** The types a parameter can have; the value is sent as the JS type each one names (`auto`: a number, a boolean or text, by what was typed). */
export const PARAMETER_TYPES = ['auto', 'text', 'number', 'integer', 'boolean', 'date', 'datetime', 'list', 'null'] as const;
export type ParameterType = (typeof PARAMETER_TYPES)[number];

/** The types of a list's items. */
export const ITEM_TYPES = ['text', 'number', 'integer', 'date'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/** Why a value is not valid: the key of the message (`dataExplorer.<key>`). */
export type ParameterProblem = 'errRequired' | 'errNumber' | 'errInteger' | 'errDate' | 'errDateTime' | 'errItem';

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const INTEGER = /^-?\d+$/;
/** The server's literal grammars for an exact number (no exponent). */
const WIRE_INTEGER = /^[+-]?\d+$/;
const WIRE_DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
/** The most digits an integer typed as Integer may have: the servers bind it exactly (a string beyond what a double holds). */
export const MAX_INTEGER_DIGITS = 40;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Whether a number typed as `text` survives being a JavaScript number with every digit it was typed with: at most 15
 * significant digits (what a double keeps exactly) and, when it is a whole number, inside the safe integer range. What fails
 * this (`12345678901234567.25`, `0.12345678901234567891`, `12345678901234567890`) never passes through `Number`: it is kept
 * as the typed text and sent as a string.
 */
export function isExactNumberText(text: string): boolean {
  const t = text.trim();
  if (!NUMBER.test(t)) return false;
  const n = Number(t);
  if (!Number.isFinite(n)) return false;
  if (INTEGER.test(t)) return Number.isSafeInteger(n);
  if (Number.isInteger(n) && !Number.isSafeInteger(n)) return false;
  const digits = t.replace(/^-/, '').split(/[eE]/)[0].replace('.', '').replace(/^0+/, '').replace(/0+$/, '');
  return digits.length <= 15;
}

/** What `auto` makes of a typed text: a plain number, `true`/`false`, or text (empty text has no type yet). */
export function inferParameterType(text: string): 'number' | 'boolean' | 'text' | undefined {
  const t = text.trim();
  if (!t) return undefined;
  if (/^(true|false)$/i.test(t)) return 'boolean';
  // `007` and numbers beyond what a double holds exactly (integers or decimals) stay text: they would lose digits
  if (isExactNumberText(t) && !/^-?0\d/.test(t)) return 'number';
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
  /** Text type: the empty text is the value (otherwise an empty text means "missing"). */
  empty?: boolean;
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
    if (!INTEGER.test(t) || t.replace('-', '').length > MAX_INTEGER_DIGITS) return { ok: false, problem: 'errInteger' };
    // Beyond what a double holds the typed digits travel as a string (typed `integer`: the server binds them exactly)
    return { ok: true, value: Number.isSafeInteger(Number(t)) ? Number(t) : t };
  }
  // A number a double cannot hold digit for digit is not turned into one: its typed text is the value (the server binds it as text)
  if (!NUMBER.test(t) || !Number.isFinite(Number(t))) return { ok: false, problem: 'errNumber' };
  return { ok: true, value: isExactNumberText(t) ? Number(t) : t };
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
    case 'auto': {
      const kind = inferParameterType(row.value);
      if (!kind) return { ok: false, problem: 'errRequired' };
      if (kind === 'number') return { ok: true, value: Number(row.value.trim()) };
      if (kind === 'boolean') return { ok: true, value: row.value.trim().toLowerCase() === 'true' };
      // A number that is too long for a double: its digits as typed, without the blanks around them
      return { ok: true, value: NUMBER.test(row.value.trim()) ? row.value.trim() : row.value };
    }
    case 'text': return row.value === '' && !row.empty ? { ok: false, problem: 'errRequired' } : { ok: true, value: row.value };
    case 'number': return parseScalar('number', row.value);
    case 'integer': return parseScalar('integer', row.value);
    case 'boolean': return { ok: true, value: row.value === 'true' };
    case 'date': return row.value.trim() ? parseScalar('date', row.value) : { ok: false, problem: 'errRequired' };
    case 'datetime': return parseDateTime(row.value);
    case 'null': return { ok: true, value: null };
    case 'list': {
      if (!(row.items ?? []).length) return { ok: false, problem: 'errRequired' };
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

const ITEM_WIRE: Record<ItemType, WireParameterType> = { text: 'text', number: 'number', integer: 'integer', date: 'date' };

/**
 * The contract's type name of a row (`parameterTypes`), from what is sent: Auto is what it inferred (a number text a double
 * cannot hold goes as a string typed `integer` or `decimal`), a list is typed by its items. Undefined while the row has no value.
 */
export function wireParameterType(row: ParameterRow): WireParameterType | undefined {
  switch (row.type) {
    case 'auto': {
      const t = row.value.trim();
      const kind = inferParameterType(row.value);
      if (!kind) return undefined;
      if (kind === 'boolean') return 'boolean';
      if (kind === 'number') return INTEGER.test(t) ? 'integer' : 'number';
      // Text, unless it is a number too long for a double (a leading-zero number like 007 is exact, so it stays text)
      if (!isExactNumberText(t)) {
        if (WIRE_INTEGER.test(t)) return 'integer';
        if (WIRE_DECIMAL.test(t)) return 'decimal';
      }
      return 'text';
    }
    case 'list': return ITEM_WIRE[row.itemType ?? 'text'];
    case 'datetime': return 'datetime';
    default: return row.type;
  }
}

/**
 * The rows of the parameters panel for the `parameters` of a saved query (names and typed values, as `buildParameters`
 * sends them): a number is a number (an integer when it is whole), a boolean a boolean, null null, a list a list of
 * the items' common type; everything else is text.
 */
export function rowsFromParameters(parameters: Record<string, unknown> | undefined): ParameterRow[] {
  if (!parameters || typeof parameters !== 'object') return [];
  const scalar = (v: unknown): { type: ItemType; text: string } => (typeof v === 'number' ? { type: Number.isInteger(v) ? 'integer' : 'number', text: String(v) } : { type: 'text', text: String(v ?? '') });
  return Object.entries(parameters).map(([name, v]): ParameterRow => {
    if (v === null) return { name, type: 'null', value: '' };
    if (typeof v === 'boolean') return { name, type: 'boolean', value: v ? 'true' : 'false' };
    if (typeof v === 'number') return { name, type: Number.isInteger(v) ? 'integer' : 'number', value: String(v) };
    if (Array.isArray(v)) {
      const items = v.map(scalar);
      const type: ItemType = items.length > 0 && items.every((i) => i.type === 'integer') ? 'integer' : items.length > 0 && items.every((i) => i.type === 'integer' || i.type === 'number') ? 'number' : 'text';
      return { name, type: 'list', value: '', items: items.map((i) => i.text), itemType: type === 'number' ? 'number' : type };
    }
    const text = typeof v === 'string' ? v : JSON.stringify(v);
    return { name, type: 'text', value: text, ...(text === '' ? { empty: true } : {}) };
  });
}

/** The value of a row as a short text (the collapsed summary, the hover in the editor): `NULL`, `[1, 2]`, the text as typed. */
export function parameterSummaryValue(row: ParameterRow): string {
  if (row.type === 'null') return 'NULL';
  if (row.type === 'boolean') return row.value === 'true' ? 'true' : 'false';
  if (row.type === 'list') return `[${(row.items ?? []).join(', ')}]`;
  return row.value === '' && row.empty ? "''" : row.value;
}

/** The items of a list typed as comma-separated text. */
export const listItems = (text: string): string[] => text.split(',').map(i => i.trim()).filter(Boolean);

/** The row of a name as the panel shows it: the stored row, or a fresh one (type auto, no value). */
export function rowOf(rows: readonly ParameterRow[], name: string): ParameterRow {
  return rows.find(r => rowName(r) === name) ?? { name, type: 'auto', value: '' };
}

const rowName = (row: ParameterRow): string => row.name.trim().replace(/^[@:]/, '');

/** The rows for `names`, in that order (a name without a stored row gets a fresh one): what the panel shows and what is sent. */
export function activeRows(rows: readonly ParameterRow[], names: readonly string[]): ParameterRow[] {
  return names.map(name => ({ ...rowOf(rows, name), name }));
}

/** Whether the row has no value to send (an empty field; an empty text counts when the row says it is meant). */
export function isMissing(row: ParameterRow): boolean {
  const typed = typedParameterValue(row);
  return !typed.ok && typed.problem === 'errRequired';
}

/**
 * The names `query` uses that have no value to send: an empty field (of any type that has a field), or no row at all.
 * A text that is empty on purpose (`empty`) counts as given.
 */
export function missingParameterNames(query: string, rows: readonly ParameterRow[], style: ParameterStyle = 'generic'): string[] {
  return queryParameterNames(query, style).filter(name => isMissing(rowOf(rows, name)));
}

/** The problems of the values of `names`: the name, the message key and (for a list) the item that is wrong. Missing values are not problems (Run asks for them). */
export function parameterProblems(rows: readonly ParameterRow[], names: readonly string[]): { name: string; problem: ParameterProblem; item?: string }[] {
  const out: { name: string; problem: ParameterProblem; item?: string }[] = [];
  for (const row of activeRows(rows, names)) {
    const typed = typedParameterValue(row);
    if (!typed.ok && typed.problem !== 'errRequired') out.push({ name: row.name, problem: typed.problem, item: typed.item });
  }
  return out;
}

/** The `parameters` of an execute request: the typed values of `names` (rows of names the query does not use are not sent); undefined when there are none. */
export function buildParameters(rows: readonly ParameterRow[], names: readonly string[]): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const row of activeRows(rows, names)) {
    const typed = typedParameterValue(row);
    if (typed.ok) out[row.name] = typed.value;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The `parameterTypes` of an execute request: the contract's type name of each parameter that is sent. */
export function buildParameterTypes(rows: readonly ParameterRow[], names: readonly string[]): Record<string, WireParameterType> | undefined {
  const out: Record<string, WireParameterType> = {};
  for (const row of activeRows(rows, names)) {
    if (!typedParameterValue(row).ok) continue;
    const type = wireParameterType(row);
    if (type) out[row.name] = type;
  }
  return Object.keys(out).length ? out : undefined;
}

/** What a run of `text` with `rows` sends: the statement as the server takes it, the typed parameters, and what stops it. */
export interface RunRequest {
  query: string;
  parameters: Record<string, unknown> | undefined;
  /** The type each parameter is bound as (sent with `parameters`). */
  parameterTypes: Record<string, WireParameterType> | undefined;
  /** Names with no value. */
  missing: string[];
  /** Names whose value is invalid. */
  invalid: { name: string; problem: ParameterProblem; item?: string }[];
}

/** The one place a run (execute, explain) and the panel's preview get the statement and the parameters from. */
export function buildRunRequest(text: string, rows: readonly ParameterRow[], usesParameters: boolean, style: ParameterStyle = 'generic'): RunRequest {
  if (!usesParameters) return { query: text, parameters: undefined, parameterTypes: undefined, missing: [], invalid: [] };
  const names = queryParameterNames(text, style);
  return { query: toWireQuery(text, style), parameters: buildParameters(rows, names), parameterTypes: buildParameterTypes(rows, names), missing: missingParameterNames(text, rows, style), invalid: parameterProblems(rows, names) };
}

/** Whether the person gave the row anything: a value (an empty text that is meant counts) or another type than Auto. A row without is just the default. */
export function hasContent(row: ParameterRow): boolean {
  return row.type !== 'auto' || row.value !== '' || row.empty === true || (row.items ?? []).length > 0;
}

/**
 * The value and type of the parameter `from` that the text no longer uses go to the new one `to` (a name typed on, or renamed):
 * `from`'s row is taken over by `to` and not left behind. Nothing moves when `to` already has a row of its own.
 */
export function renameRow(rows: readonly ParameterRow[], from: string, to: string): ParameterRow[] {
  const source = rows.find(r => rowName(r) === from);
  if (!source || !hasContent(source) || rows.some(r => rowName(r) === to)) return [...rows];
  return rows.map(r => (r === source ? { ...r, name: to } : r));
}

/** How many names the tab remembers besides the ones its text uses. */
export const REMEMBERED_NAMES = 20;

/**
 * `rows` with `patch` applied to the row of `name` (made when there is none). The rows of names that left the text stay as
 * a memory, the last `REMEMBERED_NAMES` of them: typing the name again brings the value and type back.
 */
export function patchRow(rows: readonly ParameterRow[], names: readonly string[], name: string, patch: Partial<ParameterRow>): ParameterRow[] {
  const others = rows.filter(r => rowName(r) !== name);
  // A row nobody gave a value or a type is the same as no row: it is not kept (typing a name letter by letter leaves nothing behind)
  const next = [...others, { ...rowOf(rows, name), ...patch, name }].filter(hasContent);
  const unused = next.filter(r => !names.includes(rowName(r)));
  const drop = new Set(unused.slice(0, Math.max(0, unused.length - REMEMBERED_NAMES)));
  return next.filter(r => !drop.has(r));
}

/** `rows` plus the restored rows (`restore`: the values kept for this query text) of the names that have none yet. */
export function withRestoredNames(rows: readonly ParameterRow[], names: readonly string[], restore: (name: string) => ParameterRow | undefined): ParameterRow[] {
  const have = new Set(rows.map(rowName));
  const added = names.filter(n => !have.has(n)).flatMap(name => {
    const saved = restore(name);
    return saved ? [{ ...saved, name }] : [];
  });
  return added.length ? [...rows, ...added] : [...rows];
}

const STORE_KEY = 'qodalis-console.data-explorer.parameters';
const STORE_LIMIT = 50;

/** What keeps one person's stored values from another's on a shared browser profile: the server and the user. */
export const parameterScope = (server: string, userId: string): string => `${server}.${userId}`;

const storeKeyOf = (scope: string): string => (scope ? `${STORE_KEY}.${scope}` : STORE_KEY);

function storeKey(source: string, query: string): string {
  let h = 5381;
  for (let i = 0; i < query.length; i++) h = ((h << 5) + h + query.charCodeAt(i)) | 0;
  return `${source}\n${(h >>> 0).toString(36)}\n${query.length}`;
}

function readStore(scope: string): Record<string, ParameterRow[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storeKeyOf(scope)) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, ParameterRow[]>) : {};
  } catch {
    return {};
  }
}

/** The rows kept for this source and query text (types and values of an earlier run); undefined when there are none. `scope`: see `parameterScope`. */
export function loadParameters(source: string, query: string, scope = ''): ParameterRow[] | undefined {
  const rows = readStore(scope)[storeKey(source, query)];
  return Array.isArray(rows) ? rows.filter(r => r && typeof r.name === 'string' && PARAMETER_TYPES.includes(r.type) && hasContent(r)) : undefined;
}

/** Keeps the named rows for this source and query text (the last 50 are kept). */
export function saveParameters(source: string, query: string, rows: readonly ParameterRow[], scope = ''): void {
  try {
    const store = readStore(scope);
    const key = storeKey(source, query);
    delete store[key];
    const named = rows.filter(r => r.name.trim() && hasContent(r));
    if (named.length) store[key] = named;
    const keys = Object.keys(store);
    for (const old of keys.slice(0, Math.max(0, keys.length - STORE_LIMIT))) delete store[old];
    localStorage.setItem(storeKeyOf(scope), JSON.stringify(store));
  } catch {
    // storage unavailable or full: the values just are not kept
  }
}

const OPEN_KEY = 'qodalis-console.data-explorer.parameters-open';
const VIEW_KEY = 'qodalis-console.data-explorer.parameters-view';
const TAB_LIMIT = 50;

/** One value per tab, kept in a stored object (the last 50 tabs are kept). */
function readPerTab(key: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writePerTab(key: string, tabId: string, value: unknown): void {
  try {
    const store = readPerTab(key);
    delete store[tabId];
    store[tabId] = value;
    const keys = Object.keys(store);
    for (const old of keys.slice(0, Math.max(0, keys.length - TAB_LIMIT))) delete store[old];
    localStorage.setItem(key, JSON.stringify(store));
  } catch {
    // storage unavailable: the choice is just not kept
  }
}

/** Whether the reader opened (`true`) or collapsed (`false`) the parameters panel of this tab; undefined: never chosen. */
export function loadPanelOpen(scope: string, tabId: string): boolean | undefined {
  const value = readPerTab(`${OPEN_KEY}.${scope}`)[tabId];
  return typeof value === 'boolean' ? value : undefined;
}

/** Keeps the reader's choice for this tab. */
export function savePanelOpen(scope: string, tabId: string, open: boolean): void {
  writePerTab(`${OPEN_KEY}.${scope}`, tabId, open);
}

/** The views of the parameters panel: the form, the JSON document, and what is really sent. */
export const PANEL_VIEWS = ['form', 'raw', 'preview'] as const;
export type PanelView = (typeof PANEL_VIEWS)[number];

/** The view the reader chose for this tab (`form` until then). */
export function loadPanelView(scope: string, tabId: string): PanelView {
  const value = readPerTab(`${VIEW_KEY}.${scope}`)[tabId];
  return PANEL_VIEWS.find(v => v === value) ?? 'form';
}

export function savePanelView(scope: string, tabId: string, view: PanelView): void {
  writePerTab(`${VIEW_KEY}.${scope}`, tabId, view);
}

const HINT_KEY = 'qodalis-console.data-explorer.parameters-hint';

/** Whether the one-time hint about `@name` has been dismissed or made unnecessary (a parameter was used). */
export function parametersHintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return true;
  }
}

export function markParametersHintSeen(): void {
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    // storage unavailable: the hint may show again
  }
}
