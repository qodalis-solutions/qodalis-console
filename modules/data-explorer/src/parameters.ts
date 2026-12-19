/** One row of the parameters panel: a query parameter's name and its value as typed. */
export interface ParameterRow {
  name: string;
  value: string;
  /** Added because the query uses the name: it goes away again when the query stops using it (typing `@mi` on the way to `@min`). */
  auto?: boolean;
}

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

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * A typed value as the server gets it: a JSON array (`[1,2]`) as an array, `true`/`false` as booleans, a text that is
 * wholly a number as a number, anything else as the text.
 */
export function parseParameterValue(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // not JSON: a text
    }
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (NUMBER.test(trimmed)) {
    const number = Number(trimmed);
    // Numbers that JSON cannot hold exactly stay text, so no digit is lost
    if (Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number))) return number;
  }
  return text;
}

/** The `parameters` of an execute request: the rows with a name; undefined when there are none. */
export function buildParameters(rows: readonly ParameterRow[]): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const name = row.name.trim().replace(/^@/, '');
    if (name) out[name] = parseParameterValue(row.value);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * `rows` plus a row for every name that has none yet (values empty), without the rows added earlier for a name the query
 * no longer uses (as long as the reader has not touched them).
 */
export function withDetectedNames(rows: readonly ParameterRow[], names: readonly string[]): ParameterRow[] {
  const kept = rows.filter(r => !r.auto || names.includes(r.name));
  const have = new Set(kept.map(r => r.name));
  const added = names.filter(n => !have.has(n)).map((name): ParameterRow => ({ name, value: '', auto: true }));
  return added.length ? [...kept, ...added] : kept;
}
