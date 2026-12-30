import { SkeletonTable } from '@qodalis/console-kit';
import { Navigate, useNavigate, useParams } from 'react-router';
import ErrorBoundary from '../../components/ErrorBoundary';
import PageHeader from '../../components/PageHeader';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import { useExtensions } from '../../context/ExtensionsContext';
import { useCacheAvailability, useConnectionsAvailability, useSecretsAvailability } from '../../hooks/useCacheSupport';
import { useI18n, type MessageKey } from '../../i18n';
import { ExtensionHost } from '../extension/ExtensionPage';
import { isEmbeddedExtension } from '../../components/navItems';
import ConnectionsPage from '../connections/ConnectionsPage';
import SecretsPage from '../secrets/SecretsPage';
import CacheTab from './CacheTab';
import ConfigTab from './ConfigTab';
import ErrorPagesTab from '../errorPages/ErrorPagesTab';
import HealthTab from './HealthTab';
import ServerTab from './ServerTab';

type SystemTab = 'server' | 'config' | 'connections' | 'secrets' | 'tokens' | 'health' | 'cache' | 'error-pages';
const TOKENS_ID = 'tokens';
/** The tab's label: Configuration is the page's old title (`config.title`). */
const LABELS: Record<SystemTab, MessageKey> = {
  server: 'system.tabServer', config: 'config.title', connections: 'nav.connections', secrets: 'nav.secrets', tokens: 'system.tabTokens',
  health: 'system.tabHealth', cache: 'system.tabCache', 'error-pages': 'errorPages.tab',
};
const ALL: readonly SystemTab[] = ['server', 'config', 'connections', 'secrets', 'tokens', 'health', 'cache', 'error-pages'];

/**
 * System: Server (the default), Configuration, Connections, Secrets, API tokens, Health and Cache, the tab in the path
 * (`/system/<tab>`; API tokens also takes its module's own path below, `/system/tokens/<id>`). A tab is shown only to a user who may
 * read it: Server and Health need only `admin:access`, Configuration and Error pages need `config:read` (saving Error pages needs `config:write`), Connections `connections:read`
 * and Secrets `secrets:read` (and a server that has the API: an older one shows neither), Cache needs `cache:read` and a
 * server that has the cache API, API tokens the users plugin's `tokens` extension (the module the Console embeds; an
 * administrator who hid it from the menu keeps it out of the tab bar, a deep link still opens it). The address of a tab the
 * user may not see goes to the Server tab. Each tab sits in its own error boundary.
 */
export default function SystemPage() {
  const { t } = useI18n();
  const { hasPermission, loading, extensions } = useExtensions();
  const { tab: requested } = useParams();
  const navigate = useNavigate();
  const cache = useCacheAvailability(hasPermission('cache:read'));
  const connections = useConnectionsAvailability(!loading && hasPermission('connections:read'));
  const secrets = useSecretsAvailability(!loading && hasPermission('secrets:read'));
  const tokensExtension = extensions.find(e => e.id === TOKENS_ID && isEmbeddedExtension(e.id));
  // Until the session is read, what the user may see is not known (the permissions are still the placeholder of a server without sessions)
  const config = loading ? undefined : hasPermission('config:read');
  const allowed: SystemTab[] = [
    'server',
    ...(config === true ? ['config' as const] : []),
    ...(connections === true ? ['connections' as const] : []),
    ...(secrets === true ? ['secrets' as const] : []),
    ...(tokensExtension ? ['tokens' as const] : []),
    'health',
    ...(cache === true ? ['cache' as const] : []),
    ...(config === true ? ['error-pages' as const] : []),
  ];
  // The tab bar leaves out the API tokens an administrator hid from the menu; its address still opens it
  const present = allowed.filter(id => id !== 'tokens' || tokensExtension?.menu !== false);
  const wanted = ALL.find(id => id === requested);
  // A deep link to a tab waits for what decides it: the session (Configuration, the three below), the answer on whether the server has the API (Cache, Connections, Secrets)
  const waiting = loading ? wanted !== undefined && wanted !== 'server' && wanted !== 'health'
    : (wanted === 'cache' && cache === undefined) || (wanted === 'connections' && connections === undefined) || (wanted === 'secrets' && secrets === undefined);
  if (!waiting && (!wanted || !allowed.includes(wanted))) return <Navigate to="/system/server" replace />;
  const tab: SystemTab = wanted ?? 'server';
  const tabs: PageTab<SystemTab>[] = present.map(id => ({ id, label: t(LABELS[id]) }));
  // A tab opened by its address while it is not in the bar (waiting for its answer, or hidden from the menu) shows as the active one
  if (wanted && !present.includes(wanted)) tabs.push({ id: wanted, label: t(LABELS[wanted]) });
  const select = (next: SystemTab) => navigate(`/system/${next}`, { replace: true });
  return (
    <div>
      <PageHeader title={t('nav.system')} subtitle={t('system.subtitle')} />
      <div className="p-4 sm:p-6 space-y-4">
        <PageTabs tabs={tabs} active={tab} label={t('system.tabs')} idPrefix="system" onSelect={select} />
        <div role="tabpanel" id={`system-panel-${tab}`} aria-labelledby={`system-tab-${tab}`}>
          <ErrorBoundary label={t(LABELS[tab])} key={tab}>
            {waiting && <SkeletonTable rows={4} columns={4} />}
            {!waiting && tab === 'server' && <ServerTab />}
            {!waiting && tab === 'config' && <ConfigTab />}
            {!waiting && tab === 'connections' && <ConnectionsPage embedded />}
            {!waiting && tab === 'secrets' && <SecretsPage embedded />}
            {!waiting && tab === 'tokens' && tokensExtension && <ExtensionHost extension={tokensExtension} base="/system/tokens" />}
            {!waiting && tab === 'health' && <HealthTab />}
            {!waiting && tab === 'cache' && <CacheTab />}
            {!waiting && tab === 'error-pages' && <ErrorPagesTab />}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
