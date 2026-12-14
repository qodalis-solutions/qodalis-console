import { useCallback, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { errorText } from '../components/errorText';
import { isBlank, type FormError, type Rule } from './rules';

type Values = Record<string, unknown>;

export type FormRules<F extends Values> = { [K in keyof F]?: Rule<F[K], F> | Rule<F[K], F>[] };

export interface FormConfig<F extends Values> {
  initial: F;
  /** Rules per field, run in order; the first problem of a field is its error. */
  rules?: FormRules<F>;
  /** Cross-field checks: the problems by field name (a field's own rules win). */
  validate?: (values: F) => Partial<Record<keyof F, FormError | null | undefined | false>>;
}

export interface FieldProps {
  id: string;
  name: string;
  value: never;
  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> | unknown) => void;
  onBlur: () => void;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}

/** What `useForm` returns. */
export interface FormState<F extends Values> {
  values: F;
  setValue: <K extends keyof F>(name: K, value: F[K]) => void;
  setValues: (patch: Partial<F>) => void;
  /** Starts again from `next` (default: the initial values): nothing touched, no server errors, not dirty. */
  reset: (next?: F) => void;
  /** Every current problem, whether or not it is shown yet. */
  errors: Partial<Record<keyof F, FormError>>;
  /** No field has a problem (client side). Server errors do not make a form invalid: they clear when the field changes. */
  valid: boolean;
  /** Fields with a problem, in the order of `initial`. */
  invalidFields: (keyof F)[];
  dirty: boolean;
  touched: ReadonlySet<keyof F>;
  touch: (name: keyof F) => void;
  /** A save was attempted (or `showAll` called): every error is shown. */
  submitted: boolean;
  showAll: () => void;
  /** The problem to show under a field: its error once touched or after a save attempt, else a server error. */
  visibleError: (name: keyof F) => FormError | undefined;
  /** A server's refusal of one field (400 `{ error, field }`), shown under it until the field changes. */
  setServerError: (name: keyof F, message: string) => void;
  /**
   * Maps a 400/409 with `field` (`terms.countries` and `categories[0]` belong to `terms` and `categories`) to a field
   * of this form; false when the error names none of them (show it in a banner).
   */
  applyServerError: (error: unknown) => boolean;
  clearServerErrors: () => void;
  /** Props for an input: `<input {...form.field('title')} />`; onChange takes an event or a value. */
  field: <K extends keyof F>(name: K) => FieldProps & { value: F[K] };
  /** The DOM id of a field (label `htmlFor`, error text `${id}-error`). */
  fieldId: (name: keyof F) => string;
  saving: boolean;
  /** The message of the last save that failed on something other than a field. */
  submitError: string | null;
  setSubmitError: (message: string | null) => void;
  /**
   * The `onSubmit` of the `<form>`: stops the browser submit, shows every error, and, when valid, runs `save` with the
   * values while `saving` is true. A server error naming a field is shown under it; another failure is `submitError`.
   * Does nothing while a save runs.
   */
  handleSubmit: (save: (values: F) => Promise<unknown> | unknown) => (event?: FormEvent) => Promise<void>;
  /** The DOM id of the `<form>`, for a submit button outside it (`<button form={form.formId}>`). */
  formId: string;
}

function toList<F extends Values, K extends keyof F>(rule: FormRules<F>[K]): Rule<F[K], F>[] {
  return rule === undefined ? [] : Array.isArray(rule) ? rule : [rule];
}

/**
 * The state of a form: values, errors from rules, touched and dirty tracking, server errors and a save that is
 * disabled while the form is invalid (see `SubmitButton`). Fields show their error once touched or after a save
 * attempt; `valid` and `invalidFields` are always current, so a save button can be disabled from the start.
 */
