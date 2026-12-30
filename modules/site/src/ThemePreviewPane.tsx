import { useEffect, useState } from 'react';
import { ScaledPreview, useApi } from '@qodalis/console-kit';
import { getSite } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { previewSite, type ThemePreview } from './themesApi';
import { themePreviewDocument, themeSandbox } from './themePreviewDoc';
import { BUTTON } from './ui';

/**
 * A site's page (its home page unless `pageId` is given) with a theme, as the server renders it: the answer's page goes in a `srcdoc` frame whose `sandbox` is the server's value
 * (never with `allow-same-origin`) and whose policy is the server's `csp`. Desktop, Tablet and Phone through the kit's `ScaledPreview`. Without a `themeId` it shows the site's own look.
 */
export default function ThemePreviewPane({ siteId, siteName, pageId, themeId, themeName, scheme, height = 560 }: { siteId: string; siteName: string; pageId?: string; themeId?: string; themeName: string; scheme?: string; height?: number | 'fill' }) {
  const { t } = useI18n();
  const api = useApi();
  const errorText = useErrorText();
  const [state, setState] = useState<{ preview: ThemePreview } | { error: string } | null>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let live = true;
    setState(null);
    void (async () => {
      try {
        const page = pageId ?? (await getSite(api, siteId)).homePageId;
        const preview = await previewSite(api, siteId, { pageId: page, themeId, scheme });
        if (live) setState({ preview });
      } catch (err) {
        if (live) setState({ error: errorText(err) });
      }
    })();
    return () => {
      live = false;
    };
    // errorText only changes with the language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, siteId, pageId, themeId, scheme, again]);

  if (!state) {
    return <div role="status" aria-label={t('site.themes.preview.loading')} data-testid="theme-preview-loading" className="w-full animate-pulse rounded-lg border border-border bg-control/40" style={{ height: height === 'fill' ? '100%' : height * 0.6 }} />;
  }
  if ('error' in state) {
    return (
      <div role="alert" className="space-y-2 rounded-lg border border-error/40 p-4 text-sm">
        <p className="font-medium text-heading">{t('site.themes.preview.failed')}</p>
        <p className="text-xs text-muted">{state.error}</p>
        <button type="button" className={BUTTON} onClick={() => setAgain(n => n + 1)}>{t('site.themes.preview.retry')}</button>
      </div>
    );
  }
  const { preview } = state;
  return (
    <div className="space-y-2">
      {preview.scripts === 'off' && <p role="note" data-testid="scripts-off-note" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.themes.preview.scriptsOff')}</p>}
      <ScaledPreview
        html={themePreviewDocument(preview.html, preview.csp)}
        sandbox={themeSandbox(preview.sandbox)}
        devices={['desktop', 'tablet', 'phone']}
        height={height}
        title={t('site.themes.preview.frame', { site: siteName, theme: themeName })}
      />
      {preview.scripts === 'run' && <p className="text-xs text-subtle">{t('site.themes.preview.scriptsRun')}</p>}
    </div>
  );
}
