import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useExtensions } from '../context/ExtensionsContext';
import { ERROR_PAGES_CHANGED, getErrorPageSettings } from '../api/errorPages';
import { useI18n } from '../i18n';

/**
 * "Maintenance mode is on" at the top of the layout while the server answers visitors with its 503 page, with a link to
 * System → Error pages where it is turned off. Only shown to users who may read the settings; follows the switch at once
 * (the Error pages screen tells it) and re-reads when the window gets the focus back.
 */
export default function MaintenanceBanner() {
  const { t } = useI18n();
  const { hasPermission, loading } = useExtensions();
  const allowed = !loading && hasPermission('config:read');
  const [on, setOn] = useState(false);
  const read = useCallback(() => {
    getErrorPageSettings().then(s => setOn(s.maintenance), () => {});
  }, []);
  useEffect(() => {
    if (!allowed) return;
    read();
    window.addEventListener(ERROR_PAGES_CHANGED, read);
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener(ERROR_PAGES_CHANGED, read);
      window.removeEventListener('focus', read);
    };
  }, [allowed, read]);
  if (!allowed || !on) return null;
  return (
    <div role="status" aria-label={t('errorPages.bannerText')} className="border-b border-warning/30 bg-warning/10 text-sm">
      <div className="px-4 sm:px-6 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span aria-hidden className="text-warning">⚠</span>
        <span className="font-medium text-warning">{t('errorPages.bannerText')}</span>
        <Link to="/system/error-pages" className="ml-auto text-xs underline text-text hover:text-heading">{t('errorPages.bannerLink')}</Link>
      </div>
    </div>
  );
}
