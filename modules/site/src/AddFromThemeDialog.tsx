import { useState } from 'react';
import { Modal, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import type { Site } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { useNoticeText } from './ThemeNotices';
import { addFromTheme, getAllThemes, getTheme, type ThemeAdded } from './themesApi';
import { humanPageName } from './themesView';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';

/**
 * "From the theme" in Pages: the theme's ready pages (and shared sections) to add to the site, with their demo content. A site on the built-in look picks the theme first; a site on a
 * theme offers that theme's. The pages come in as drafts; the sections as shared blocks of the library.
 */
export default function AddFromThemeDialog({ site, onClose, onAdded }: { site: Site; onClose: () => void; onAdded: (result: ThemeAdded) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const noticeText = useNoticeText();
  const own = site.themeId && site.themeId !== 'base' ? site.themeId : '';
  const themes = useAsync(() => (own ? Promise.resolve([]) : getAllThemes(api)), [api, own]);
  const [picked, setPicked] = useState('');
  const themeId = own || picked || themes.data?.[0]?.id || '';
  const detail = useAsync(() => (themeId ? getTheme(api, themeId) : Promise.resolve(null)), [api, themeId]);
  const pages = detail.data?.manifest.pages ?? [];
  const sections = detail.data?.manifest.sections ?? [];
  const [pagesOff, setPagesOff] = useState<string[]>([]);
  const [sectionsOn, setSectionsOn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const chosenPages = pages.filter(p => !pagesOff.includes(p));
  const nothing = chosenPages.length + sectionsOn.length === 0;

  const add = async () => {
    setBusy(true);
    setProblem('');
    try {
      const result = await addFromTheme(api, site.id, { themeId, pages: chosenPages, sections: sectionsOn });
      notify(t('site.themes.add.done', { pages: result.pages.length, sections: result.parts.length }), 'success');
      if (result.warnings.length > 0) notify(result.warnings.map(noticeText).join(' '), 'info');
      onAdded(result);
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };
  const flip = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

  return (
    <Modal open size="lg" title={t('site.themes.add.title')} onClose={busy ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose} disabled={busy}>{t('site.themes.upload.cancel')}</button>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => void add()} disabled={busy || nothing || !detail.data}>{t('site.themes.add.submit')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{t('site.themes.add.intro')}</p>
        {!own && (
          themes.loading && !themes.data ? <div role="status" aria-label={t('site.themes.loading')} className="h-9 animate-pulse rounded-lg bg-control/40" />
          : (themes.data ?? []).length === 0 ? <p className="text-sm text-muted">{t('site.themes.add.noThemes')}</p>
          : (
            <label className="block text-xs text-muted">
              <span className="mb-1 block">{t('site.themes.add.theme')}</span>
              <select className={INPUT} value={themeId} onChange={e => { setPicked(e.target.value); setPagesOff([]); setSectionsOn([]); }}>
                {(themes.data ?? []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )
        )}
        {detail.loading && !detail.data && themeId && <div role="status" aria-label={t('site.themes.loading')} className="h-24 animate-pulse rounded-lg bg-control/40" />}
        {detail.data && (
          <>
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-medium text-heading">{t('site.themes.add.pages')}</legend>
              {pages.length === 0 ? <p className="text-xs text-muted">{t('site.themes.add.noPages')}</p> : (
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {pages.map(id => (
                    <li key={id}><label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-control-hover"><input type="checkbox" checked={!pagesOff.includes(id)} onChange={() => flip(pagesOff, setPagesOff, id)} />{humanPageName(id)}</label></li>
                  ))}
                </ul>
              )}
            </fieldset>
            {sections.length > 0 && (
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-sm font-medium text-heading">{t('site.themes.add.sections')}</legend>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {sections.map(id => (
                    <li key={id}><label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-control-hover"><input type="checkbox" checked={sectionsOn.includes(id)} onChange={() => flip(sectionsOn, setSectionsOn, id)} />{humanPageName(id)}</label></li>
                  ))}
                </ul>
              </fieldset>
            )}
          </>
        )}
        {problem && <p role="alert" className="rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{problem}</p>}
      </div>
    </Modal>
  );
}
