/** A row of the key/value editor. */
export interface PairRow {
  id: number;
  key: string;
  value: string;
  /** The key is stored (its value is never shown): "Unchanged" with Replace. */
  existing?: boolean;
  /** An existing key whose value is being replaced. */
  replace?: boolean;
  /** An existing key to remove (sent as `null`). */
  removed?: boolean;
}

export const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
export const MAX_PAIRS = 100;

let nextId = 1;
export const newRow = (patch: Partial<PairRow> = {}): PairRow => ({ id: nextId++, key: '', value: '', ...patch });

/** `KEY=value` lines (a `.env` file): blank lines and `#` comments are skipped, `export ` and quotes around a value dropped. */
export function parseEnvLines(text: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim().replace(/^export\s+/, '');
    let value = line.slice(at + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    out.push({ key, value });
  }
  return out;
}

/** The rows after pasting lines: a key already there takes the new value, the others are added; blank rows go. */
export function mergeParsed(rows: PairRow[], parsed: { key: string; value: string }[]): PairRow[] {
  const next = rows.filter(row => row.existing || row.key.trim() !== '' || row.value !== '');
  for (const { key, value } of parsed) {
    const at = next.findIndex(row => row.key === key && !row.removed);
    if (at >= 0) next[at] = { ...next[at], value, ...(next[at].existing ? { replace: true } : {}) };
    else next.push(newRow({ key, value }));
  }
  return next.length ? next : [newRow()];
}

/** The problem with a row's key: `pattern`, `duplicate` or `blank` (null when it is fine). */
export function keyProblem(row: PairRow, rows: readonly PairRow[]): 'blank' | 'pattern' | 'duplicate' | null {
  if (row.existing) return null;
  const key = row.key.trim();
  if (key === '') return 'blank';
  if (!KEY_PATTERN.test(key)) return 'pattern';
  return rows.some(other => other.id !== row.id && !other.removed && other.key.trim() === key) ? 'duplicate' : null;
}
