import { SkeletonTable } from '@qodalis/console-kit';
import { Navigate, useNavigate, useParams } from 'react-router';
import ErrorBoundary from '../../components/ErrorBoundary';
import PageHeader from '../../components/PageHeader';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import { useExtensions } from '../../context/ExtensionsContext';
import { useCacheAvailability } from '../../hooks/useCacheSupport';
import { useI18n } from '../../i18n';
import CacheTab from './CacheTab';
import HealthTab from './HealthTab';
import ServerTab from './ServerTab';

type SystemTab = 'server' | 'health' | 'cache';
const KEYS: Record<SystemTab, 'tabServer' | 'tabHealth' | 'tabCache'> = { server: 'tabServer', health: 'tabHealth', cache: 'tabCache' };
const ALL: readonly SystemTab[] = ['server', 'health', 'cache'];

/**
 * System: Server (the default), Health and Cache, the tab in the path (`/system/<tab>`). A tab is shown only to a user who
 * may read it: Cache needs `cache:read` and a server that has the cache API. Each tab sits in its own error boundary.
 */
export default function SystemPage() {
  const { t } = useI18n();
  const { hasPermission } = useExtensions();
  const { tab: requested } = useParams();
  const navigate = useNavigate();
  const cache = useCacheAvailability(hasPermission('cache:read'));
  const present: SystemTab[] = ['server', 'health', ...(cache === true ? ['cache' as const] : [])];
  const wanted = ALL.find(id => id === requested);
  // A deep link to the Cache tab waits until it is known whether the server has the cache API
  const waiting = wanted === 'cache' && cache === undefined;
  if (!waiting && (!wanted || !present.includes(wanted))) return <Navigate to="/system/server" replace />;
  const tab: SystemTab = wanted ?? 'server';
  const tabs: PageTab<SystemTab>[] = present.map(id => ({ id, label: t(`system.${KEYS[id]}`) }));
  if (waiting) tabs.push({ id: 'cache', label: t('system.tabCache') });
  const select = (next: SystemTab) => navigate(`/system/${next}`, { replace: true });
  return (
    <div>
      <PageHeader title={t('nav.system')} subtitle={t('system.subtitle')} />
      <div className="p-4 sm:p-6 space-y-4">
        <PageTabs tabs={tabs} active={tab} label={t('system.tabs')} idPrefix="system" onSelect={select} />
        <div role="tabpanel" id={`system-panel-${tab}`} aria-labelledby={`system-tab-${tab}`}>
          <ErrorBoundary label={t(`system.${KEYS[tab]}`)} key={tab}>
            {waiting && <SkeletonTable rows={4} columns={4} />}
            {!waiting && tab === 'server' && <ServerTab />}
            {!waiting && tab === 'health' && <HealthTab />}
            {!waiting && tab === 'cache' && <CacheTab />}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
