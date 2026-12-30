import { useConsole } from '@qodalis/console-kit';
import type { Usage } from './api';
import { useI18n } from './i18n';
import { editorPath } from './siteView';
import { LINK } from './ui';

/** Where something is used (the 409 `in_use` answer, GET /media/{id}/usage): pages with a link into the editor, the site's logo or favicon, menus. */
export default function UsageList({ usage, siteId, onNavigate }: { usage: Usage; siteId: string; onNavigate?: () => void }) {
  const { t } = useI18n();
  const { navigate } = useConsole();
  return (
    <ul className="space-y-1 text-sm" aria-label={t('site.usage.label')}>
      {usage.pages.map(page => (
        <li key={page.id}>
          <button
            type="button"
            className={`${LINK} text-left`}
            onClick={() => {
              onNavigate?.();
              navigate(editorPath(siteId, page.id));
            }}
          >
            {page.title || page.path}
          </button>{' '}
          <span className="text-xs text-muted">{page.path}</span>
        </li>
      ))}
      {usage.site && <li>{t('site.usage.site')}</li>}
      {(usage.menus ?? []).map(menu => <li key={menu.id}>{t('site.usage.menu', { name: menu.name })}</li>)}
    </ul>
  );
}
