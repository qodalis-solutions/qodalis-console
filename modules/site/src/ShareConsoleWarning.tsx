import type { ReactNode } from 'react';
import type { Site } from './api';
import { useI18n } from './i18n';
import { LINK } from './ui';

/**
 * Scripts that run on the same address as the Console can act as an administrator who visits the site signed in: said in one sentence
 * wherever that is decided (the server's `scriptsShareConsole`; nothing when it is false or absent), with a link to the Address screen.
 * `short` is the one line of the Overview.
 */
export default function ShareConsoleWarning({ site, onOpen, short = false, children, className = '' }: { site: Pick<Site, 'scriptsShareConsole'>; onOpen?: () => void; short?: boolean; /** Replaces the link (a place with no site to open). */ children?: ReactNode; className?: string }) {
  const { t } = useI18n();
  if (site.scriptsShareConsole !== true) return null;
  return (
    <p role="note" data-testid="share-console-warning" className={`rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ${className}`}>
      {t(short ? 'site.share.short' : 'site.share.warning')}
      {children ?? (onOpen && <> <button type="button" className={`${LINK} font-medium`} onClick={onOpen}>{t('site.share.link')}</button></>)}
    </p>
  );
}
