import { SkeletonTable } from '@qodalis/console-kit';
import { Navigate, useNavigate, useParams } from 'react-router';
import ErrorBoundary from '../../components/ErrorBoundary';
import PageHeader from '../../components/PageHeader';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import { useExtensions } from '../../context/ExtensionsContext';
import { useCacheAvailability } from '../../hooks/useCacheSupport';
import { useI18n, type MessageKey } from '../../i18n';
import CacheTab from './CacheTab';
import ConfigTab from './ConfigTab';
import HealthTab from './HealthTab';
import ServerTab from './ServerTab';

type SystemTab = 'server' | 'config' | 'health' | 'cache';
/** The tab's label: Configuration is the page's old title (`config.title`). */
const LABELS: Record<SystemTab, MessageKey> = { server: 'system.tabServer', config: 'config.title', health: 'system.tabHealth', cache: 'system.tabCache' };
const ALL: readonly SystemTab[] = ['server', 'config', 'health', 'cache'];

/**
 * System: Server (the default), Configuration, Health and Cache, the tab in the path (`/system/<tab>`). A tab is shown only
 * to a user who may read it: Server and Health need only `admin:access`, Configuration needs `config:read`, Cache needs
 * `cache:read` and a server that has the cache API. The address of a tab the user may not see goes to the Server tab. Each
 * tab sits in its own error boundary.
 */
export default function SystemPage() {
  const { t } = useI18n();
  const { hasPermission, loading } = useExtensions();
  const { tab: requested } = useParams();
  const navigate = useNavigate();
  const cache = useCacheAvailability(hasPermission('cache:read'));
  // Until the session is read, what the user may see is not known (the permissions are still the placeholder of a server without sessions)
  const config = loading ? undefined : hasPermission('config:read');
  const present: SystemTab[] = ['server', ...(config === true ? ['config' as const] : []), 'health', ...(cache === true ? ['cache' as const] : [])];
  const wanted = ALL.find(id => id === requested);
  // A deep link to the Configuration tab waits for the session, one to the Cache tab for the answer on whether the server has the cache API
  const waiting = (wanted === 'config' && config === undefined) || (wanted === 'cache' && cache === undefined);
  if (!waiting && (!wanted || !present.includes(wanted))) return <Navigate to="/system/server" replace />;
  const tab: SystemTab = wanted ?? 'server';
  const tabs: PageTab<SystemTab>[] = present.map(id => ({ id, label: t(LABELS[id]) }));
  if (waiting && wanted && !present.includes(wanted)) tabs.push({ id: wanted, label: t(LABELS[wanted]) });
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
            {!waiting && tab === 'health' && <HealthTab />}
            {!waiting && tab === 'cache' && <CacheTab />}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
