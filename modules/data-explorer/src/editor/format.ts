import { scanSql, type SqlDialect } from './sqlScan';
import type { EditorLanguage } from './statements';

/** The keywords SQL formatting writes in capitals (words that are rarely column names). */
const KEYWORDS = new Set([
  'SELECT', 'DISTINCT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'BETWEEN', 'EXISTS', 'AS', 'ON',
  'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'NATURAL', 'USING', 'GROUP', 'BY', 'ORDER', 'HAVING',
  'LIMIT', 'OFFSET', 'UNION', 'ALL', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CASE', 'WHEN', 'THEN',
  'ELSE', 'END', 'ASC', 'DESC', 'CREATE', 'ALTER', 'DROP', 'TABLE', 'WITH',
]);

/** The clauses that start a line, longest first (each a run of words). */
const CLAUSES: string[][] = [
  ['LEFT', 'OUTER', 'JOIN'], ['RIGHT', 'OUTER', 'JOIN'], ['FULL', 'OUTER', 'JOIN'],
  ['INNER', 'JOIN'], ['LEFT', 'JOIN'], ['RIGHT', 'JOIN'], ['FULL', 'JOIN'], ['CROSS', 'JOIN'], ['NATURAL', 'JOIN'],
  ['GROUP', 'BY'], ['ORDER', 'BY'], ['UNION', 'ALL'], ['INSERT', 'INTO'], ['DELETE', 'FROM'],
  ['JOIN'], ['SELECT'], ['FROM'], ['WHERE'], ['HAVING'], ['LIMIT'], ['OFFSET'], ['UNION'], ['VALUES'], ['UPDATE'], ['SET'],
];

type Token = { type: 'space' | 'word' | 'protected' | 'open' | 'close' | 'other'; text: string };

/** The formatter's tokens from the page's one SQL scanner, or undefined when a string, comment or quoted name is not closed. */
function tokenize(text: string, dialect: SqlDialect): Token[] | undefined {
  const scan = scanSql(text, dialect);
  if (scan.unterminatedAt !== undefined) return undefined;
  return scan.tokens.map((t): Token => {
    switch (t.kind) {
      case 'space': return { type: 'space', text: t.text };
      case 'word': return { type: 'word', text: t.text };
      case 'string': case 'ident': case 'comment': return { type: 'protected', text: t.text };
      case 'open': return { type: 'open', text: t.text };
      case 'close': return { type: 'close', text: t.text };
      default: return { type: 'other', text: t.text };
    }
  });
}

/** How many tokens a clause starting at `at` takes (the words and the spaces between them), or 0 when none starts there. */
function clauseAt(tokens: readonly Token[], at: number): number {
  for (const words of CLAUSES) {
    let length = 0;
    let ok = true;
    for (let w = 0; w < words.length; w++) {
      const index = at + w * 2;
      const token = tokens[index];
      if (!token || token.type !== 'word' || token.text.toUpperCase() !== words[w]) { ok = false; break; }
      if (w < words.length - 1 && tokens[index + 1]?.type !== 'space') { ok = false; break; }
      length = index - at + 1;
    }
    if (ok) return length;
  }
  return 0;
}

function formatSql(text: string, dialect: SqlDialect): string {
  const tokens = tokenize(text, dialect);
  if (!tokens) return text;
  const out: string[] = [];
  let depth = 0;
  // True while only blanks have been written since the last line break (or since the start)
  let lineStart = true;
  const push = (piece: string) => {
    out.push(piece);
    const newline = piece.lastIndexOf('\n');
    if (newline >= 0) lineStart = /^[ \t]*$/.test(piece.slice(newline + 1));
    else if (!/^\s*$/.test(piece)) lineStart = false;
  };
  // The words of a clause already found (`DELETE FROM`: `FROM` is part of it, not a clause of its own)
  let insideClause = -1;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'open') depth++;
    if (token.type === 'close') depth = Math.max(0, depth - 1);
    if (token.type !== 'word') {
      push(token.text);
      continue;
    }
    const before = tokens[i - 1];
    const after = tokens[i + 1];
    const dotted = (before?.type === 'other' && before.text === '.') || (after?.type === 'other' && after.text === '.');
    if (dotted) {
      push(token.text);
      continue;
    }
    const length = depth === 0 && i > insideClause ? clauseAt(tokens, i) : 0;
    if (length > 0) insideClause = i + length - 1;
    if (length > 0 && out.length > 0 && !lineStart) {
      // The clause starts its own line: the blanks before it go
      while (out.length && /^[ \t]+$/.test(out[out.length - 1])) out.pop();
      push('\n');
    }
    const upper = token.text.toUpperCase();
    push(KEYWORDS.has(upper) ? upper : token.text);
  }
  return out.join('');
}

