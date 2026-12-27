/**
 * The one SQL text scanner of the page. Formatting, "Run statement" (the statement under the cursor), the parameter
 * detection (`@name`, `:name`) and the declared-name reading all take their tokens from here, so they agree on what a
 * string, a quoted name, a comment or a statement end is. It follows the quoting rules of the servers' parameter binder
 * for each dialect, in one linear pass:
 *
 * - strings `'..'` with a doubled quote; MySQL also reads `"..."` as a string and takes backslash escapes in both;
 *   PostgreSQL `E'..'` takes backslash escapes; PostgreSQL (and the unknown dialect) has `$$..$$` and `$tag$..$tag$`;
 * - quoted names: `"..."` (not MySQL), backticks (all), `[...]` (SQL Server, SQLite and the unknown dialect);
 * - comments: `--` to the end of the line, MySQL `#`, and block comments (nested in PostgreSQL, SQL Server and SQLite);
 * - `;` ends a statement.
 *
 * A string, quoted name, dollar quote or block comment that is never closed runs to the end of the text and is
 * reported in `unterminatedAt`: the callers do not trust such a text (Format leaves it, "Run statement" runs nothing).
 * The T-SQL `GO` batch separator is not handled anywhere on the page (the servers do not take it either).
 */

/** The dialects the scanner knows (the kit's `SqlDialectName`); `standard` is "unknown", read with the loosest rules. */
export type SqlDialect = 'postgresql' | 'mysql' | 'mssql' | 'sqlite' | 'standard';

export type SqlTokenKind =
  | 'space' | 'word' | 'number' | 'string' | 'ident' | 'comment'
  /** `@name` or `:name` (`name` and `prefix` say which). */
  | 'param'
  /** `@@name`. */
  | 'sysvar'
  /** `$1`, `#temp`: a variable-like name that is neither a keyword nor a parameter. */
  | 'variable'
  | 'terminator' | 'open' | 'close' | 'op' | 'punct';

export interface SqlToken {
  kind: SqlTokenKind;
  text: string;
  start: number;
  end: number;
  /** `param`: the name without its prefix. */
  name?: string;
  prefix?: '@' | ':';
}

export interface SqlScan {
  tokens: SqlToken[];
  /** Where the first string, quoted name, dollar quote or block comment that is not closed starts. */
  unterminatedAt?: number;
}

const WORD_START = /[\p{L}_]/u;
const WORD_PART = /[\p{L}\p{N}_$]/u;
const NAME_START = /[A-Za-z_]/;
const NAME_PART = /[A-Za-z0-9_]/;
const DOLLAR_TAG = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/;
const OPERATOR_PAIRS = new Set([':=', '+=', '-=', '*=', '/=', '%=', '&=', '^=', '|=', '<=', '>=', '<>', '!=', '::']);
const OPERATOR_CHARS = '=+-*/%&|^<>!:~';

interface Rules {
  /** Backslash escapes inside `'..'` and `".."` and `"` is a string (MySQL). */
  mysql: boolean;
  brackets: boolean;
  dollar: boolean;
  nested: boolean;
  eStrings: boolean;
  hashComment: boolean;
}

function rulesOf(dialect: SqlDialect): Rules {
  return {
    mysql: dialect === 'mysql',
    brackets: dialect === 'mssql' || dialect === 'sqlite' || dialect === 'standard',
    dollar: dialect === 'postgresql' || dialect === 'standard',
    nested: dialect === 'postgresql' || dialect === 'mssql' || dialect === 'sqlite',
    eStrings: dialect === 'postgresql',
    hashComment: dialect === 'mysql',
  };
}

/** The scan dialect of a parameter style (`dollar` PostgreSQL, `question` MySQL, `named` SQL Server and SQLite, `generic` unknown). */
export function dialectOfStyle(style: 'dollar' | 'question' | 'named' | 'generic'): SqlDialect {
  return style === 'dollar' ? 'postgresql' : style === 'question' ? 'mysql' : style === 'named' ? 'mssql' : 'standard';
}

