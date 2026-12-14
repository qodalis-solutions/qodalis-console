import type { ReactNode } from 'react';
import { useKitText } from '../i18n/text';
import type { FormError } from './rules';
import type { FieldProps, FormState } from './useForm';

/** Translates a validation message: built-in keys through the kit's language, text as it is. */
export function useFormErrorText(): (error: FormError) => string {
  const { t } = useKitText();
  return error => (typeof error === 'string' ? error : t(error.key, error.params));
}

/**
 * A labelled field of a `useForm` form. `children` receives the input props (id, value, onChange, onBlur,
 * `aria-invalid`, `aria-describedby`): `{props => <input {...props} className="..." />}`. The label is tied to the input
 * with `htmlFor`; the error (or the hint) sits under it, announced to screen readers, once the field is touched, after a
 * save attempt, or when the server refused the field.
 */
export function FormField<F extends Record<string, unknown>, K extends keyof F>({ form, name, label, hint, required, className = '', children }: {
  form: FormState<F>;
  name: K;
  label: ReactNode;
  hint?: ReactNode;
  /** Marks the label with * (the rules decide whether a blank value is refused). */
  required?: boolean;
  className?: string;
  children: (props: FieldProps & { value: F[K] }) => ReactNode;
}) {
  const errorText = useFormErrorText();
  const props = form.field(name);
  const error = form.visibleError(name);
  const errorId = `${form.fieldId(name)}-error`;
  const hintId = `${form.fieldId(name)}-hint`;
  const describedBy = error !== undefined ? errorId : hint ? hintId : undefined;
  return (
    <div className={`text-xs space-y-1 ${className}`}>
      <label htmlFor={props.id} className="block text-muted">
        {label}
        {required ? <span aria-hidden> *</span> : null}
      </label>
      {children({ ...props, 'aria-describedby': describedBy })}
      {error !== undefined ? <p id={errorId} role="alert" className="text-error break-words">{errorText(error)}</p> : hint ? <p id={hintId} className="text-subtle">{hint}</p> : null}
    </div>
  );
}