export function useForm<F extends Values>(config: FormConfig<F>): FormState<F> {
  const [values, setAll] = useState<F>(config.initial);
  const initialRef = useRef<F>(config.initial);
  const [touched, setTouched] = useState<ReadonlySet<keyof F>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<keyof F, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const baseId = useId();
  const names = useMemo(() => Object.keys(config.initial) as (keyof F)[], [config.initial]);

  const errors = useMemo(() => {
    const out: Partial<Record<keyof F, FormError>> = {};
    for (const name of names) {
      for (const rule of toList<F, keyof F>(config.rules?.[name])) {
        const problem = rule(values[name], values);
        if (problem) {
          out[name] = problem;
          break;
        }
      }
    }
    if (config.validate) {
      for (const [name, problem] of Object.entries(config.validate(values)) as [keyof F, FormError | null | undefined | false][]) {
        if (problem && !out[name]) out[name] = problem;
      }
    }
    return out;
    // The rules are rebuilt on every render; the values decide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, names, config.rules, config.validate]);

  const invalidFields = names.filter(name => errors[name] !== undefined);
  const dirty = useMemo(() => names.some(name => !sameValue(values[name], initialRef.current[name])), [values, names]);

  const clearServerError = useCallback((name: keyof F) => {
    setServerErrors(prev => {
      if (!(name in prev)) return prev;
      const { [name]: _removed, ...rest } = prev;
      void _removed;
      return rest as Partial<Record<keyof F, string>>;
    });
  }, []);

  const setValue = useCallback(<K extends keyof F>(name: K, value: F[K]) => {
    setAll(prev => ({ ...prev, [name]: value }));
    clearServerError(name);
    setSubmitError(null);
  }, [clearServerError]);

  const setValues = useCallback((patch: Partial<F>) => {
    setAll(prev => ({ ...prev, ...patch }));
    for (const name of Object.keys(patch)) clearServerError(name as keyof F);
  }, [clearServerError]);

  const reset = useCallback((next?: F) => {
    const start = next ?? initialRef.current;
    initialRef.current = start;
    setAll(start);
    setTouched(new Set());
    setSubmitted(false);
    setServerErrors({});
    setSubmitError(null);
  }, []);

  const touch = useCallback((name: keyof F) => setTouched(prev => (prev.has(name) ? prev : new Set(prev).add(name))), []);
  const showAll = useCallback(() => setSubmitted(true), []);

  const visibleError = (name: keyof F): FormError | undefined => {
    const own = errors[name];
    if (own !== undefined && (submitted || touched.has(name))) return own;
    return serverErrors[name];
  };

  const setServerError = useCallback((name: keyof F, message: string) => setServerErrors(prev => ({ ...prev, [name]: message })), []);

  const applyServerError = (error: unknown): boolean => {
    const e = error as { status?: number; body?: { field?: unknown; error?: unknown }; error?: string; message?: string } | null;
    const raw = e && (e.status === 400 || e.status === 409 || e.status === 422) && typeof e.body?.field === 'string' ? e.body.field : null;
    if (!raw) return false;
    const name = raw.split(/[.[]/)[0];
    if (!names.includes(name as keyof F)) return false;
    const message = typeof e?.body?.error === 'string' ? e.body.error : e?.error ?? e?.message ?? '';
    setServerError(name as keyof F, message);
    return true;
  };

  const fieldId = (name: keyof F) => `${baseId}-${String(name)}`;

  const field = <K extends keyof F>(name: K): FieldProps & { value: F[K] } => {
    const shown = visibleError(name) !== undefined;
    return {
      id: fieldId(name),
      name: String(name),
      value: values[name] as never,
      onChange: eventOrValue => {
        const target = (eventOrValue as ChangeEvent<HTMLInputElement>)?.target;
        const value = target && typeof target === 'object' && 'value' in target
          ? (target.type === 'checkbox' ? target.checked : target.value)
          : eventOrValue;
        setValue(name, value as F[K]);
      },
      onBlur: () => touch(name),
      'aria-invalid': shown,
      'aria-describedby': shown ? `${fieldId(name)}-error` : undefined,
    } as FieldProps & { value: F[K] };
  };

  const handleSubmit = (save: (values: F) => Promise<unknown> | unknown) => async (event?: FormEvent) => {
    event?.preventDefault();
    if (savingRef.current) return;
    setSubmitted(true);
    if (invalidFields.length > 0) return;
    savingRef.current = true;
    setSaving(true);
    setSubmitError(null);
    try {
      await save(values);
    } catch (error) {
      if (!applyServerError(error)) setSubmitError(errorText(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return {
    values, setValue, setValues, reset, errors, valid: invalidFields.length === 0, invalidFields, dirty, touched, touch, submitted, showAll,
    visibleError, setServerError, applyServerError, clearServerErrors: () => setServerErrors({}), field, fieldId, saving, submitError, setSubmitError,
    handleSubmit, formId: `${baseId}-form`,
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return isBlank(a) && isBlank(b) && typeof a === typeof b;
}