/** The tokens of a SQL text, every character in exactly one token (so joining their texts gives the text back). */
export function scanSql(text: string, dialect: SqlDialect = 'standard'): SqlScan {
  const rules = rulesOf(dialect);
  const tokens: SqlToken[] = [];
  let unterminatedAt: number | undefined;
  let i = 0;
  const n = text.length;
  const push = (kind: SqlTokenKind, end: number, extra?: Partial<SqlToken>) => {
    tokens.push({ kind, text: text.slice(i, end), start: i, end, ...extra });
    i = end;
  };
  const open = (at: number) => {
    if (unterminatedAt === undefined) unterminatedAt = at;
  };
  /** The end of the quoted text that starts at `from` (the quote); a doubled quote stays inside, a backslash escapes where `backslash`. */
  const quotedEnd = (from: number, quote: string, backslash: boolean, doubling = true): number => {
    let j = from + 1;
    while (j < n) {
      if (backslash && text[j] === '\\') j += 2;
      else if (text[j] === quote) {
        if (doubling && text[j + 1] === quote) j += 2;
        else return j + 1;
      } else j++;
    }
    open(i);
    return n;
  };
  const blockEnd = (from: number): number => {
    let depth = 0;
    let j = from;
    while (j < n) {
      if (text.startsWith('/*', j) && (rules.nested || depth === 0)) {
        depth++;
        j += 2;
      } else if (text.startsWith('*/', j)) {
        depth--;
        j += 2;
        if (depth === 0) return j;
      } else j++;
    }
    open(from);
    return n;
  };
  const lineEnd = (from: number): number => {
    const end = text.indexOf('\n', from);
    return end < 0 ? n : end;
  };

  while (i < n) {
    const c = text[i];
    const next = text[i + 1];
    const before = i > 0 ? text[i - 1] : '';
    if (/\s/.test(c)) {
      let j = i + 1;
      while (j < n && /\s/.test(text[j])) j++;
      push('space', j);
    } else if (c === '-' && next === '-') push('comment', lineEnd(i));
    else if (c === '#' && rules.hashComment) push('comment', lineEnd(i));
    else if (c === '/' && next === '*') push('comment', blockEnd(i));
    else if (c === "'") push('string', quotedEnd(i, "'", rules.mysql));
    else if (c === '"') push(rules.mysql ? 'string' : 'ident', quotedEnd(i, '"', rules.mysql));
    else if (c === '`') push('ident', quotedEnd(i, '`', false));
    else if (c === '[' && rules.brackets) push('ident', quotedEnd(i, ']', false));
    else if (c === '$' && rules.dollar && !(before && NAME_PART.test(before)) && DOLLAR_TAG.test(text.slice(i, i + 64))) {
      const tag = DOLLAR_TAG.exec(text.slice(i, i + 64))![0];
      const close = text.indexOf(tag, i + tag.length);
      if (close < 0) {
        open(i);
        push('string', n);
      } else push('string', close + tag.length);
    } else if (rules.eStrings && (c === 'E' || c === 'e') && next === "'" && !(before && NAME_PART.test(before))) {
      const end = quotedEnd(i + 1, "'", true);
      push('string', end);
    } else if (c === '@') {
      if (next === '@') {
        let j = i + 2;
        while (j < n && NAME_PART.test(text[j])) j++;
        push('sysvar', j);
      } else if (next !== undefined && NAME_START.test(next) && !(before && NAME_PART.test(before))) {
        let j = i + 2;
        while (j < n && NAME_PART.test(text[j])) j++;
        push('param', j, { name: text.slice(i + 1, j), prefix: '@' });
      } else push('punct', i + 1);
    } else if (c === ':' && next !== ':' && next !== undefined && NAME_START.test(next) && !/[\w\]):'"`]/.test(before)) {
      // Not after a word, a closing bracket or quote, or `:` (`12:30`, `a[1:n]`, `::`, JSON's `"key":true`)
      let j = i + 2;
      while (j < n && NAME_PART.test(text[j])) j++;
      push('param', j, { name: text.slice(i + 1, j), prefix: ':' });
    } else if ((c === '$' || (c === '#' && !rules.hashComment)) && next !== undefined && WORD_PART.test(next)) {
      let j = i + 1;
      while (j < n && WORD_PART.test(text[j])) j++;
      push('variable', j);
    } else if (WORD_START.test(c)) {
      let j = i + 1;
      while (j < n && WORD_PART.test(text[j])) j++;
      push('word', j);
    } else if (c >= '0' && c <= '9') {
      let j = i + 1;
      while (j < n && (/[\p{L}\p{N}_]/u.test(text[j]) || text[j] === '.')) j++;
      push('number', j);
    } else if (c === ';') push('terminator', i + 1);
    else if (c === '(') push('open', i + 1);
    else if (c === ')') push('close', i + 1);
    else if (OPERATOR_PAIRS.has(text.slice(i, i + 2))) push('op', i + 2);
    else if (OPERATOR_CHARS.includes(c)) push('op', i + 1);
    else push('punct', i + 1);
  }
  return { tokens, ...(unterminatedAt !== undefined ? { unterminatedAt } : {}) };
}

