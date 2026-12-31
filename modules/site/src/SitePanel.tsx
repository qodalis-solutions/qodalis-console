import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, ErrorState, SkeletonText, useApi, useAsync, useConsole, useLiveReload, usePageContext } from '@qodalis/console-kit';
import { getSite, type Site, type SiteInfo } from './api';
import { probeFlows } from './flowsApi';
import type { StepEntry } from './flowsView';
import { useGo, useSiteInfo, type Go } from './hooks';
import { useI18n } from './i18n';
import { abilities, type Abilities } from './siteView';
import { navFromParams, navPatch, type NavId } from './siteNav';
import GuessedAddress from './GuessedAddress';
import { addressGuessed, siteState, tidyAddress, visitUrl, type SiteState } from './addressView';
import { invalidateSiteData, onSiteDataChange } from './pickers/data';
import { useSiteStatus, type SiteStatus } from './useSiteStatus';
import { BUTTON, LINK, PRIMARY_BUTTON } from './ui';
import { CopyButton } from './uiParts';
import { Icon } from './icons';
import SiteNav from './SiteNavigation';
import OverviewTab from './OverviewTab';
import PagesTab from './PagesTab';
import MenusTab from './MenusTab';
import MediaTab from './MediaTab';
import FormsTab from './FormsTab';
import DataTab from './DataTab';
import TextsTab from './TextsTab';
import ThemeTab from './ThemeTab';
import VersionsTab from './VersionsTab';
import RedirectsTab from './RedirectsTab';
import FlowsTab from './FlowsTab';
import GeneralSettings from './GeneralSettings';
import AddressSettings from './AddressSettings';
import SearchSettings from './SearchSettings';
import ScriptsSettings from './ScriptsSettings';
import PacksSettings from './PacksSettings';
import DangerZone from './DangerZone';
import DesignTab from './DesignTab';
import PublishDialog from './PublishDialog';

/** What every section gets: the loaded site (`reloadSite` after a change that shows in its header, e.g. the active version), the plugin's info, the viewer's abilities and the page's query. */
export interface TabProps {
  site: Site;
  info: SiteInfo;
  can: Abilities;
  params: URLSearchParams;
  go: Go;
  /** Reloads the site, its pages and its newest version (the header and the Overview show them). */
  reloadSite: () => void;
  /** The pages and the newest version of the site. */
  status: SiteStatus;
  /** Opens the section `id` of the site. */
  open: (id: NavId) => void;
  /** Opens the publish dialog. */
  publish: () => void;
  /** The step catalogue of the flows plugin (empty without the plugin: nothing about flows is shown). */
  flowSteps: StepEntry[];
  /** Whether the flows plugin is installed (`ready`), missing, or installed without access for the viewer. */
  flowsState: 'ready' | 'missing' | 'noAccess' | 'unknown';
  /** What the viewer may do with flows. */
  flowPermissions: { edit: boolean; publish: boolean };
}

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);

export function StateBadge({ state }: { state: SiteState }) {
  const { t } = useI18n();
  return <Badge variant={state === 'live' ? 'success' : state === 'changes' || state === 'waiting' ? 'warning' : 'neutral'} dot>{t(`site.state.${state}`)}</Badge>;
}

