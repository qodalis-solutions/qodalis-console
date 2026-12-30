import { useMemo } from 'react';
import { ErrorState, PageHeader, SkeletonText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getSite, type Site, type SiteInfo } from './api';
import { useGo, useSiteInfo, type Go } from './hooks';
import { useI18n } from './i18n';
import { abilities, visibleTabs, type Abilities, type TabId } from './siteView';
import { BUTTON, Tabs } from './ui';
import PagesTab from './PagesTab';
import MenusTab from './MenusTab';
import MediaTab from './MediaTab';
import FormsTab from './FormsTab';
import DataTab from './DataTab';
import ThemeTab from './ThemeTab';
import VersionsTab from './VersionsTab';
import RedirectsTab from './RedirectsTab';
import SettingsTab from './SettingsTab';
import DesignTab from './DesignTab';

/** What every tab gets: the loaded site (`reloadSite` after a change that shows in its header, e.g. the active version), the plugin's info, the viewer's abilities and the page's query. */
export interface TabProps {
  site: Site;
  info: SiteInfo;
  can: Abilities;
  params: URLSearchParams;
  go: Go;
  reloadSite: () => void;
}

/** One site (`/<site>?tab=`): its header and the tabs. */
export default function SitePanel({ siteId }: { siteId: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  const can = useMemo(() => abilities(hasPermission), [hasPermission]);
  const [params, go] = useGo();
  const site = useAsync(() => getSite(api, siteId), [api, siteId]);
  const info = useSiteInfo();

  if (site.error) {
    return (
      <>
        <PageHeader title={t('site.title')} />
        <div className="p-4 sm:p-6">
          <ErrorState error={site.error} onRetry={site.refresh} />
          <button type="button" className={`${BUTTON} mt-3`} onClick={() => navigate('/')}>{t('site.back')}</button>
        </div>
      </>
    );
  }
  if (!site.data || !info.data) {
    return (
      <>
        <PageHeader title={t('site.title')} />
        <div className="p-4 sm:p-6">{info.error ? <ErrorState error={info.error} onRetry={info.refresh} /> : <SkeletonText lines={4} label={t('site.loading')} />}</div>
      </>
    );
  }
  const tabs = visibleTabs(can);
  const wanted = params.get('tab');
  const tab: TabId = tabs.find(id => id === wanted) ?? 'pages';
  const props: TabProps = { site: site.data, info: info.data, can, params, go, reloadSite: site.refresh };
  const switchTab = (id: string) => go({ tab: id === 'pages' ? undefined : id, page: undefined, size: undefined, colpage: undefined, colsize: undefined, dspage: undefined, dssize: undefined, q: undefined, view: undefined, state: undefined, form: undefined, status: undefined });

  return (
    <>
      <PageHeader
        title={site.data.name}
        subtitle={site.data.url || '/'}
        actions={<button type="button" className={BUTTON} onClick={() => navigate('/')}>{t('site.back')}</button>}
      />
      <Tabs tabs={tabs.map(id => ({ id, label: t(`site.tab.${id}`) }))} active={tab} label={site.data.name} onChange={switchTab} />
      <div className="p-4 sm:p-6 space-y-4">
        <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'pages' && <PagesTab {...props} />}
          {tab === 'menus' && <MenusTab {...props} />}
          {tab === 'media' && <MediaTab {...props} />}
          {tab === 'forms' && <FormsTab {...props} />}
          {tab === 'data' && <DataTab {...props} />}
          {tab === 'theme' && <ThemeTab {...props} />}
          {tab === 'design' && <DesignTab {...props} />}
          {tab === 'versions' && <VersionsTab {...props} />}
          {tab === 'redirects' && <RedirectsTab {...props} />}
          {tab === 'settings' && <SettingsTab {...props} />}
        </div>
      </div>
    </>
  );
}
