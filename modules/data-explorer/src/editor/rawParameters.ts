// The parameters as one JSON document (name -> value), the "Raw" view of the panel, and how it maps to and from the form's rows.
import { isExactNumberText, isMissing, rowOf, typedParameterValue, type ItemType, type ParameterRow, type ParameterType } from '../parameters';

/** A JSON value; numbers keep their literal text, so a 64-bit integer is never rounded by a parser. */
export type JsonNode =
  | { kind: 'number'; raw: string }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' }
  | { kind: 'array'; items: JsonNode[] }
  | { kind: 'object' };

/** One entry of the document's object. */
export interface RawMember {
  key: string;
  node: JsonNode;
  /** The value as written, kept when the key is not a parameter of the query. */
  src: string;
  /** A comment after the value: `/* missing *\/` (a placeholder for a value not given yet) or `/* invalid *\/` (typed text the form refuses). */
  flag?: 'missing' | 'invalid';
}

/** Why a document does not parse: the message key (`dataExplorer.rawError_<code>`) and where. */
export type RawErrorCode = 'unexpectedChar' | 'unexpectedEnd' | 'notObject' | 'unterminatedString' | 'trailing';
export interface RawError {
  code: RawErrorCode;
  line: number;
  column: number;
  /** The character that was not expected. */
  char?: string;
}
export type RawParse = { ok: true; members: RawMember[] } | ({ ok: false } & RawError);

class Failure extends Error {
  constructor(readonly code: RawErrorCode, readonly at: number, readonly char?: string) {
    super(code);
  }
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/;
const DEPTH_LIMIT = 50;

/** Parses the document: an object of values, `//` and `/* *\/` comments allowed, a trailing comma tolerated. Numbers stay as written. */
export function parseRaw(text: string): RawParse {
  let i = 0;
  let flag: RawMember['flag'];
  const fail = (code: RawErrorCode, at = i): never => {
    throw new Failure(code, at, text[at]);
  };
  const skip = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text.startsWith('//', i)) {
        while (i < text.length && text[i] !== '\n') i++;
      } else if (text.startsWith('/*', i)) {
        const end = text.indexOf('*/', i + 2);
        if (end < 0) fail('unexpectedEnd', text.length);
        const comment = text.slice(i + 2, end).trim();
        if (comment === 'missing' || comment === 'invalid') flag = comment;
        i = end + 2;
      } else return;
    }
  };
  const expect = (char: string) => {
    skip();
    if (i >= text.length) fail('unexpectedEnd', text.length);
    if (text[i] !== char) fail('unexpectedChar');
    i++;
  };
  const string = (): string => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') i++;
      if (text[i] === '\n') break;
      i++;
    }
    if (text[i] !== '"') fail('unterminatedString', start);
    i++;
    try {
      return JSON.parse(text.slice(start, i)) as string;
    } catch {
      return fail('unexpectedChar', start);
    }
  };
  const value = (depth: number): JsonNode => {
    skip();
    if (i >= text.length) fail('unexpectedEnd', text.length);
    if (depth > DEPTH_LIMIT) fail('unexpectedChar');
    const c = text[i];
    if (c === '"') return { kind: 'string', value: string() };
    if (c === '{') {
      i++;
      skip();
      if (text[i] === '}') {
        i++;
        return { kind: 'object' };
      }
      for (;;) {
        skip();
        if (text[i] === '}') break;
        if (text[i] !== '"') fail(i >= text.length ? 'unexpectedEnd' : 'unexpectedChar');
        string();
        expect(':');
        value(depth + 1);
        skip();
        if (text[i] === ',') i++;
        else if (text[i] !== '}') fail(i >= text.length ? 'unexpectedEnd' : 'unexpectedChar');
      }
      i++;
      return { kind: 'object' };
    }
    if (c === '[') {
      i++;
      const items: JsonNode[] = [];
      for (;;) {
        skip();
        if (text[i] === ']') break;
        items.push(value(depth + 1));
        skip();
        if (text[i] === ',') i++;
        else if (text[i] !== ']') fail(i >= text.length ? 'unexpectedEnd' : 'unexpectedChar');
      }
      i++;
      return { kind: 'array', items };
    }
    for (const [word, node] of [['true', { kind: 'boolean', value: true }], ['false', { kind: 'boolean', value: false }], ['null', { kind: 'null' }]] as const) {
      if (text.startsWith(word, i) && !/\w/.test(text[i + word.length] ?? '')) {
        i += word.length;
        return node;
      }
    }
    const number = NUMBER.exec(text.slice(i));
    if (number && !/[\w.]/.test(text[i + number[0].length] ?? '')) {
      i += number[0].length;
      return { kind: 'number', raw: number[0] };
    }
    return fail('unexpectedChar');
  };
  try {
    skip();
    if (i >= text.length) fail('unexpectedEnd', text.length);
    if (text[i] !== '{') fail('notObject');
    i++;
    const members: RawMember[] = [];
    for (;;) {
      skip();
      if (text[i] === '}') break;
      if (i >= text.length) fail('unexpectedEnd', text.length);
      if (text[i] !== '"') fail('unexpectedChar');
      const key = string();
      expect(':');
      skip();
      flag = undefined;
      const from = i;
      const node = value(1);
      const to = i;
      skip();
      members.push({ key, node, src: text.slice(from, to), ...(flag ? { flag } : {}) });
      if (text[i] === ',') {
        i++;
        // a placeholder comment may follow the comma
        const before = i;
        skip();
        const last = members[members.length - 1];
        if (flag && !last.flag && /^\s*\/\*/.test(text.slice(before, i))) last.flag = flag;
      } else if (text[i] !== '}') fail(i >= text.length ? 'unexpectedEnd' : 'unexpectedChar');
    }
    i++;
    skip();
    if (i < text.length) fail('trailing');
    return { ok: true, members };
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    const before = text.slice(0, Math.min(e.at, text.length));
    const line = before.split('\n').length;
    return { ok: false, code: e.code, line, column: before.length - before.lastIndexOf('\n'), ...(e.char !== undefined ? { char: e.char } : {}) };
  }
}

