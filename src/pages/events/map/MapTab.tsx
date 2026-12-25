import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Select, SearchBox, SkeletonTable } from '@qodalis/console-kit';
import { getEventCatalogUpTo, getEventSubscribers, MAP_LIMIT, SUBSCRIBER_KINDS, type SubscriberKind } from '../../../api/events';
import { useApi } from '../../../hooks/useApi';
import { useI18n } from '../../../i18n';
import MapDiagram from './MapDiagram';
import { useWidth } from './useWidth';
import MapList from './MapList';
import { buildMap, liveOn, sourcesOf } from './mapModel';
import { MIN_DIAGRAM_WIDTH } from './mapLayout';
import { shortSource } from '../sourceNames';
import { kindLabel } from './subscriberText';

const ALL = '';

/**
 * The Map tab (`events:admin`, a server with `GET /events/subscribers`): who publishes what and who reacts to it, as a
 * diagram of three columns (or, under "Show as list" and on a phone, as lists). Filters live in the URL: `mq` search,
 * `msource` publisher, `mkind` subscriber kind, `mlive` only the types somebody reacts to (on by default from 40 types).
 * `copies`: how many copies of the server run (sockets are this copy's only).
 */
export default function MapTab({ copies = 1 }: { copies?: number }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const { ref, width } = useWidth<HTMLDivElement>();
  const data = useApi(async () => {
    const [catalog, subscribers] = await Promise.all([getEventCatalogUpTo(MAP_LIMIT), getEventSubscribers({ page: 1, size: MAP_LIMIT })]);
    return { catalog, subscribers };
  }, []);
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    return next;
  }, { replace: true });

  const catalog = useMemo(() => data.data?.catalog.items ?? [], [data.data]);
  const subscribers = useMemo(() => data.data?.subscribers.items ?? [], [data.data]);
  const q = params.get('mq') ?? '';
  const source = params.get('msource') ?? '';
  const rawKind = params.get('mkind') ?? '';
  const kind = (SUBSCRIBER_KINDS as readonly string[]).includes(rawKind) ? (rawKind as SubscriberKind) : '';
  const system = params.get('msystem') !== '0';
  const live = liveOn(params.get('mlive'), catalog.length);
  const model = useMemo(() => buildMap(catalog, subscribers, { q, source, kind, live, system }), [catalog, subscribers, q, source, kind, live, system]);
  const view = params.get('mview') === 'list' ? 'list' : 'diagram';
  // Too narrow for three columns: the lists take over
  const narrow = width > 0 && width < MIN_DIAGRAM_WIDTH;
  const asList = narrow || view === 'list';

  const limited = !!data.data && (data.data.catalog.total > data.data.catalog.items.length || data.data.subscribers.total > data.data.subscribers.items.length);
  const incomplete = data.data?.subscribers.incomplete === true;
  const hasSockets = model.subscribers.some(s => s.subscriber.kind === 'socket');

  const sources = sourcesOf(catalog);
  const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors';
  return (
    <div className="space-y-3" ref={ref}>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onApply={v => set({ mq: v })} label={t('eventsAdmin.mapSearch')} />
        <Select<string> label={t('eventsAdmin.mapSource')} value={source || ALL} onChange={v => set({ msource: v })} options={[{ value: ALL, label: t('eventsAdmin.mapAllSources') }, ...sources.map(s => ({ value: s, label: shortSource(s) || '—' }))]} />
        <Select<string> label={t('eventsAdmin.mapKind')} value={kind || ALL} onChange={v => set({ mkind: v })} options={[{ value: ALL, label: t('eventsAdmin.mapAllKinds') }, ...SUBSCRIBER_KINDS.map(k => ({ value: k, label: kindLabel(k, t) }))]} />
        <label className="inline-flex items-center gap-2 text-xs text-text">
          <input type="checkbox" checked={live} onChange={e => set({ mlive: e.target.checked ? '1' : '0' })} className="accent-primary" />
          {t('eventsAdmin.mapLive')}
        </label>
        <label className="inline-flex items-center gap-2 text-xs text-text">
          <input type="checkbox" checked={system} onChange={e => set({ msystem: e.target.checked ? '' : '0' })} className="accent-primary" />
          {t('eventsAdmin.mapShowSystem')}
        </label>
        {!narrow && <button type="button" className={`${BUTTON} ml-auto`} aria-pressed={view === 'list'} onClick={() => set({ mview: view === 'list' ? '' : 'list' })}>{view === 'list' ? t('eventsAdmin.mapShowDiagram') : t('eventsAdmin.mapShowList')}</button>}
      </div>
      {limited && <div role="status" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t('eventsAdmin.mapLimit', { types: data.data!.catalog.total, subscribers: data.data!.subscribers.total })}</div>}
      {incomplete && <div role="status" className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{t('eventsAdmin.mapIncomplete')}</div>}
      {hasSockets && copies > 1 && <div role="status" className="rounded-lg border border-info/30 bg-info/[0.06] px-3 py-2 text-xs text-info">{t('eventsAdmin.mapSocketsNote', { copies })}</div>}
      {data.loading && !data.data ? (
        <SkeletonTable rows={6} columns={3} />
      ) : !data.data ? (
        <ErrorState title={t('eventsAdmin.mapFailed')} error={data.error} onRetry={data.refetch} />
      ) : model.types.length === 0 && model.subscribers.length === 0 ? (
        <EmptyState message={catalog.length === 0 && subscribers.length === 0 ? t('eventsAdmin.catalogEmpty') : t('eventsAdmin.mapNoMatch')} />
      ) : asList ? (
        <MapList model={model} />
      ) : (
        <div className="overflow-x-auto"><MapDiagram model={model} width={width} /></div>
      )}
    </div>
  );
}
