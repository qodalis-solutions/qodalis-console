import ErrorBoundary from '../../components/ErrorBoundary';
import Select from '../../components/Select';
import ButtonGroup from '../../components/ButtonGroup';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import PageHeader from '../../components/PageHeader';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import { flattenEvent, useWebSocket } from '../../context/WebSocketContext';
import { useApi } from '../../hooks/useApi';
import { getEventTransport, getWsClientsPage } from '../../api/events';
import type { AsyncResult } from '../../hooks/useApi';
import type { EventTransportInfo } from '../../api/events';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import CatalogTab from './CatalogTab';
import TransportTab from './TransportTab';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import type { WsClientInfo } from '../../types';
import { useI18n } from '../../i18n';
import { useLiveReload } from '../../hooks/useLiveReload';
import { eventText, eventVariant } from './eventSummary';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable } from '@qodalis/console-kit';

interface LiveEvent {
  id: number;
  time: Date;
  type: string;
  event: Record<string, unknown>;
  payload: string;
}

let eventCounter = 0;

function clientTypeBadgeVariant(type: string): 'info' | 'success' | 'neutral' {
  if (type === 'events') return 'info';
  if (type === 'shell') return 'success';
  return 'neutral';
}

const MAX_EVENTS = 200;

function LiveTab() {
  const { t, formatDate } = useI18n();
  const { subscribe } = useWebSocket();
  const [events, setEvents] = useState<LiveEvent[]>([]);
  // While paused, new events wait here and join the list on resume
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [held, setHeld] = useState<LiveEvent[]>([]);
  const [params, setParams] = useSearchParams();
  const filter = params.get('type') ?? 'all';
  const text = params.get('q') ?? '';
  const setParam = (name: string, value: string | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value) next.set(name, value);
    else next.delete(name);
    return next;
  }, { replace: true });
  const setFilter = (value: string) => setParam('type', value === 'all' ? null : value);
  const eventListRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // WS clients with auto-refresh every 10s
  // Page, size and search of the clients list live in the URL (`clientpage`, `clientsize`, `cq`); the search runs on the server
  const clientPaging = useSearchPaging({ prefix: 'client' });
  const clientQuery = params.get('cq') ?? '';
  const applyClientQuery = (v: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (v) next.set('cq', v);
    else next.delete('cq');
    next.delete('clientpage');
    return next;
  }, { replace: true });
  const clientPage = clientPaging.page;
  const clientPageSize = clientPaging.pageSize;
  const loadClients = useCallback(() => getWsClientsPage({ page: clientPage + 1, size: clientPageSize, q: clientQuery }), [clientPage, clientPageSize, clientQuery]);
  const { data: clientsAnswer, loading: clientsLoading, error: clientsError, refetch: refetchClients, refresh: refreshClients } = useApi(loadClients, [loadClients]);
  const clients = clientsAnswer?.items ?? null;
  useClampSearchPage(clientPaging, clientsAnswer?.total);
  useEffect(() => {
    const interval = setInterval(refreshClients, 10000);
    return () => clearInterval(interval);
  }, [refreshClients]);
  // A session opened or closed (sign-in, sign-out, kick) connects or drops sockets
  useLiveReload('session:*', refreshClients);

  useEffect(() => {
    const unsub = subscribe('*', (event) => {
      const type = event.type || 'unknown';
      const flat = flattenEvent(event);
      const newEvent: LiveEvent = {
        id: ++eventCounter,
        time: new Date(),
        type,
        event: flat,
        payload: JSON.stringify(flat),
      };
      const add = (prev: LiveEvent[]) => {
        const next = [...prev, newEvent];
        return next.length > MAX_EVENTS ? next.slice(next.length - MAX_EVENTS) : next;
      };
      if (pausedRef.current) setHeld(add);
      else setEvents(add);
    });
    return unsub;
  }, [subscribe]);

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && eventListRef.current) {
      eventListRef.current.scrollTop = eventListRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

  // Collect unique event type prefixes for filter dropdown
  const eventTypes = Array.from(new Set([
    ...events.map(e => {
      const parts = e.type.split(':');
      return parts[0] + (parts.length > 1 ? ':*' : '');
    }),
    // A filter from the URL stays selectable before its first event arrives
    ...(filter !== 'all' ? [filter] : []),
  ]));

  function togglePause() {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    if (!next && held.length > 0) {
      setEvents(prev => [...prev, ...held].slice(-MAX_EVENTS));
      setHeld([]);
    }
  }

  const search = text.trim().toLowerCase();
  const filteredEvents = events.filter(ev => {
    if (search && !ev.type.toLowerCase().includes(search) && !ev.payload.toLowerCase().includes(search)) return false;
    if (filter === 'all') return true;
    // `job:*` matches `job:` + anything (not `jobs...`); other filters are exact types
    if (filter.endsWith(':*')) return ev.type.startsWith(filter.slice(0, -1));
    return ev.type === filter;
  });

  const clientColumns = [
    {
      key: 'id',
      header: t('events.colId'),
      render: (c: WsClientInfo) => (
        <span className="font-mono text-xs text-muted">{c.id.slice(0, 12)}...</span>
      ),
    },
    {
      key: 'type',
      header: t('events.colType'),
      sortValue: (c: WsClientInfo) => c.type,
      render: (c: WsClientInfo) => (
        <Badge variant={clientTypeBadgeVariant(c.type)}>{c.type}</Badge>
      ),
    },
    {
      key: 'connectedAt',
      header: t('events.colConnected'),
      sortValue: (c: WsClientInfo) => Date.parse(c.connectedAt),
      render: (c: WsClientInfo) => (
        <span className="text-xs text-muted">{formatDate(c.connectedAt, { timeStyle: 'medium' })}</span>
      ),
    },
    {
      key: 'remoteAddress',
      header: t('events.colRemote'),
      render: (c: WsClientInfo) => (
        <span className="font-mono text-xs text-muted">{c.remoteAddress}</span>
      ),
    },
  ];

  return (
      <div>
        <div className="flex flex-col lg:flex-row gap-4 lg:h-[calc(100vh-12rem)]">
          {/* Left panel: Live events */}
          <ErrorBoundary label={t('events.liveEvents')} resetKeys={[events, filter]}>
          <div className="flex-[2] flex flex-col max-lg:h-[60vh] bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center gap-3 flex-wrap">
              <span className="text-sm font-medium text-heading">{t('events.liveEvents')}</span>
              <span className="text-xs text-subtle">{t('events.shown', { shown: events.length, max: MAX_EVENTS })}</span>

              <input
                type="search"
                value={text}
                onChange={e => setParam('q', e.target.value || null)}
                placeholder={t('events.search')}
                aria-label={t('events.search')}
                className="ml-auto w-40 text-xs bg-field border border-field-border text-text rounded px-2 py-1 placeholder-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              />

              <Select
                label={t('events.filterLabel')}
                options={[{ value: 'all', label: t('events.allTypes') }, ...eventTypes.map(type => ({ value: type, label: type }))]}
                value={filter}
                onChange={setFilter}
                onClear={filter !== 'all' ? () => setFilter('all') : undefined}
              />

              <ButtonGroup
                label={t('events.liveEvents')}
                items={[
                  {
                    key: 'pause', label: paused ? t('events.resumeHeld', { count: held.length }) : t('events.pause'),
                    tone: paused ? 'warning' : 'default', pressed: paused, onClick: togglePause,
                  },
                  {
                    key: 'scroll', label: autoScroll ? t('events.autoScrollOn') : t('events.autoScrollOff'),
                    tone: autoScroll ? 'primary' : 'default', pressed: autoScroll, onClick: () => setAutoScroll(!autoScroll),
                  },
                  { key: 'clear', label: t('events.clear'), tone: 'danger', onClick: () => { setEvents([]); setHeld([]); } },
                ]}
              />
            </div>

            <div
              ref={eventListRef}
              onScroll={() => {
                if (!eventListRef.current) return;
                const { scrollTop, scrollHeight, clientHeight } = eventListRef.current;
                setAutoScroll(scrollHeight - scrollTop - clientHeight < 60);
              }}
              className="flex-1 overflow-y-auto p-3 font-mono text-xs space-y-0.5"
            >
              {filteredEvents.length === 0 ? (
                // Events hidden by the filter are not "waiting": say so, with a way back
                events.length > 0 ? (
                  <EmptyState
                    className="font-sans"
                    message={t('events.noMatch', { count: events.length })}
                    action={
                      <button
                        type="button"
                        onClick={() => setParams(prev => { const next = new URLSearchParams(prev); next.delete('type'); next.delete('q'); return next; }, { replace: true })}
                        className="text-xs text-accent hover:underline"
                      >
                        {t('events.clear')}
                      </button>
                    }
                  />
                ) : (
                  <div className="text-subtle py-4 text-center font-sans">{t('events.waiting')}</div>
                )
              ) : (
                filteredEvents.map(ev => (
                  <div key={ev.id} className="flex items-start gap-2 py-0.5 hover:bg-control rounded px-1">
                    <span className="text-subtle shrink-0">[{formatDate(ev.time, { timeStyle: 'medium' })}]</span>
                    <Badge variant={eventVariant(ev.type)}>{ev.type}</Badge>
                    {(() => {
                      const summary = eventText(ev.event, t);
                      return summary && <span className="text-text shrink-0 max-w-[50%] truncate" title={summary}>{summary}</span>;
                    })()}
                    <span className="text-muted truncate flex-1 text-[10px]" title={ev.payload}>{ev.payload}</span>
                  </div>
                ))
              )}
            </div>
          </div>
          </ErrorBoundary>

          {/* Right panel: Connected clients */}
          <ErrorBoundary label={t('events.connectedClients')} resetKeys={[clients]}>
          <div className="flex-1 flex flex-col max-lg:h-72">
            <div className="bg-surface border border-border rounded-xl overflow-hidden flex flex-col h-full">
              <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                <span className="text-sm font-medium text-heading">{t('events.connectedClients')}</span>
                <div className="flex items-center gap-2">
                  {clientsAnswer && (
                    <span className="text-xs text-subtle">{t('events.connectedCount', { count: clientsAnswer.total })}</span>
                  )}
                  <button
                    onClick={refetchClients}
                    className="text-[10px] px-2 py-0.5 rounded bg-control text-muted hover:bg-control-hover transition-colors"
                  >
                    {t('common.refresh')}
                  </button>
                </div>
              </div>
              <div className="px-3 py-2 border-b border-border">
                <SearchBox value={clientQuery} onApply={applyClientQuery} label={t('events.searchClients')} className="sm:!w-full" inputClassName="!text-xs !rounded !px-2 !py-1" />
              </div>
              <div className="flex-1 overflow-auto">
                {clientsError && !clients ? (
                  <div className="p-3"><ErrorState error={clientsError} onRetry={refetchClients} compact /></div>
                ) : clientsLoading && !clients ? (
                  <SkeletonTable rows={3} columns={clientColumns.length} plain />
                ) : clients && clients.length > 0 ? (
                  <DataTable
                    columns={clientColumns}
                    data={clients}
                    keyExtractor={c => c.id}
                    plain
                  />
                ) : (
                  <EmptyState message={clientQuery ? t('events.noClientsMatch') : t('events.noClients')} />
                )}
              </div>
              {clientsAnswer && (
                <div className="px-3 pb-3">
                  <Pagination page={clientPage} pageSize={clientPageSize} total={clientsAnswer.total} onPage={clientPaging.setPage} onPageSize={clientPaging.setPageSize} sizes={clientPaging.sizes} />
                </div>
              )}
            </div>
          </div>
          </ErrorBoundary>
        </div>
      </div>
  );
}

