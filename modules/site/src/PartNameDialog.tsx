import { FormDialog, FormField, custom, useForm } from '@qodalis/console-kit';
import { isCode } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { nameProblem } from './partsView';
import { INPUT } from './ui';

/** A name field in a dialog (new part, rename, save as reusable block, save as template): required, at most 100 characters, a taken name is shown under the field. */
export default function PartNameDialog({ title, submitLabel, initial, requireDirty, onClose, onSubmit, onConflict }: {
  title: string;
  submitLabel: string;
  initial: string;
  requireDirty?: boolean;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
  /** The part changed since the list was loaded (409 `conflict`). */
  onConflict?: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const form = useForm({
    initial: { name: initial },
    rules: { name: custom<string>(v => { const p = nameProblem(v); return p === 'required' ? t('site.design.nameRequired') : p === 'too_long' ? t('site.design.nameTooLong') : null; }) },
  });
  const submit = async (values: { name: string }) => {
    try {
      await onSubmit(values.name.trim());
    } catch (err) {
      if (isCode(err, 'name_taken', 409)) return void form.setServerError('name', t('site.errors.name_taken'));
      if (isCode(err, 'conflict', 409)) {
        onConflict?.();
        return void form.setSubmitError(errorText(err));
      }
      throw err;
    }
  };
  return (
    <FormDialog title={title} form={form} onClose={onClose} onSubmit={submit} labels={{ name: t('site.design.name') }} submitLabel={submitLabel} requireDirty={requireDirty}>
      <FormField form={form} name="name" label={t('site.design.name')} hint={t('site.design.nameHint')} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" />}
      </FormField>
    </FormDialog>
  );
}
