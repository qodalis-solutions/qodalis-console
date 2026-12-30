import type { Site } from './api';
import { useI18n } from './i18n';

/** A plain line when the theme's script is off on this site and why (the server's `themeScripts.reason`); nothing when it runs, or the theme has none. */
export default function ThemeScriptNote({ site, className = '' }: { site: Pick<Site, 'themeScripts'>; className?: string }) {
  const { t } = useI18n();
  const scripts = site.themeScripts;
  if (!scripts || scripts.runs || (scripts.reason !== 'policy' && scripts.reason !== 'site_scripts')) return null;
  return (
    <p role="note" data-testid="theme-script-note" className={`rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ${className}`}>
      {scripts.reason === 'policy' ? t('site.themeScript.policy') : t('site.themeScript.siteScripts')}
    </p>
  );
}
