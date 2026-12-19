import type { KitTextKey, KitTextParams } from '../i18n/text';

/** A validation message: text already in the reader's language, or a built-in message of the kit (translated by the field). */
export type FormError = string | { key: KitTextKey; params?: KitTextParams };

/** Checks one value (and, for cross-field rules, all the values); returns the problem or nothing. */
export type Rule<V = unknown, F = Record<string, unknown>> = (value: V, values: F) => FormError | null | undefined | false | void;

/** A value that counts as not filled in: undefined, null, blank text, an empty list. */
export function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : String(value));

/**
 * The built-in rules. Every rule except `required` and `checked` accepts a blank value, so optional fields stay valid
 * when empty; combine with `required()` for mandatory ones: `rules: { url: [required(), httpUrl()] }`.
 */
export const required = <V = unknown, F = Record<string, unknown>>(): Rule<V, F> => value => (isBlank(value) ? { key: 'formRequired' } : null);

/** A checkbox that must be ticked. */
export const checked = <F = Record<string, unknown>>(): Rule<boolean, F> => value => (value ? null : { key: 'formRequired' });

export const minLength = <F = Record<string, unknown>>(min: number): Rule<string, F> => value =>
  isBlank(value) || text(value).length >= min ? null : { key: 'formTooShort', params: { min } };

export const maxLength = <F = Record<string, unknown>>(max: number): Rule<string, F> => value =>
  isBlank(value) || text(value).length <= max ? null : { key: 'formTooLong', params: { max } };

/** Matches `regex`; `message` replaces the generic "not in the expected format". */
export const pattern = <F = Record<string, unknown>>(regex: RegExp, message?: FormError): Rule<string, F> => value =>
  isBlank(value) || regex.test(text(value)) ? null : (message ?? { key: 'formPattern' });

/** An address starting with http:// or https://. */
export const httpUrl = <F = Record<string, unknown>>(): Rule<string, F> => value => {
  if (isBlank(value)) return null;
  try {
    const url = new URL(text(value));
    return url.protocol === 'http:' || url.protocol === 'https:' ? null : { key: 'formUrl' };
  } catch {
    return { key: 'formUrl' };
  }
};

export const email = <F = Record<string, unknown>>(): Rule<string, F> => pattern<F>(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { key: 'formEmail' });

interface Bounds {
  min?: number;
  max?: number;
}

function inRange(n: number, { min, max }: Bounds): FormError | null {
  if (min !== undefined && n < min) return { key: 'formMin', params: { min } };
  if (max !== undefined && n > max) return { key: 'formMax', params: { max } };
  return null;
}

/** A whole number (typed text or a number) within the bounds. */
export const integer = <F = Record<string, unknown>>(bounds: Bounds = {}): Rule<string | number, F> => value => {
  if (isBlank(value)) return null;
  const s = text(value);
  if (!/^-?\d+$/.test(s)) return { key: 'formInteger' };
  return inRange(Number(s), bounds);
};

/** A number (typed text or a number) within the bounds. */
export const number = <F = Record<string, unknown>>(bounds: Bounds = {}): Rule<string | number, F> => value => {
  if (isBlank(value)) return null;
  const s = text(value);
  if (s === '' || !Number.isFinite(Number(s))) return { key: 'formNumber' };
  return inRange(Number(s), bounds);
};

/** At least `min` items chosen in a list field (a multi-select). A blank list is accepted: combine with `required()`. */
export const minCount = <F = Record<string, unknown>>(min: number): Rule<readonly unknown[], F> => value =>
  isBlank(value) || value.length >= min ? null : { key: 'formMinCount', params: { min } };

/** At most `max` items chosen in a list field. */
export const maxCount = <F = Record<string, unknown>>(max: number): Rule<readonly unknown[], F> => value =>
  isBlank(value) || value.length <= max ? null : { key: 'formMaxCount', params: { max } };

/** Text that parses as JSON. */
export const json = <F = Record<string, unknown>>(): Rule<string, F> => value => {
  if (isBlank(value)) return null;
  try {
    JSON.parse(text(value));
    return null;
  } catch {
    return { key: 'formJson' };
  }
};

/** A rule of your own (also for cross-field checks: the second argument has every value). */
export const custom = <V, F = Record<string, unknown>>(check: (value: V, values: F) => FormError | null | undefined | false | void): Rule<V, F> => check;
