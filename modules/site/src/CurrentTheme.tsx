import { useEffect, useState } from 'react';
import { Badge, useApi, useAsync, useConfirm } from '@qodalis/console-kit';
import type { Site } from './api';
import ChangeThemeDialog from './ChangeThemeDialog';
import ExportThemeDialog from './ExportThemeDialog';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { ThemeImage } from './themeImage';
import ThemeNotices from './ThemeNotices';
import ThemeScriptNote from './ThemeScriptNote';
import PackWarnings from './PackWarnings';
import { applyTheme, getTheme, type ThemeApplied } from './themesApi';
import { BUTTON, CARD } from './ui';

/**
 * The site's theme (Theme tab): its cover, name and version, **Change theme** (a preview of the site with the candidate, then apply), **Reset to the theme** (the theme's colours and fonts again);
 * after a change a note says it is not published yet, lists what the server warns about and offers **Undo**.
 */
export default function CurrentTheme({ site, canDesign, canExport = false, reloadSite, preselect = null, onPreselected }: { site: Site; canDesign: boolean; /** `site:design` and `site:themes`. */ canExport?: boolean; reloadSite: () => void; /** A theme to open Change theme with (from the theme's details: "Use on this site"); `onPreselected` drops it from the address. */ preselect?: string | null; onPreselected?: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const { confirm, dialog } = useConfirm();
  const id = site.themeId ?? 'base';
  const theme = useAsync(() => (id === 'base' ? Promise.resolve(null) : getTheme(api, id)), [api, id, site.themeVersion]);
  const [changing, setChanging] = useState(preselect !== null);
  const [initial] = useState(preselect);
  useEffect(() => {
    if (preselect) onPreselected?.();
    // once, when the page opens with the theme named in its address
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [exporting, setExporting] = useState(false);
  const [done, setDone] = useState<{ name: string; result: ThemeApplied; undone?: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  const missing = id !== 'base' && !theme.loading && !theme.data;
  const name = id === 'base' ? t('site.themes.change.base') : (theme.data?.name ?? id);

  const undo = async () => {
    if (!done) return;
    setProblem('');
    try {
      await applyTheme(api, site.id, { restore: done.result.undo, revision: Math.max(site.revision, done.result.site.revision) });
      setDone({ ...done, undone: true });
      reloadSite();
    } catch (err) {
      setProblem(errorText(err));
    }
  };

  const reset = async () => {
    await confirm({
      title: t('site.themes.reset.title', { name }),
      message: t('site.themes.reset.message'),
      confirmLabel: t('site.themes.reset.confirm'),
      onConfirm: async () => {
        const result = await applyTheme(api, site.id, { themeId: id, scheme: site.themeScheme ?? undefined, tokens: 'theme', chrome: 'keep', revision: site.revision });
        setDone({ name, result });
        reloadSite();
      },
    });
  };

  return (
    <section aria-label={t('site.themes.current')} className={`${CARD} space-y-3 p-4`}>
      <div className="flex flex-wrap items-center gap-4">
        {id === 'base' ? (
          <span className="flex h-20 w-32 shrink-0 items-center justify-center rounded-lg bg-control text-subtle"><Icon name="theme" className="h-7 w-7" /></span>
        ) : (
          <ThemeImage address={theme.data?.cover ?? null} className="h-20 w-32 shrink-0 rounded-lg" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs text-muted">{t('site.themes.current')}</p>
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-heading">
            {name}
            {id !== 'base' && site.themeVersion && <span className="text-xs font-normal text-muted">{t('site.themes.version', { version: site.themeVersion })}</span>}
            {site.themeScheme && <Badge variant="neutral">{site.themeScheme}</Badge>}
          </h3>
          <p className="text-xs text-muted">{missing ? t('site.themes.current.missing') : id === 'base' ? t('site.themes.current.baseNote') : (theme.data?.description ?? '')}</p>
        </div>
        {(canDesign || canExport) && (
          <div className="flex flex-wrap gap-2">
            {canExport && <button type="button" className={BUTTON} onClick={() => setExporting(true)}>{t('site.themes.export.button')}</button>}
            {canDesign && id !== 'base' && !missing && <button type="button" className={BUTTON} onClick={() => void reset()}>{t('site.themes.reset.button')}</button>}
            {canDesign && <button type="button" className={BUTTON} onClick={() => setChanging(true)}>{t('site.themes.change.button')}</button>}
          </div>
        )}
      </div>
      {done && (
        <div role="status" data-testid="theme-changed" className="space-y-2 rounded-lg border border-border bg-control p-3 text-sm">
          <p className="text-text">{done.undone ? t('site.themes.change.undone') : t('site.themes.change.done', { name: done.name })}</p>
          {!done.undone && <p className="text-xs text-muted">{t('site.themes.change.notPublished')}</p>}
          {!done.undone && <ThemeNotices notices={done.result.warnings} label={t('site.themes.change.notices')} />}
          {!done.undone && <button type="button" className={BUTTON} onClick={() => void undo()}>{t('site.themes.change.undo')}</button>}
        </div>
      )}
      <ThemeScriptNote site={site} />
      <PackWarnings site={site} />
      {problem && <p role="alert" className="text-sm text-error">{problem}</p>}
      {changing && (
        <ChangeThemeDialog
          site={site}
          initialTheme={initial}
          onClose={() => setChanging(false)}
          onApplied={(result, applied) => {
            setChanging(false);
            setDone({ name: applied, result });
            reloadSite();
          }}
        />
      )}
      {exporting && <ExportThemeDialog site={site} onClose={() => setExporting(false)} />}
      {dialog}
    </section>
  );
}
