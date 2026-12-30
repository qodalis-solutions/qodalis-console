import { useState } from 'react';
import { FormDialog, FormField, useApi, useConsole, useForm } from '@qodalis/console-kit';
import { deleteSite, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import type { TabProps } from './SitePanel';
import { BUTTON, INPUT } from './ui';

/** Settings → Danger zone: deleting the site (the person types its name). */
export default function DangerZone({ site }: TabProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t('site.settings.danger')} className="border border-error/40 rounded-xl p-4 space-y-2 max-w-3xl">
      <h2 className="text-sm font-medium text-error">{t('site.settings.danger')}</h2>
      <p className="text-xs text-muted">{t('site.settings.dangerHint')}</p>
      <button type="button" className={`${BUTTON} text-error`} onClick={() => setOpen(true)}>{t('site.settings.deleteButton')}</button>
      {open && <DeleteDialog site={site} onClose={() => setOpen(false)} />}
    </section>
  );
}

export function DeleteDialog({ site, onClose, onDeleted }: { site: Pick<Site, 'id' | 'name'>; onClose: () => void; onDeleted?: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify, navigate } = useConsole();
  const form = useForm({
    initial: { confirm: '' },
    validate: v => ({ confirm: v.confirm === site.name ? null : t('site.settings.deleteMismatch', { name: site.name }) }),
  });
  const remove = async () => {
    try {
      await deleteSite(api, site.id);
    } catch (err) {
      notify(errorText(err), 'error');
      throw err;
    }
    notify(t('site.settings.deleted', { name: site.name }), 'success');
    onClose();
    if (onDeleted) onDeleted();
    else navigate('/');
  };
  return (
    <FormDialog onClose={onClose} title={t('site.settings.deleteTitle', { name: site.name })} form={form} onSubmit={remove} labels={{ confirm: t('site.settings.deleteConfirmLabel') }} submitLabel={t('site.settings.deleteSubmit')} cancelLabel={t('site.settings.deleteCancel')}>
      <p className="text-sm text-muted">{t('site.settings.deleteMessage')}</p>
      <FormField form={form} name="confirm" label={t('site.settings.deleteConfirmLabel')}>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" spellCheck={false} />}
      </FormField>
    </FormDialog>
  );
}
