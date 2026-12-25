import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Chart, SkeletonChartCard, type ReportChartData, type ReportChartOptions } from '@qodalis/console-kit';
import { useI18n } from '../../../i18n';
import { RANGES, REFRESH_CHOICES, hasActivity, seriesColorOf, type RangeId, type RefreshSeconds } from './model';

export const CARD = 'bg-surface border border-border rounded-xl';
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A card with a title, controls at its right and content that never grows wider than the card. */
export function Panel({ title, actions, children, className = '' }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`${CARD} p-4 min-w-0 space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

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

/** One number: a label, the value and a line of context; a link when `to` is set. */
export function Tile({ label, value, hint, tone, to, title }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'error' | 'warning'; to?: string; title?: string }) {
  const color = tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-heading';
  const body = (
    <>
      <div className="text-xs text-muted truncate">{label}</div>
      <div data-testid="tile-value" className={`text-2xl font-semibold tabular-nums truncate ${color}`} title={title}>{value}</div>
      {hint !== undefined && <div className="text-[11px] text-subtle truncate">{hint}</div>}
    </>
  );
  const cls = `${CARD} p-3 min-w-0 block`;
  return to ? <Link to={to} className={`${cls} hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>{body}</Link> : <div className={cls}>{body}</div>;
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

/** Calls `fn` every `seconds` while the browser tab is visible (0: never), and once more when it becomes visible again. */
export function usePoll(fn: () => void, seconds: number, enabled = true): void {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled || seconds <= 0) return;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const timer = setInterval(() => { if (visible()) ref.current(); }, seconds * 1000);
    const onVisible = () => { if (visible()) ref.current(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [seconds, enabled]);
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
  const tab = ['live', 'history', 'catalog', 'map', 'delivery', 'connections', 'overview'].includes(from) ? from : 'overview';
  const labels: Record<string, string> = { overview: t('eventsAdmin.tabOverview'), live: t('eventsAdmin.tabLive'), history: t('eventsAdmin.tabHistory'), catalog: t('eventsAdmin.tabCatalog'), map: t('eventsAdmin.tabMap'), delivery: t('eventsAdmin.tabDelivery'), connections: t('eventsAdmin.tabConnections') };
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
