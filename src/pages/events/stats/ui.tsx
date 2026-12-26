import { Link } from 'react-router';
import { CARD_CLASS, Chart, Panel, SkeletonChartCard, Tile as KitTile, type ReportChartData, type ReportChartOptions, type TileLinkProps, type TileProps } from '@qodalis/console-kit';
import { useI18n } from '../../../i18n';
import { RANGES, REFRESH_CHOICES, hasActivity, seriesColorOf, type RangeId, type RefreshSeconds } from './model';

export const CARD = CARD_CLASS;
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export { Panel };

/** A few buttons of which one is on (a segmented control): the range, the refresh. */
export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ id: T; label: string }>; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
      {options.map(option => (
        <button
          key={String(option.id)}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`px-2.5 py-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${value === option.id ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The kit's tile, linking with the router's `Link`. */
const RouterLink = (props: TileLinkProps) => <Link {...props} />;
export function Tile(props: Omit<TileProps, 'link'>) {
  return <KitTile {...props} link={RouterLink} />;
}

/** The range of the charts (10 minutes, an hour, 24 hours). */
export function RangeControl({ value, onChange }: { value: RangeId; onChange: (id: RangeId) => void }) {
  const { t } = useI18n();
  return <Segmented label={t('eventsStats.range')} value={value} options={RANGES.map(r => ({ id: r.id, label: t(`eventsStats.range.${r.id}`) }))} onChange={onChange} />;
}

/** "Refresh every 5 s / 10 s / 30 s / off". */
export function RefreshControl({ value, onChange }: { value: RefreshSeconds; onChange: (seconds: RefreshSeconds) => void }) {
  const { t } = useI18n();
  return <Segmented<number> label={t('eventsStats.refresh')} value={value} options={REFRESH_CHOICES.map(s => ({ id: s, label: s === 0 ? t('eventsStats.refreshOff') : t('eventsStats.refreshEvery', { seconds: s }) }))} onChange={s => onChange(s as RefreshSeconds)} />;
}

/** A chart of the numbers, or what takes its place: a skeleton while loading, or a line saying nothing happened. */
export function StatsChart({ title, data, loading, empty, height = 180, stacked }: { title: string; data: ReportChartData | null; loading?: boolean; empty: string; height?: number; stacked?: boolean }) {
  const options: ReportChartOptions = { yFormat: 'number', stacked };
  return (
    <Panel title={title}>
      {loading && !data ? (
        <SkeletonChartCard height={height} label={title} />
      ) : data && hasActivity(data) ? (
        <Chart data={data} options={options} height={height} ariaLabel={title} timeZone={TIME_ZONE} colorOf={seriesColorOf} />
      ) : (
        <p className="text-xs text-muted py-6 text-center">{empty}</p>
      )}
    </Panel>
  );
}

/** "Events › Map › name": the way back to the Events tab the person came from. */
export function Breadcrumb({ from, current }: { from: string; current: string }) {
  const { t } = useI18n();
  const tab = ['live', 'history', 'catalog', 'map', 'queues', 'delivery', 'connections', 'overview'].includes(from) ? (from === 'delivery' ? 'queues' : from) : 'overview';
  const labels: Record<string, string> = { overview: t('eventsAdmin.tabOverview'), live: t('eventsAdmin.tabLive'), history: t('eventsAdmin.tabHistory'), catalog: t('eventsAdmin.tabCatalog'), map: t('eventsAdmin.tabMap'), queues: t('eventsQueues.tabQueues'), connections: t('eventsAdmin.tabConnections') };
  const link = 'text-accent hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
  return (
    <nav aria-label={t('eventsStats.breadcrumb')} className="text-xs text-subtle">
      <ol className="flex flex-wrap items-center gap-1.5 min-w-0">
        <li><Link to="/events" className={link}>{t('nav.events')}</Link></li>
        <li aria-hidden>/</li>
        <li><Link to={tab === 'overview' ? '/events' : `/events?tab=${tab}`} className={link}>{labels[tab]}</Link></li>
        <li aria-hidden>/</li>
        <li aria-current="page" className="truncate text-muted font-mono">{current}</li>
      </ol>
    </nav>
  );
}