/** The texts of the tokens a formatter must never change: strings, quoted names and comments, in order. */
export function protectedTexts(text: string, dialect: SqlDialect): string[] {
  return scanSql(text, dialect).tokens.filter(t => t.kind === 'string' || t.kind === 'ident' || t.kind === 'comment').map(t => t.text);
}

// ── Statements ───────────────────────────────────────────────────────────────────────────────────────────────────

/** One statement of a text: where its piece starts and ends (the end is just after its `;`, or the end of the text). */
export interface SqlPiece {
  start: number;
  end: number;
  /** Where the statement's own text ends (before the `;`). */
  stop: number;
}

/** The pieces of a scanned text, cut at every `;` outside strings, quoted names and comments. */
export function piecesOf(text: string, scan: SqlScan): SqlPiece[] {
  const out: SqlPiece[] = [];
  let start = 0;
  for (const t of scan.tokens) {
    if (t.kind !== 'terminator') continue;
    out.push({ start, end: t.end, stop: t.start });
    start = t.end;
  }
  out.push({ start, end: text.length, stop: text.length });
  return out;
}

// ── Names the statement declares itself ─────────────────────────────────────────────────────────────────────────

/** Words that start a statement (or end the list a `DECLARE`, `SET` or `SELECT` is reading). */
const STATEMENT_WORDS = new Set(
  ('SELECT SET INSERT UPDATE DELETE MERGE EXEC EXECUTE IF ELSE WHILE BEGIN END RETURN PRINT WITH DECLARE CREATE ALTER DROP ' +
    'TRUNCATE THROW RAISERROR USE GO OPEN CLOSE FETCH DEALLOCATE FOR CALL PREPARE WAITFOR BACKUP RESTORE').split(' '),
);
const SET_END_WORDS = new Set([...STATEMENT_WORDS, 'FROM', 'WHERE', 'OUTPUT', 'OPTION', 'ORDER', 'LIMIT']);
const SELECT_END_WORDS = new Set([
  ...STATEMENT_WORDS,
  'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'UNION', 'INTERSECT', 'EXCEPT', 'INTO', 'OPTION', 'LIMIT', 'OFFSET', 'WINDOW',
]);
const SELECT_PREFIX_WORDS = new Set(['ALL', 'DISTINCT', 'TOP', 'PERCENT', 'TIES']);
const ASSIGN_OPERATORS = new Set(['=', ':=', '+=', '-=', '*=', '/=', '%=', '&=', '^=', '|=']);

interface DeclToken {
  kind: 'word' | 'var' | 'sysvar' | 'num' | 'str' | 'op' | 'punct';
  text: string;
}

/**
 * The `@name` variables a statement (or a script) declares or assigns itself, as the SQL writes them, in order of first
 * appearance: the same reading as the servers' `declaredNames` (shared vectors `2026-12-27-sql-declared-names-vectors.json`).
 * Only T-SQL (`mssql`, `sqlite`: the `named` style) and MySQL have any. See the servers' documentation for the rules:
 * `DECLARE` lists, `SET` and `SELECT @a = ...` items (T-SQL), `:=` (MySQL) and `INTO @a, @b`.
 */
