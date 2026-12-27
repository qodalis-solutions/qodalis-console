import { piecesOf, scanSql, type SqlDialect } from './sqlScan';

export type EditorLanguage = 'sql' | 'mongo' | 'redis' | 'http' | 'text';

/** The statement `statementAt` found; `problem`: the text could not be split with confidence, so no statement is given. */
export interface StatementAt {
  text: string;
  index: number;
  problem?: 'unterminated';
}

/**
 * The statement around `offset` and its position among the statements. SQL: split on `;` outside strings, quoted
 * names, comments and dollar quotes, read with the quoting rules of the source's `dialect` (backslash escapes in MySQL,
 * `E'..'` and `$$` in PostgreSQL ...); a cursor just after a `;` belongs to the statement before it; a cursor in
 * whitespace between statements takes the one before (or the first one). A statement that holds a string, quoted
 * name or comment that is never closed is not given (`problem: 'unterminated'`, empty text): where it ends cannot be
 * known. Every other language: the whole text, index 0.
 */
export function statementAt(text: string, offset: number, language: EditorLanguage, dialect: SqlDialect = 'standard'): StatementAt {
  if (language !== 'sql') return { text, index: 0 };
  const scan = scanSql(text, dialect);
  const list = piecesOf(text, scan).filter((p) => text.slice(p.start, p.stop).trim() !== '');
  if (list.length === 0) return { text: '', index: 0 };
  const at = Math.max(0, Math.min(offset, text.length));
  // Offset `start` is the end of the piece before (just after its `;`), except for the very first piece
  const found = list.findIndex((p) => (p.start === 0 ? at >= p.start : at > p.start) && at <= p.end);
  let index = found;
  if (index < 0) {
    // In whitespace that belongs to a skipped piece: the statement before it, else the one after
    const before = list.filter((p) => p.end <= at).length - 1;
    index = before >= 0 ? before : 0;
  }
  const piece = list[index];
  // The unterminated text runs to the end, so only the piece that holds its start (the last one) is in doubt
  if (scan.unterminatedAt !== undefined && scan.unterminatedAt >= piece.start && scan.unterminatedAt < piece.end) {
    return { text: '', index, problem: 'unterminated' };
  }
  return { text: text.slice(piece.start, piece.stop).trim(), index };
}

/** The statements of a SQL text (trimmed, empty pieces left out), split as `statementAt` splits them. */
export function statementsOf(text: string, dialect: SqlDialect = 'standard'): string[] {
  const scan = scanSql(text, dialect);
  return piecesOf(text, scan).map((p) => text.slice(p.start, p.stop).trim()).filter(Boolean);
}