/** One site (`/<site>?tab=…`): its header (name, state, address, Visit, Publish) and its sections in a grouped navigation. */
export default function SitePanel({ siteId }: { siteId: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission, navigate } = useConsole();
  // The flows plugin is optional: its step catalogue says whether the server has it (404: not installed, the screens offer it), and what the viewer may do with it
  const probe = useAsync(() => probeFlows(api), [api]);
  const flows = probe.data ?? { state: 'unknown' as const };
  const flowsState = flows.state === 'ready' && !hasPermission('flows:read') ? 'noAccess' : flows.state;
  const hasFlows = flowsState === 'ready';
  // The entry is always there for people who read the site: without the plugin its screen offers it
  const can = useMemo(() => ({ ...abilities(hasPermission), flows: true }), [hasPermission]);
  const [params, go] = useGo();
  const site = useAsync(() => getSite(api, siteId), [api, siteId]);
  const info = useSiteInfo();
  const status = useSiteStatus(siteId);
  const [publishing, setPublishing] = useState(false);
  // What the person looks at, for the AI assistant
  usePageContext(site.data ? { plugin: 'site', kind: 'site', id: site.data.id, title: site.data.name || site.data.title, data: { siteId: site.data.id, section: params.get('tab') ?? 'overview' } } : undefined);
  // The assistant changed something: the site, its status and the open section load again (the section remounts; this page has no unsaved form of its own)
  const [reloads, setReloads] = useState(0);
  useLiveReload('site:*', () => {
    invalidateSiteData(siteId);
    void site.refresh();
    status.refresh();
    setReloads(n => n + 1);
  });
  // Whether the live pages are out of date (`rebuildNeeded`) is the server's to say, after any save: the site is read again (quietly) when a screen tells the pickers something changed, when the section changes and when the window is shown again
  const refreshSite = useRef(site.refresh);
  useEffect(() => { refreshSite.current = site.refresh; });
  const section = `${params.get('tab') ?? ''}/${params.get('section') ?? ''}`;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void refreshSite.current(), 400); };
    const off = onSiteDataChange(id => { if (id === siteId) soon(); });
    const visible = () => { if (document.visibilityState === 'visible') soon(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearTimeout(timer); off(); document.removeEventListener('visibilitychange', visible); };
  }, [siteId]);
  const firstSection = useRef(true);
  useEffect(() => {
    if (firstSection.current) { firstSection.current = false; return; }
    void refreshSite.current();
  }, [section]);

  if (site.error) {
    return (
      <>
        <div className="px-4 sm:px-6 py-4 border-b border-border"><h2 className="text-lg font-semibold text-heading">{t('site.title')}</h2></div>
        <div className="p-4 sm:p-6">
          <ErrorState error={site.error} onRetry={site.refresh} />
          <button type="button" className={`${BUTTON} mt-3`} onClick={() => navigate('/')}>{t('site.back')}</button>
        </div>
      </>
    );
  }
  if (!site.data || !info.data || (params.get('tab') === 'flows' && probe.loading && !probe.data)) {
    return (
      <>
        <div className="px-4 sm:px-6 py-4 border-b border-border"><h2 className="text-lg font-semibold text-heading">{t('site.title')}</h2></div>
        <div className="p-4 sm:p-6">{info.error ? <ErrorState error={info.error} onRetry={info.refresh} /> : <SkeletonText lines={4} label={t('site.loading')} />}</div>
      </>
    );
  }
  const current = site.data;
  const active = navFromParams(params, can);
  const state = siteState(current, status.changed.length);
  const live = current.activeVersionId !== null;
  const address = tidyAddress(visitUrl(current, origin()));
  const reload = () => {
    void site.refresh();
    status.refresh();
  };
  const open = (id: NavId) => go(navPatch(id));
  const props: TabProps = { site: current, info: info.data, can, params, go, reloadSite: reload, status, open, publish: () => setPublishing(true), flowSteps: flows.state === 'ready' ? flows.steps : [], flowsState, flowPermissions: { edit: hasFlows && hasPermission('flows:edit'), publish: hasFlows && hasPermission('flows:publish') } };

  return (
    <>
      <header className="space-y-3 border-b border-border px-4 py-4 sm:px-6">
        <nav aria-label={t('site.header.breadcrumb')} className="text-xs text-muted">
          <ol className="flex items-center gap-1.5">
            <li><button type="button" className={LINK} onClick={() => navigate('/')}>{t('site.header.sites')}</button></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-text truncate">{current.name}</li>
          </ol>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 max-w-full space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-heading break-words">{current.name}</h2>
              <StateBadge state={state} />
              {current.maintenance && <Badge variant="warning" dot>{t('site.maintenance.chip')}</Badge>}
            </div>
            <div className="flex min-w-0 items-center gap-1 text-xs text-subtle">
              <a href={address} target="_blank" rel="noopener noreferrer" title={address} className={`${LINK} min-w-0 truncate font-mono`} aria-label={t('site.header.openAddress', { address })}>{address}</a>
              <CopyButton text={address} label={t('site.header.copy')} done={t('site.header.copied')} failed={t('site.header.copyFailed')} />
            </div>
            {addressGuessed(current) && <GuessedAddress onOpen={() => open('address')} />}
            {status.changed.length > 0 && <p className="text-xs text-warning">{t('site.header.changes', { count: status.changed.length })}</p>}
            {state === 'waiting' && active !== 'overview' && <p data-testid="header-waiting" className="text-xs text-warning">{t('site.header.waiting')}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {live ? (
              <a href={address} target="_blank" rel="noopener noreferrer" className={`${BUTTON} inline-flex items-center gap-1.5`}>{t('site.header.visit')}<Icon name="external" className="h-3.5 w-3.5" /></a>
            ) : (
              <button type="button" className={`${BUTTON} inline-flex items-center gap-1.5`} disabled title={t('site.header.visitNever')}>{t('site.header.visit')}<Icon name="external" className="h-3.5 w-3.5" /></button>
            )}
            <button
              type="button"
              className={`${PRIMARY_BUTTON} inline-flex items-center gap-1.5`}
              disabled={!can.publish || status.pages === null}
              title={can.publish ? undefined : t('site.header.needsPublish')}
              onClick={() => setPublishing(true)}
            >
              {t('site.header.publish')}
              {(status.changed.length > 0 || state === 'waiting') && <span role="img" aria-label={t('site.header.dot')} className="w-1.5 h-1.5 rounded-full bg-current" />}
            </button>
          </div>
        </div>
      </header>
      <div className="flex flex-col min-[900px]:flex-row">
        <SiteNav active={active} can={can} onOpen={open} label={t('site.nav.label')} />
        <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-4">
          <Fragment key={reloads}>
          {active === 'overview' && <OverviewTab {...props} />}
          {active === 'pages' && <PagesTab {...props} />}
          {active === 'menus' && <MenusTab {...props} />}
          {active === 'media' && <MediaTab {...props} />}
          {active === 'forms' && <FormsTab {...props} />}
          {active === 'texts' && <TextsTab {...props} />}
          {active === 'data' && <DataTab {...props} />}
          {active === 'theme' && <ThemeTab {...props} />}
          {(active === 'chrome' || active === 'shared' || active === 'templates') && <DesignTab {...props} area={active} />}
          {active === 'versions' && <VersionsTab {...props} />}
          {active === 'redirects' && <RedirectsTab {...props} />}
          {active === 'flows' && <FlowsTab {...props} />}
          {active === 'general' && <GeneralSettings {...props} />}
          {active === 'address' && <AddressSettings {...props} />}
          {active === 'search' && <SearchSettings {...props} />}
          {active === 'scripts' && <ScriptsSettings {...props} />}
          {active === 'packs' && <PacksSettings {...props} />}
          {active === 'danger' && <DangerZone {...props} />}
          </Fragment>
        </div>
      </div>
      {publishing && status.pages && (
        <PublishDialog
          site={current}
          info={info.data}
          pages={status.pages}
          version={status.version}
          onClose={() => setPublishing(false)}
          onOpenSection={open}
          onPublished={() => {
            setPublishing(false);
            reload();
          }}
        />
      )}
    </>
  );
}