const jsonText = (value: unknown): string => (Array.isArray(value) ? `[${value.map(jsonText).join(', ')}]` : JSON.stringify(value));

/** The text of a form's value in the document: typed as sent; a missing one is `null /* missing *\/`; a refused one is its text with `/* invalid *\/`. */
function entry(row: ParameterRow): { text: string; flag?: 'missing' | 'invalid' } {
  const typed = typedParameterValue(row);
  if (typed.ok) return { text: jsonText(typed.value) };
  if (typed.problem === 'errRequired') return { text: 'null', flag: 'missing' };
  return { text: row.type === 'list' ? jsonText(row.items ?? []) : jsonText(row.value), flag: 'invalid' };
}

/** The document for the form: one entry per name in order of the query (`keep`: names whose entry of the `previous` document stays as written), then the entries of the previous document that no name uses. */
export function rawDocument(rows: readonly ParameterRow[], names: readonly string[], previous: readonly RawMember[] = [], keep: readonly string[] = []): string {
  const extras = previous.filter(m => !names.includes(m.key));
  const lines = [
    ...names.map(name => {
      const kept = keep.includes(name) ? [...previous].reverse().find(m => m.key === name) : undefined;
      if (kept) return `${JSON.stringify(name)}: ${kept.src}${kept.flag ? ` /* ${kept.flag} */` : ''}`;
      const e = entry(rowOf(rows, name));
      return `${JSON.stringify(name)}: ${e.text}${e.flag ? ` /* ${e.flag} */` : ''}`;
    }),
    ...extras.map(m => `${JSON.stringify(m.key)}: ${m.src}${m.flag ? ` /* ${m.flag} */` : ''}`),
  ];
  return lines.length ? `{\n${lines.map(l => `  ${l}`).join(',\n')}\n}` : '{}';
}

const MISSING = ['auto', 'text', 'number', 'integer', 'date', 'datetime', 'list'] as const satisfies readonly ParameterType[];

const pad = (n: number) => String(n).padStart(2, '0');
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** The local `YYYY-MM-DDTHH:mm[:ss]` of an ISO instant (what the form's date-and-time field holds), or undefined when it has no exact form (fractions of a second). */
function localDateTime(iso: string): string | undefined {
  if (!INSTANT.test(iso)) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getMilliseconds() !== 0) return undefined;
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getSeconds() ? `${base}:${pad(d.getSeconds())}` : base;
}

const isInt = (raw: string) => /^-?\d+$/.test(raw);
const exact = isExactNumberText;

function listRow(name: string, items: JsonNode[], existing: ParameterRow): ParameterRow | undefined {
  const base = { name, type: 'list' as const };
  if (!items.length) return { ...base, value: '', items: [], itemType: existing.itemType ?? 'text' };
  if (items.every(n => n.kind === 'number')) {
    const raws = items.map(n => (n as { raw: string }).raw);
    // numbers a double cannot hold exactly stay text, so their digits are sent as written
    const itemType: ItemType = !raws.every(exact) ? 'text' : raws.every(isInt) ? 'integer' : 'number';
    return { ...base, value: raws.join(', '), items: raws, itemType };
  }
  if (items.every(n => n.kind === 'string')) {
    const texts = items.map(n => (n as { value: string }).value);
    return { ...base, value: texts.join(', '), items: texts, itemType: texts.every(v => DATE_ONLY.test(v)) ? 'date' : 'text' };
  }
  return undefined;
}

