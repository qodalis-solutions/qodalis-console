import { ErrorBoundary, useConsole } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { parseRoute } from './siteView';
import SitesPage from './SitesPage';
import SitePanel from './SitePanel';
import EditorPage from './editor/EditorPage';
import PartEditor from './editor/PartEditor';

/**
 * The Site page (`/x/site`): the sites at `/`, one site at `/<site>` (`?tab=pages|menus|media|forms|theme|versions|redirects|settings`),
 * the page editor at `/<site>/pages/<page>`, the part editor at `/<site>/parts/<part>`.
 */
export default function SitePage() {
  const { t } = useI18n();
  const { path } = useConsole();
  const route = parseRoute(path);
  const key = route.kind === 'editor' ? `${route.siteId}/${route.pageId}` : route.kind === 'part' ? `${route.siteId}/parts/${route.partId}` : route.kind === 'site' ? route.siteId : '';
  return (
    <ErrorBoundary variant="page" label={t('site.title')} resetKeys={[path.split('?')[0]]}>
      {route.kind === 'sites' && <SitesPage />}
      {route.kind === 'site' && <SitePanel key={key} siteId={route.siteId} />}
      {route.kind === 'editor' && <EditorPage key={key} siteId={route.siteId} pageId={route.pageId} />}
      {route.kind === 'part' && <PartEditor key={key} siteId={route.siteId} partId={route.partId} back={new URLSearchParams(path.split('?')[1]?.split('#')[0] ?? '').get('back')} />}
    </ErrorBoundary>
  );
}
