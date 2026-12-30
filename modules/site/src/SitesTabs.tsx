import { useConsole, useQueryParams } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { abilities } from './siteView';
import { Tabs } from './ui';

/** "Sites" and "Themes" above the site list (the second only for people with `site:themes`); the view is `?view=themes` in the address, the list's own keys (page, search) are dropped when it changes. */
export function SitesTabs({ active }: { active: 'sites' | 'themes' }) {
  const { t } = useI18n();
  const { hasPermission } = useConsole();
  const [, setQuery] = useQueryParams();
  if (!abilities(hasPermission).themes) return null;
  const open = (id: string) =>
    setQuery(() => {
      const next = new URLSearchParams();
      if (id === 'themes') next.set('view', 'themes');
      return next;
    });
  return <Tabs label={t('site.sites.tabs')} active={active} onChange={open} tabs={[{ id: 'sites', label: t('site.sites.tab.sites') }, { id: 'themes', label: t('site.sites.tab.themes') }]} />;
}