/** Whether the text is strict JSON of an object or an array. */
function isJsonContainer(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

/** Re-indents strict JSON with two spaces, writing every string and number exactly as it was. */
function indentJson(json: string): string {
  let out = '';
  let depth = 0;
  const pad = () => '\n' + '  '.repeat(depth);
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (c === '"') {
      let j = i + 1;
      while (json[j] !== '"') j += json[j] === '\\' ? 2 : 1;
      out += json.slice(i, j + 1);
      i = j;
    } else if (c === '{' || c === '[') {
      let j = i + 1;
      while (/\s/.test(json[j])) j++;
      if (json[j] === (c === '{' ? '}' : ']')) {
        out += c + json[j];
        i = j;
      } else {
        depth++;
        out += c + pad();
      }
    } else if (c === '}' || c === ']') {
      depth--;
      out += pad() + c;
    } else if (c === ',') out += ',' + pad();
    else if (c === ':') out += ': ';
    else if (!/\s/.test(c)) out += c;
  }
  return out;
}

/** The bodies of the JSON-bodied languages: first line (http) kept, the JSON re-indented when it is strict. */
function formatHttp(text: string): string {
  const newline = text.indexOf('\n');
  if (newline < 0) return text;
  const head = text.slice(0, newline);
  const body = text.slice(newline + 1);
  return isJsonContainer(body) ? `${head}\n${indentJson(body.trim())}` : text;
}

/** Re-indents the argument of each call (`find({...})`) that is one strict JSON object or array; anything else stays. */
function formatMongo(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      if (j >= text.length) return text;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '(') {
      // The matching `)`, skipping strings
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        const d = text[j];
        if (d === "'" || d === '"') {
          let k = j + 1;
          while (k < text.length && text[k] !== d) k += text[k] === '\\' ? 2 : 1;
          if (k >= text.length) return text;
          j = k + 1;
          continue;
        }
        if (d === '(') depth++;
        if (d === ')') depth--;
        j++;
      }
      if (depth > 0) return text;
      const argument = text.slice(i + 1, j - 1);
      out += '(' + (isJsonContainer(argument) ? indentJson(argument.trim()) : argument) + ')';
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** What `formatQuery` made of a text: the text, and why it was left as it was when it could not be read with confidence. */
export interface FormatResult {
  text: string;
  /** `unterminated`: a string, comment or quoted name of the SQL is never closed. */
  problem?: 'unterminated';
}

/**
 * The text laid out for reading. SQL: keywords in capitals and the major clauses on their own lines (outside
 * parentheses), nothing else touched, not one character inside a string, comment or quoted name (they are read with the
 * source's `dialect`: backslash escapes in MySQL, `E'..'` and `$$` in PostgreSQL ...). http (Elasticsearch): the JSON
 * body re-indented. mongo: the JSON argument of a call re-indented. redis and text: unchanged. What cannot be read
 * (an open string, a body that is not strict JSON) comes back as it was; for SQL with an open string the result says so.
 */
export function formatQueryResult(text: string, language: EditorLanguage, dialect: SqlDialect = 'standard'): FormatResult {
  try {
    switch (language) {
      case 'sql':
        if (scanSql(text, dialect).unterminatedAt !== undefined) return { text, problem: 'unterminated' };
        return { text: formatSql(text, dialect) };
      case 'http': return { text: formatHttp(text) };
      case 'mongo': return { text: formatMongo(text) };
      default: return { text };
    }
  } catch {
    return { text };
  }
}

/** The text of `formatQueryResult`. */
export function formatQuery(text: string, language: EditorLanguage, dialect: SqlDialect = 'standard'): string {
  return formatQueryResult(text, language, dialect).text;
}