export function declaredNamesOf(scan: SqlScan, dialect: SqlDialect): string[] {
  const tsql = dialect === 'mssql' || dialect === 'sqlite';
  const mysql = dialect === 'mysql';
  if (!tsql && !mysql) return [];
  const tokens: DeclToken[] = [];
  for (const t of scan.tokens) {
    switch (t.kind) {
      case 'space': case 'comment': break;
      case 'word': tokens.push({ kind: 'word', text: t.text }); break;
      case 'param':
        if (t.prefix === '@') tokens.push({ kind: 'var', text: t.name! });
        else tokens.push({ kind: 'op', text: ':' }, { kind: 'word', text: t.name! });
        break;
      case 'sysvar': tokens.push({ kind: 'sysvar', text: t.text }); break;
      case 'number': tokens.push({ kind: 'num', text: t.text }); break;
      case 'string': case 'ident': tokens.push({ kind: 'str', text: t.text }); break;
      case 'op': tokens.push({ kind: 'op', text: t.text }); break;
      default: tokens.push({ kind: 'punct', text: t.text });
    }
  }
  const found = new Map<string, string>();
  const add = (name: string): void => {
    if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), name);
  };
  const assigns = (index: number): boolean => index + 1 < tokens.length && tokens[index + 1].kind === 'op' && ASSIGN_OPERATORS.has(tokens[index + 1].text);
  const withTies = (index: number): boolean => index + 1 < tokens.length && tokens[index + 1].text.toUpperCase() === 'TIES';

  let depth = 0;
  let mode: 'declare' | 'set' | 'select' | undefined;
  let modeDepth = 0;
  let expectItem = false;
  let prefix = false;
  let cases = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.kind === 'punct' && token.text === '(') {
      depth++;
      continue;
    }
    if (token.kind === 'punct' && token.text === ')') {
      depth--;
      continue;
    }
    const upper = token.kind === 'word' ? token.text.toUpperCase() : '';
    if (mode !== undefined && depth === modeDepth) {
      if (token.kind === 'punct' && token.text === ';') {
        mode = undefined;
        cases = 0;
      } else if (upper === 'CASE') cases++;
      else if (upper === 'END' && cases > 0) cases--;
      else if (upper && cases === 0 && !(mode === 'select' && prefix && (SELECT_PREFIX_WORDS.has(upper) || (upper === 'WITH' && withTies(index))))) {
        const ends = mode === 'declare' ? STATEMENT_WORDS : mode === 'set' ? SET_END_WORDS : SELECT_END_WORDS;
        if (ends.has(upper)) {
          mode = undefined;
          cases = 0;
        }
      }
    }
    if (upper === 'INTO') {
      let j = index + 1;
      while (j < tokens.length && tokens[j].kind === 'var') {
        add(tokens[j].text);
        if (j + 1 < tokens.length && tokens[j + 1].kind === 'punct' && tokens[j + 1].text === ',') j += 2;
        else break;
      }
    }
    if (token.kind === 'var' && mysql && index + 1 < tokens.length && tokens[index + 1].kind === 'op' && tokens[index + 1].text === ':=') add(token.text);
    if (mode !== undefined && depth > modeDepth && (upper === 'DECLARE' || upper === 'SET' || upper === 'SELECT')) continue;
    if (upper === 'DECLARE' && tsql) {
      mode = 'declare'; modeDepth = depth; expectItem = true; prefix = false; cases = 0;
      continue;
    }
    if (upper === 'SET') {
      mode = 'set'; modeDepth = depth; expectItem = true; prefix = false; cases = 0;
      continue;
    }
    if (upper === 'SELECT' && tsql) {
      mode = 'select'; modeDepth = depth; expectItem = true; prefix = true; cases = 0;
      continue;
    }
    if (mode === undefined || depth !== modeDepth) continue;
    if (token.kind === 'punct' && token.text === ',') {
      expectItem = true;
      prefix = false;
      continue;
    }
    if (!expectItem) continue;
    if (mode === 'select' && prefix && (SELECT_PREFIX_WORDS.has(upper) || token.kind === 'num' || (upper === 'WITH' && withTies(index)))) continue;
    if (token.kind === 'var' && (mode === 'declare' || assigns(index))) add(token.text);
    expectItem = false;
    prefix = false;
  }
  return [...found.values()];
}
