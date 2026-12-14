import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useKitText } from '../i18n/text';
import type { FormState } from './useForm';
import { PRIMARY_BUTTON_CLASS } from './styles';

/**
 * The fields that stop a save, as "Fill in: Title, Address" (blank required fields) and "Fix: Slug" (the others),
 * named by `labels` (the field name when missing). Empty when the form is valid.
 */
export function useInvalidReason<F extends Record<string, unknown>>(form: FormState<F>, labels: Partial<Record<keyof F, string>> = {}): string {
  const { t } = useKitText();
  const fill: string[] = [];
  const fix: string[] = [];
  for (const name of form.invalidFields) {
    const problem = form.errors[name];
    const label = labels[name] ?? String(name);
    if (typeof problem === 'object' && problem.key === 'formRequired') fill.push(label);
    else fix.push(label);
  }
  return [fill.length ? t('formFillIn', { fields: fill.join(', ') }) : '', fix.length ? t('formFixFields', { fields: fix.join(', ') }) : ''].filter(Boolean).join(' · ');
}

/**
 * The save button of a `useForm` form: disabled while the form is invalid or a save runs (and, with `requireDirty`,
 * while nothing changed, or with `disabled` for other conditions). While it is disabled for an invalid form it says
 * why ("Fill in: Title"): as its tooltip and for screen readers (`aria-describedby`).
 */
export function SubmitButton<F extends Record<string, unknown>>({ form, labels, requireDirty = false, disabled = false, savingLabel, className = PRIMARY_BUTTON_CLASS, children, ...rest }: {
  form: FormState<F>;
  /** Visible names of the fields, for the reason a save is disabled. */
  labels?: Partial<Record<keyof F, string>>;
  requireDirty?: boolean;
  disabled?: boolean;
  savingLabel?: string;
  children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'disabled' | 'children' | 'form'>) {
  const { t } = useKitText();
  const reasonId = useId();
  const reason = useInvalidReason(form, labels);
  const invalid = !form.valid;
  const off = invalid || form.saving || disabled || (requireDirty && !form.dirty);
  return (
    <>
      <button type="submit" form={form.formId} {...rest} disabled={off} className={className} title={invalid ? reason : rest.title} aria-describedby={invalid ? reasonId : rest['aria-describedby']}>
        {form.saving ? (savingLabel ?? t('formSaving')) : children}
      </button>
      {invalid && <span id={reasonId} className="sr-only" data-testid="submit-reason">{reason}</span>}
    </>
  );
}
