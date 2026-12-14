import { FormField, Modal, SubmitButton, custom, required, useApi, useForm } from '@qodalis/console-kit';
import { setPassword, type User } from './api';
import { useI18n } from './i18n';
import { BUTTON, ERROR, INPUT } from './ui';

interface Props {
  /** Whose password (the page mounts the dialog while open, keyed by it). */
  target: User;
  onClose: () => void;
  onSaved: () => void;
}

/** Sets someone's password (`users:update`), temporary by default: they choose their own at the next sign-in. */
export default function PasswordModal({ target, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const api = useApi();
  const form = useForm({
    initial: { password: '', confirm: '', temporary: true },
    rules: {
      password: required(),
      confirm: [required(), custom<string, { password: string }>((value, values) => (value !== values.password ? t('users.passwordsDiffer') : null))],
    },
  });

  async function submit(v: typeof form.values) {
    await setPassword(api, target.id, v.password, v.temporary);
    onSaved();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('users.setPasswordTitle', { name: target.name })}
      description={t('users.setPasswordHint')}
      actions={
        <>
          <button type="button" onClick={onClose} className={BUTTON}>{t('users.cancel')}</button>
          <SubmitButton form={form} labels={{ password: t('users.newPassword'), confirm: t('users.confirmPassword') }} savingLabel={t('users.saving')}>
            {t('users.setPassword')}
          </SubmitButton>
        </>
      }
    >
      <form id={form.formId} onSubmit={form.handleSubmit(submit)} noValidate className="space-y-4">
        {form.submitError && <div role="alert" className={ERROR}>{form.submitError}</div>}
        <FormField form={form} name="password" label={t('users.newPassword')}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} autoFocus />}
        </FormField>
        <FormField form={form} name="confirm" label={t('users.confirmPassword')}>
          {p => <input {...p} type="password" autoComplete="new-password" className={INPUT} />}
        </FormField>
        <label className="inline-flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={form.values.temporary} onChange={e => form.setValue('temporary', e.target.checked)} className="accent-primary" />
          {t('users.temporary')}
        </label>
      </form>
    </Modal>
  );
}
