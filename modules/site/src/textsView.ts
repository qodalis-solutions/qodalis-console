
/** The rules of a site text (the engine's `validateSiteTexts`): the name, the count and the length. */
export const TEXT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const MAX_TEXTS = 100;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_TEXT_NAME = 40;
// tab and new line are allowed, every other control character is not
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

export type NameProblem = 'required' | 'format' | 'duplicate';
export type ValueProblem = 'long' | 'control';

export function nameProblem(name: string, existing: readonly string[]): NameProblem | null {
  if (name === '') return 'required';
  if (!TEXT_NAME_PATTERN.test(name)) return 'format';
  return existing.includes(name) ? 'duplicate' : null;
}

export function valueProblem(value: string): ValueProblem | null {
  if ([...value].length > MAX_TEXT_LENGTH) return 'long';
  return CONTROL.test(value) ? 'control' : null;
}

/** A name from a few words: `Opening hours` -> `opening_hours` (a letter first, at most 40 characters). */
export function textNameFrom(label: string): string {
  const folded = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const named = /^[a-z]/.test(folded) ? folded : folded === '' ? '' : `t_${folded}`;
  return named.slice(0, MAX_TEXT_NAME).replace(/_+$/, '');
}

/** The field types a site text can fill (`string`, `text`, `markdown`). */
export const BINDABLE_TYPES: readonly string[] = ['string', 'text', 'markdown'];
export const isBindable = (field: { type: string }) => BINDABLE_TYPES.includes(field.type);

/** The name a value binds to (`{ bind: { text } }`), or null. */
export function boundText(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== 'bind') return null;
  const bind = (value as { bind: unknown }).bind;
  if (typeof bind !== 'object' || bind === null) return null;
  const text = (bind as { text?: unknown }).text;
  return Object.keys(bind).length === 1 && typeof text === 'string' && TEXT_NAME_PATTERN.test(text) ? text : null;
}
