import { useEffect, useState, type ReactNode } from 'react';
import { ScaledPreview, useApi } from '@qodalis/console-kit';
import { getSite } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { previewSite, previewTheme, type PreviewMode, type ThemePreview } from './themesApi';
import { themePreviewDocument, themeSandbox } from './themePreviewDoc';
import { BUTTON } from './ui';

/** What the preview shows: a page of a site with a theme (its own content in the theme's look), or a ready page of the theme itself (its demo content, no site). */
export type PreviewSource =
  | { kind: 'site'; siteId: string; siteName: string; themeId?: string; themeName: string; pageId?: string }
  | { kind: 'theme'; themeId: string; themeName: string; page: string };

/**
 * A page as the server renders it, in a `srcdoc` frame whose `sandbox` is the server's value (never with `allow-same-origin`) and whose policy is the server's `csp`. Desktop, Tablet and Phone
 * through the kit's `ScaledPreview`, and a Light / Dark toggle that forces the mode it names (sent to the server as `mode`).
 */
export default function ThemePreviewPane({ source, scheme, height = 560, toolbar, onLoaded }: { source: PreviewSource; scheme?: string; height?: number | 'fill'; /** The caller's controls (page, colour scheme) for the one toolbar row, before the colour mode and the devices. */ toolbar?: ReactNode; onLoaded?: (preview: ThemePreview) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const [mode, setMode] = useState<PreviewMode>('light');
  const [result, setResult] = useState<{ run: string; outcome: { preview: ThemePreview } | { error: string } } | null>(null);
  const [again, setAgain] = useState(0);
  const key = source.kind === 'site' ? `s:${source.siteId}:${source.themeId ?? ''}:${source.pageId ?? ''}` : `t:${source.themeId}:${source.page}`;

  // The result belongs to the run (source, scheme, mode, retry) that made it: any other run shows the loading state until its own result arrives
  const run = `${key}|${scheme ?? ''}|${mode}|${again}`;
  const state = result && result.run === run ? result.outcome : null;

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const preview = source.kind === 'theme'
          ? await previewTheme(api, source.themeId, { page: source.page, scheme, mode })
          : await previewSite(api, source.siteId, { pageId: source.pageId ?? (await getSite(api, source.siteId)).homePageId, themeId: source.themeId, scheme, mode });
        if (!live) return;
        setResult({ run, outcome: { preview } });
        onLoaded?.(preview);
      } catch (err) {
        if (live) setResult({ run, outcome: { error: errorText(err) } });
      }
    })();
    return () => {
      live = false;
    };
    // errorText and onLoaded only change with the language and the parent's render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, scheme, mode, again]);

  const fill = height === 'fill';
  const toggle = (
    <div role="group" aria-label={t('site.themes.preview.mode')} className="inline-flex overflow-hidden rounded-lg border border-border text-xs">
      {(['light', 'dark'] as const).map(m => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`px-2.5 py-1 ${mode === m ? 'bg-primary/15 text-heading' : 'text-muted hover:bg-control-hover'}`}>{t(m === 'light' ? 'site.theme.previewLight' : 'site.theme.previewDark')}</button>
      ))}
    </div>
  );
  const bar = <>{toolbar}{toggle}</>;
  const barRow = <div className="flex flex-wrap items-center gap-2">{bar}</div>;
  const root = fill ? 'flex h-full min-h-0 flex-col gap-2' : 'space-y-2';

  if (!state) {
    return (
      <div className={root}>
        {barRow}
        <div role="status" aria-label={t('site.themes.preview.loading')} data-testid="theme-preview-loading" className={`w-full animate-pulse rounded-lg border border-border bg-control ${fill ? 'min-h-0 flex-1' : ''}`} style={fill ? undefined : { height: (height as number) * 0.6 }} />
      </div>
    );
  }
  if ('error' in state) {
    return (
      <div className={root}>
        {barRow}
        <div role="alert" className="space-y-2 rounded-lg border border-error/40 p-4 text-sm">
          <p className="font-medium text-heading">{t('site.themes.preview.failed')}</p>
          <p className="text-xs text-muted">{state.error}</p>
          <button type="button" className={BUTTON} onClick={() => setAgain(n => n + 1)}>{t('site.themes.preview.retry')}</button>
        </div>
      </div>
    );
  }
  const { preview } = state;
  const title = source.kind === 'site' ? t('site.themes.preview.frame', { site: source.siteName, theme: source.themeName }) : t('site.themes.preview.frameTheme', { theme: source.themeName });
  return (
    <div className={root}>
      {preview.scripts === 'off' && <p role="note" data-testid="scripts-off-note" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.themes.preview.scriptsOff')}</p>}
      <div className={fill ? 'min-h-0 flex-1' : ''}>
        <ScaledPreview html={themePreviewDocument(preview.html, preview.csp)} sandbox={themeSandbox(preview.sandbox)} devices={['desktop', 'tablet', 'phone']} height={height} title={title} toolbar={bar} />
      </div>
      {preview.scripts === 'run' && <p className="text-xs text-subtle">{t('site.themes.preview.scriptsRun')}</p>}
    </div>
  );
}
