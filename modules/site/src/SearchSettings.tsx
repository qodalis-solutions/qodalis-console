import { useEffect, useState } from 'react';
import { Switch, useApi, useConsole } from '@qodalis/console-kit';
import { updateSite, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { publicBase } from './addressView';
import type { TabProps } from './SitePanel';
import { CARD, LINK } from './ui';

/** Settings → Search engines: whether the site may be indexed, and where the sitemap and robots file are. */
export default function SearchSettings({ site, can, reloadSite }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const { notify } = useConsole();
  const [saved, setSaved] = useState<Site>(site);
  useEffect(() => setSaved(site), [site]);
  const [busy, setBusy] = useState(false);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const base = publicBase(saved, origin);
  const live = saved.activeVersionId !== null;
  const change = async (indexable: boolean) => {
    setBusy(true);
    try {
      const updated = await updateSite(api, saved.id, { indexable });
      setSaved(updated);
      notify(t('site.settings.saved'), 'success');
      reloadSite();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={t('site.nav.search')} className={`${CARD} p-4 space-y-3 max-w-3xl`}>
      <header>
        <h2 className="text-sm font-medium text-heading">{t('site.nav.search')}</h2>
        <p className="text-xs text-muted">{t('site.search.hint')}</p>
      </header>
      {!can.admin && <p role="note" className="text-xs text-muted">{t('site.settings.addressReadOnly')}</p>}
      <Switch label={t('site.settings.indexable')} checked={saved.indexable} onChange={on => void change(on)} disabled={!can.admin || busy} />
      <p className="text-xs text-muted">{saved.indexable ? t('site.search.on') : t('site.search.off')}</p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        {[['sitemap', `${base}/sitemap.xml`], ['robots', `${base}/robots.txt`]].map(([key, url]) => (
          <div key={key} className="contents">
            <dt className="text-xs text-muted">{key === 'sitemap' ? t('site.search.sitemap') : t('site.search.robots')}</dt>
            <dd className="font-mono break-all">{live ? <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>{url}</a> : url}</dd>
          </div>
        ))}
      </dl>
      {!live && <p className="text-xs text-muted">{t('site.search.afterPublish')}</p>}
    </section>
  );
}