type EventsTab = 'live' | 'catalog' | 'transport';

/**
 * Events: the Live stream, the Catalog and the Transport (groups and dead letters), the tab kept in the URL (`?tab=`).
 * A server that does not have `/events/transport` (an older one) shows Live and Catalog only.
 */
export default function EventsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const transport = useApi(getEventTransport, []);
  // An older server has no route (404); a user without events:read is refused (403): either way the tab is left out
  const hasTransport = transport.data !== null;
  const requested = params.get('tab');
  const tab: EventsTab = requested === 'catalog' ? 'catalog' : requested === 'transport' && hasTransport ? 'transport' : 'live';
  const tabs: PageTab<EventsTab>[] = [
    { id: 'live', label: t('eventsAdmin.tabLive') },
    { id: 'catalog', label: t('eventsAdmin.tabCatalog') },
    ...(hasTransport ? [{ id: 'transport' as const, label: t('eventsAdmin.tabTransport') }] : []),
  ];
  const select = (next: EventsTab) => setParams(() => {
    const query = new URLSearchParams();
    if (next !== 'live') query.set('tab', next);
    return query;
  }, { replace: true });
  return (
    <div>
      <PageHeader title={t('nav.events')} subtitle={t('events.subtitle')} />
      <div className="p-4 sm:p-6 space-y-4">
        <PageTabs tabs={tabs} active={tab} label={t('eventsAdmin.tabs')} idPrefix="events" onSelect={select} />
        <div role="tabpanel" id={`events-panel-${tab}`} aria-labelledby={`events-tab-${tab}`}>
          <ErrorBoundary label={t(`eventsAdmin.${tab === 'live' ? 'tabLive' : tab === 'catalog' ? 'tabCatalog' : 'tabTransport'}`)}>
            {tab === 'live' && <LiveTab />}
            {tab === 'catalog' && <CatalogTab />}
            {tab === 'transport' && <TransportTab transport={transport as AsyncResult<EventTransportInfo>} />}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
