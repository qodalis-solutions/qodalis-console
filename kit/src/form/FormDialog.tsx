import type { ReactNode } from 'react';
import Modal, { type ModalSize } from '../components/Modal';
import { useKitText } from '../i18n/text';
import { SubmitButton } from './SubmitButton';
import { BUTTON_CLASS } from './styles';
import type { FormState } from './useForm';

/**
 * A dialog with a form: Cancel and a `SubmitButton` that is disabled while the form is invalid or saving, and the
 * message of a save that failed on something other than a field. `onSubmit` runs when the form is valid; the dialog
 * does not close by itself (call `onClose` when the save worked).
 */
export function FormDialog<F extends Record<string, unknown>>({ open = true, onClose, title, size = 'md', form, onSubmit, labels, submitLabel, cancelLabel, requireDirty, submitDisabled, leading, children }: {
  open?: boolean;
  onClose: () => void;
  title: ReactNode;
  size?: ModalSize;
  form: FormState<F>;
  onSubmit: (values: F) => Promise<unknown> | unknown;
  labels?: Partial<Record<keyof F, string>>;
  submitLabel: string;
  cancelLabel?: string;
  requireDirty?: boolean;
  /** Another reason to keep the button disabled. */
  submitDisabled?: boolean;
  /** A button before Cancel (a wizard's Back). */
  leading?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useKitText();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size={size}
      actions={
        <>
          {leading}
          <button type="button" className={BUTTON_CLASS} onClick={onClose}>{cancelLabel ?? t('confirmCancel')}</button>
          <SubmitButton form={form} labels={labels} requireDirty={requireDirty} disabled={submitDisabled}>{submitLabel}</SubmitButton>
        </>
      }
    >
      <form id={form.formId} onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-3">
        {children}
        {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
      </form>
    </Modal>
  );
}