/**
 * The row a document value stands for, or undefined when a parameter cannot be that value. The JSON type decides the
 * form's type (number: Number, string: Text, boolean, null, array: List), except that a string stays a Date or a Date and
 * time when the row already is one and the string is one. A number that a double cannot hold exactly (a 64-bit
 * integer) becomes Auto text, which sends its digits as a string.
 */
export function rowFromNode(name: string, member: RawMember, existing: ParameterRow): ParameterRow | undefined {
  const { node } = member;
  switch (node.kind) {
    case 'null': {
      if (member.flag === 'missing') {
        const type = (MISSING as readonly string[]).includes(existing.type) ? existing.type : 'auto';
        return { name, type, value: '', ...(type === 'list' ? { items: [], itemType: existing.itemType ?? 'text' } : {}) };
      }
      return { name, type: 'null', value: '' };
    }
    case 'boolean': return { name, type: 'boolean', value: node.value ? 'true' : 'false' };
    case 'number':
      if (!exact(node.raw)) return { name, type: 'auto', value: node.raw };
      return { name, type: existing.type === 'integer' && isInt(node.raw) ? 'integer' : 'number', value: node.raw };
    case 'string': {
      if (node.value === '') return { name, type: 'text', value: '', empty: true };
      if (existing.type === 'date' && DATE_ONLY.test(node.value)) return { name, type: 'date', value: node.value };
      if (existing.type === 'datetime') {
        const local = localDateTime(node.value);
        if (local) return { name, type: 'datetime', value: local };
      }
      return { name, type: 'text', value: node.value };
    }
    case 'array': return listRow(name, node.items, existing);
    default: return undefined;
  }
}

const meaning = (row: ParameterRow): string => {
  const typed = typedParameterValue(row);
  return JSON.stringify(typed.ok ? ['ok', typed.value] : ['err', typed.problem]);
};

/** What a document says about the query's parameters. */
export interface RawApplied {
  rows: ParameterRow[];
  /** Names whose value is something a parameter cannot be (an object, a list of mixed items). */
  unsupported: string[];
  /** Keys that are not parameters of the query (kept in the document, not sent). */
  unused: string[];
  /** Parameters the document does not have at all. */
  absent: string[];
  /** The document says something the rows did not (so `rows` differs from the ones given). */
  changed: boolean;
}

/**
 * The form's rows after the document was edited. A row whose value means what the document says keeps its type and text
 * (a typed `5` in an Auto field stays Auto); the others take the document's type. Parameters the document leaves out
 * lose their value (they are missing).
 */
export function applyRaw(rows: readonly ParameterRow[], names: readonly string[], members: readonly RawMember[]): RawApplied {
  const next = rows.map(r => ({ ...r }));
  let changed = false;
  const unsupported: string[] = [];
  const absent: string[] = [];
  const set = (row: ParameterRow) => {
    changed = true;
    const at = next.findIndex(r => r.name.trim().replace(/^[@:]/, '') === row.name);
    if (at >= 0) next[at] = row;
    else next.push(row);
  };
  for (const name of names) {
    const member = [...members].reverse().find(m => m.key === name);
    const existing = rowOf(rows, name);
    if (!member) {
      absent.push(name);
      if (!isMissing(existing)) set(rowFromNode(name, { key: name, node: { kind: 'null' }, src: 'null', flag: 'missing' }, existing)!);
      continue;
    }
    // A refused value written back by the form is the form's own: nothing to take from it
    if (member.flag === 'invalid') continue;
    const row = rowFromNode(name, member, existing);
    if (!row) {
      unsupported.push(name);
      continue;
    }
    if (meaning(row) !== meaning(existing)) set(row);
  }
  const unusedKeys = [...new Set(members.map(m => m.key).filter(k => !names.includes(k)))];
  return { rows: changed ? next : [...rows], unsupported, unused: unusedKeys, absent, changed };
}

/** The preview of the parameters of a request: the object as sent, pretty-printed, with a comment line for each value that is missing or refused. */
export function previewDocument(parameters: Record<string, unknown> | undefined, notes: readonly string[]): string {
  const lines = JSON.stringify(parameters ?? {}, null, 2).split('\n');
  if (!notes.length) return lines.join('\n');
  const comments = notes.map(n => `  // ${n}`);
  return lines.length === 1 ? ['{', ...comments, '}'].join('\n') : [...lines.slice(0, -1), ...comments, lines[lines.length - 1]].join('\n');
}
