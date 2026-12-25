import { NoAccessState } from '@qodalis/console-kit';
import { useSearchParams } from 'react-router';
import ErrorBoundary from '../../components/ErrorBoundary';
import PageHeader from '../../components/PageHeader';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import { getEventHistory, getEventSubscribers, getEventTransport, isMissing, type EventTransportInfo } from '../../api/events';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi, type AsyncResult } from '../../hooks/useApi';
import { useI18n } from '../../i18n';
import CatalogTab from './CatalogTab';
import ConnectionsTab from './ConnectionsTab';
import HistoryTab from './HistoryTab';
import LiveTab from './LiveTab';
import MapTab from './map/MapTab';
import OverviewTab from './overview/OverviewTab';
import QueuesTab from './queues/QueuesTab';

type EventsTab = 'overview' | 'live' | 'history' | 'catalog' | 'map' | 'queues' | 'connections';
const KEYS: Record<EventsTab, string> = {
  overview: 'eventsAdmin.tabOverview', live: 'eventsAdmin.tabLive', history: 'eventsAdmin.tabHistory', catalog: 'eventsAdmin.tabCatalog', map: 'eventsAdmin.tabMap', queues: 'eventsQueues.tabQueues', connections: 'eventsAdmin.tabConnections',
};

/**
 * Events (`events:read`): Overview (numbers, `events:admin`), Live (what the person chose to watch), History, Catalog, Queues (the groups of the transport as queues with their actions and the scheduled events; on a server without them the transport's groups and
 * dead letters) and the Map (who reacts to what, `events:admin`) and Connections (`events:admin`); the tab in the URL (`?tab=`). A tab whose route an older server does not have
 * (history, queues, map) is left out.
 */
export default function EventsPage() {
  const { t } = useI18n();
  const { hasPermission } = useExtensions();
  const [params, setParams] = useSearchParams();
  const allowed = hasPermission('events:read');
  const transport = useApi(() => (allowed ? getEventTransport() : Promise.resolve(null)), [allowed]);
  // Does the server keep a history? A 404 (an older server) or 403 says no
  const history = useApi(() => (allowed ? getEventHistory({ page: 1, size: 1 }).then(() => true, (error: unknown) => { if (isMissing(error)) return false; throw error; }) : Promise.resolve(false)), [allowed]);
  // Does the server answer who subscribes (`events:admin`)? Without the route (or the permission) there is no Map
  const canAdmin = hasPermission('events:admin');
  const subscribers = useApi(() => (allowed && canAdmin ? getEventSubscribers({ page: 1, size: 1 }).then(() => true, (error: unknown) => { if (isMissing(error)) return false; throw error; }) : Promise.resolve(false)), [allowed, canAdmin]);
  if (!allowed) {
    return (
      <div>
        <PageHeader title={t('nav.events')} subtitle={t('eventsAdmin.subtitle')} />
        <div className="p-4 sm:p-6"><NoAccessState permission="events:read" /></div>
      </div>
    );
  }
  const present: EventsTab[] = [...(canAdmin ? ['overview' as const] : []), 'live', ...(history.data === false ? [] : ['history' as const]), 'catalog', ...(subscribers.data === true ? ['map' as const] : []), ...(transport.data === null ? [] : ['queues' as const]), ...(canAdmin ? ['connections' as const] : [])];
  // `tab=delivery` is the old name of the Queues tab
  const asked = params.get('tab');
  const requested = (asked === 'delivery' ? 'queues' : asked) as EventsTab | null;
  const tab: EventsTab = requested && present.includes(requested) ? requested : present[0];
  const tabs: PageTab<EventsTab>[] = present.map(id => ({ id, label: t(KEYS[id] as never) }));
  const select = (next: EventsTab) => setParams(() => {
    const query = new URLSearchParams();
    if (next !== present[0]) query.set('tab', next);
    return query;
  }, { replace: true });
  return (
    <div>
      <PageHeader title={t('nav.events')} subtitle={t('eventsAdmin.subtitle')} />
      <div className="p-4 sm:p-6 space-y-4">
        <PageTabs tabs={tabs} active={tab} label={t('eventsAdmin.tabs')} idPrefix="events" onSelect={select} />
        <div role="tabpanel" id={`events-panel-${tab}`} aria-labelledby={`events-tab-${tab}`}>
          {/* Live stays mounted while another tab is open, so what a test event from the Catalog (or anything else) sent is there when the person comes back */}
          <div hidden={tab !== 'live'}>
            <ErrorBoundary label={t('eventsAdmin.tabLive')}><LiveTab /></ErrorBoundary>
          </div>
          <ErrorBoundary label={t(KEYS[tab] as never)}>
            {tab === 'overview' && <OverviewTab transport={transport.data} />}
            {tab === 'history' && <HistoryTab />}
            {tab === 'catalog' && <CatalogTab />}
            {tab === 'map' && <MapTab copies={transport.data?.instances} />}
            {tab === 'queues' && <QueuesTab transport={transport as AsyncResult<EventTransportInfo>} />}
            {tab === 'connections' && <ConnectionsTab />}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
