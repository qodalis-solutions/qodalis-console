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
    validate: v => ({ confirm: v.confirm === site.name ? null : t('site.sites.delete.mismatch', { name: site.name }) }),
  });
  const remove = async () => {
    try {
      await deleteSite(api, site.id);
    } catch (err) {
      form.setSubmitError(`${t('site.sites.delete.failed')}: ${errorText(err)}`);
      return;
    }
    notify(t('site.sites.delete.done', { name: site.name }), 'success');
    onClose();
    if (onDeleted) onDeleted();
    else navigate('/');
  };
  return (
    <FormDialog onClose={onClose} title={t('site.sites.delete.title', { name: site.name })} form={form} onSubmit={remove} labels={{ confirm: t('site.sites.delete.confirmLabel') }} submitLabel={t('site.sites.delete.submit')} cancelLabel={t('site.settings.deleteCancel')}>
      <p className="text-sm text-muted">{t('site.sites.delete.message')}</p>
      <FormField form={form} name="confirm" label={t('site.sites.delete.confirmLabel')}>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" spellCheck={false} />}
      </FormField>
    </FormDialog>
  );
}
