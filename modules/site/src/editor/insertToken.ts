/** The token of a collection field: `{{name}}`, or `{{name|date}}` for a date written as a date. */
export const tokenOf = (name: string, format?: 'date'): string => `{{${name}${format ? `|${format}` : ''}}}`;

/**
 * `token` put into `value` where the selection is (replacing it); a missing selection appends. The caret goes after the token.
 * Positions are UTF-16 offsets, as the DOM gives them, and are clamped to the text.
 */
export function insertToken(value: string, start: number | null, end: number | null, token: string): { value: string; caret: number } {
  const from = Math.min(Math.max(start ?? value.length, 0), value.length);
  const to = Math.min(Math.max(end ?? from, from), value.length);
  return { value: value.slice(0, from) + token + value.slice(to), caret: from + token.length };
}
