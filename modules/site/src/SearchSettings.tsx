import { useEffect, useState } from 'react';
import { Switch, useApi, useConsole, useForm, useUnsavedChanges } from '@qodalis/console-kit';
import { updateSite, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { publicBase } from './addressView';
import type { TabProps } from './SitePanel';
import { CARD, LINK } from './ui';
import { Icon } from './icons';
import { CopyButton, SaveBar } from './uiParts';

/** Settings → Search engines: whether the site may be indexed, and where the sitemap and robots file are. */
export default function SearchSettings({ site, can, reloadSite }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const { notify } = useConsole();
  const [saved, setSaved] = useState<Site>(site);
  useEffect(() => setSaved(site), [site]);
  const form = useForm<{ indexable: boolean }>({ initial: { indexable: saved.indexable } });
  useUnsavedChanges(can.admin && form.dirty);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const base = publicBase(saved, origin);
  const live = saved.activeVersionId !== null;
  const save = async (values: { indexable: boolean }) => {
    try {
      const updated = await updateSite(api, saved.id, { indexable: values.indexable });
      setSaved(updated);
      form.reset({ indexable: updated.indexable });
      notify(t('site.settings.saved'), 'success');
      reloadSite();
    } catch (err) {
      form.setSubmitError(errorText(err));
    }
  };
  return (
    <section aria-label={t('site.nav.search')} className={`${CARD} space-y-4 p-5 max-w-[720px]`}>
      <header>
        <h2 className="text-sm font-medium text-heading">{t('site.nav.search')}</h2>
        <p className="text-xs text-muted">{t('site.search.hint')}</p>
      </header>
      {!can.admin && <p role="note" className="text-xs text-muted">{t('site.settings.addressReadOnly')}</p>}
      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-4">
        <Switch label={t('site.settings.indexable')} checked={form.values.indexable} onChange={on => form.setValue('indexable', on)} disabled={!can.admin || form.saving} />
        <p className="text-xs text-muted">{form.values.indexable ? t('site.search.on') : t('site.search.off')}</p>
        {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
        {can.admin && <SaveBar form={form} saveLabel={t('site.settings.save')} savingLabel={t('site.settings.saving')} />}
      </form>
      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        {[['sitemap', `${base}/sitemap.xml`], ['robots', `${base}/robots.txt`]].map(([key, url]) => (
          <li key={key} className="flex items-center gap-3 px-3 py-2">
            <span className="w-24 shrink-0 text-xs text-muted">{key === 'sitemap' ? t('site.search.sitemap') : t('site.search.robots')}</span>
            {live ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className={`${LINK} inline-flex min-w-0 items-center gap-1.5 font-mono`}><span className="truncate">{url}</span><Icon name="external" className="h-3.5 w-3.5" /></a>
            ) : (
              <span className="min-w-0 truncate font-mono text-muted">{url}</span>
            )}
            <span className="ml-auto"><CopyButton text={url} label={t('site.header.copy')} done={t('site.header.copied')} failed={t('site.header.copyFailed')} /></span>
          </li>
        ))}
      </ul>
      {!live && <p className="text-xs text-muted">{t('site.search.afterPublish')}</p>}
    </section>
  );
}
