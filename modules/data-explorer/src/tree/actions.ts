import { copyText, detectSqlDialect, quoteIdentifier, useConsole, type DropdownMenuItem } from '@qodalis/console-kit';
import { countObject, type DataExplorerObject, type DataExplorerSource } from '../api';
import { capabilitiesOf, kindOf, termsOf } from '../capabilities';
import { useI18n } from '../i18n';
import { noun } from '../terms';

const PLAIN_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
/** What needs no quoting in a Redis command: no blank, quote, backslash or control character (C0, DEL, C1). */
// eslint-disable-next-line no-control-regex -- the control characters are what makes a key need quoting
const PLAIN_KEY = /^[^\s"'\\\u0000-\u001f\u007f-\u009f]+$/;
const ESCAPES: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const hex = (byte: number): string => `\\x${byte.toString(16).toUpperCase().padStart(2, '0')}`;

/**
 * A key as the servers read a Redis command (the redis-cli rules): bare when it is plain, else in double quotes with backslash
 * escapes: `\\` for a backslash, `\"` for a double quote, `\n`, `\r` and `\t`, and `\xHH` for any other control character (the
 * servers read a run of `\x` bytes as UTF-8, so a C1 control and a lone surrogate go as their UTF-8 bytes). Single quotes are never
 * used: a key with both kinds of quotes, a backslash, a line break or non-printable bytes reads back as it was. (An empty
 * key cannot be written: a quoted word with nothing in it is dropped.)
 */
export function quoteKey(key: string): string {
  if (key !== '' && PLAIN_KEY.test(key)) return key;
  let out = '"';
  for (const ch of key) {
    const code = ch.codePointAt(0)!;
    if (ESCAPES[ch]) out += ESCAPES[ch];
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0xd800 && code <= 0xdfff)) {
      // A lone surrogate has no UTF-8 form: it is sent as the replacement character, as the browser would encode it
      for (const byte of new TextEncoder().encode(ch)) out += hex(byte);
    } else out += ch;
  }
  return `${out}"`;
}

/**
 * An object's name as the source's query language writes it (the name itself is always one the server listed). A relational
 * name is split at the dot only after its `namespace` (`public.users` in `public`: `public.users`); a dot anywhere else is
 * part of the name (a table named `a.b` is `"a.b"`).
 */
export function nameForQuery(source: DataExplorerSource, name: string, namespace?: string): string {
  switch (kindOf(source)) {
    case 'relational': {
      const dialect = detectSqlDialect(source);
      return namespace && name.startsWith(`${namespace}.`)
        ? `${quoteIdentifier(namespace, dialect)}.${quoteIdentifier(name.slice(namespace.length + 1), dialect)}`
        : quoteIdentifier(name, dialect);
    }
    case 'keyvalue': return quoteKey(name);
    default: return name;
  }
}

const READ_KEY: Record<string, (key: string) => string> = {
  string: key => `GET ${key}`,
  hash: key => `HGETALL ${key}`,
  list: key => `LRANGE ${key} 0 99`,
  set: key => `SMEMBERS ${key}`,
  zset: key => `ZRANGE ${key} 0 99 WITHSCORES`,
  stream: key => `XRANGE ${key} - + COUNT 100`,
};

/** The query a new tab starts with for an object: the first 100 rows, documents or values, in the source's language. */
export function starterQuery(source: DataExplorerSource, object: DataExplorerObject): string {
  switch (kindOf(source)) {
    case 'relational': {
      const name = nameForQuery(source, object.name, object.namespace);
      return detectSqlDialect(source) === 'mssql' ? `SELECT TOP 100 * FROM ${name};` : `SELECT * FROM ${name} LIMIT 100;`;
    }
    case 'document': {
      const target = PLAIN_IDENTIFIER.test(object.name)
        ? `db.${object.name}`
        : `db.getCollection('${object.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')`;
      return `${target}.find({}).limit(100)`;
    }
    case 'keyvalue': {
      const key = quoteKey(object.name);
      return (READ_KEY[object.subtype ?? ''] ?? ((k: string) => `TYPE ${k}`))(key);
    }
    case 'search':
      return `GET /${encodeURIComponent(object.name)}/_search\n{"query": {"match_all": {}}, "size": 100}`;
    default:
      return object.name;
  }
}

/** The prefix of a key before its first `:`; keys without one (or starting with one) have none. */
export function keyPrefix(name: string): string | undefined {
  const at = name.indexOf(':');
  return at > 0 ? name.slice(0, at) : undefined;
}

/** What the tree and the object tab do with an object; `onInsert` is present only while the active tab is a query tab. */
export interface ObjectHandlers {
  onOpen: (object: DataExplorerObject) => void;
  onQuery: (object: DataExplorerObject) => void;
  onDescribe: (object: DataExplorerObject) => void;
  onInsert?: (object: DataExplorerObject) => void;
  /** "Show in diagram": present for a source that can list its relations. */
  onDiagram?: (object: DataExplorerObject) => void;
}

/**
 * The actions of an object row, each present only when the source's capabilities allow it: Open (`browse`), Query
 * (always), Count (`count`), Describe (`describe`), Copy name (always) and Insert name (a query tab is active).
 */
export function useObjectActions(source: DataExplorerSource, handlers: ObjectHandlers) {
  const { t } = useI18n();
  const { fetch, notify } = useConsole();
  const caps = capabilitiesOf(source);
  const terms = termsOf(source);

  async function count(object: DataExplorerObject) {
    const outcome = await countObject(fetch, source.name, object.name);
    if (outcome.kind === 'cancelled') return;
    if (outcome.kind === 'ok') {
      const rows = t(outcome.data.estimated ? 'tree.rowsAbout' : 'tree.rows', { count: outcome.data.count });
      notify(t('tree.countResult', { name: object.label, rows }), 'info');
    } else {
      notify(t('tree.countFailed', { name: object.label, message: outcome.message }), 'error');
    }
  }

  async function copy(object: DataExplorerObject) {
    const ok = await copyText(object.name);
    notify(t(ok ? 'tree.copied' : 'tree.copyFailed', { name: object.name }), ok ? 'success' : 'error');
  }

  const items = (object: DataExplorerObject): DropdownMenuItem[] => {
    const out: DropdownMenuItem[] = [];
    if (caps.browse) out.push({ key: 'open', label: t('tree.actionOpen', { thing: noun(t, terms.object) }), onSelect: () => handlers.onOpen(object) });
    out.push({ key: 'query', label: t('tree.actionQuery'), onSelect: () => handlers.onQuery(object) });
    if (caps.count) out.push({ key: 'count', label: t('tree.actionCount'), onSelect: () => void count(object) });
    if (caps.describe) out.push({ key: 'describe', label: t('tree.actionDescribe'), onSelect: () => handlers.onDescribe(object) });
    const diagram = handlers.onDiagram;
    if (diagram) out.push({ key: 'diagram', label: t('diagram.showInDiagram'), onSelect: () => diagram(object) });
    out.push({ key: 'copy', label: t('tree.actionCopyName'), onSelect: () => void copy(object) });
    const insert = handlers.onInsert;
    if (insert) out.push({ key: 'insert', label: t('tree.actionInsert'), onSelect: () => insert(object) });
    return out;
  };

  /** Enter or a double click: browse the object when the source can, else query it. */
  const activate = (object: DataExplorerObject) => (caps.browse ? handlers.onOpen(object) : handlers.onQuery(object));

  return { items, activate };
}
