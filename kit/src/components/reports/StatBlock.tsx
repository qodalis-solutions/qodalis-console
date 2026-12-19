import { useKitLocale, useKitText } from '../../i18n/text';
import { formatReportValue } from './formatReportValue';
import type { ReportColumn, ReportFormat } from './types';

interface Props {
  label: string;
  value: number | null;
  /** Value of the previous period. */
  previous?: number | null;
  /** Change against it, as a fraction (0.125 is +12.5%). */
  change?: number | null;
  /** Points of a small trend line. */
  sparkline?: number[];
  format?: ReportFormat;
  decimals?: number;
  currency?: string;
  /** Without it a rise is good (green) and a fall bad (red); `down` turns that around (failures, costs). */
  goodWhen?: 'up' | 'down';
}

const WIDTH = 96;
const HEIGHT = 28;

/** The trend as a polyline in a small box (flat when every point is the same). */
export function sparklinePath(points: number[]): string {
  if (points.length === 0) return '';
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(points.length === 1 ? WIDTH / 2 : (i / (points.length - 1)) * WIDTH).toFixed(1)},${(HEIGHT - 2 - ((p - min) / span) * (HEIGHT - 4)).toFixed(1)}`)
    .join('');
}

/** A report's stat block: the value, its label, the change against the previous period (green up, red down) and a sparkline. */
export default function StatBlock({ label, value, previous, change, sparkline, format, decimals, currency, goodWhen = 'up' }: Props) {
  const { t, formatNumber } = useKitText();
  const locale = useKitLocale();
  const column: Pick<ReportColumn, 'type' | 'format' | 'decimals' | 'currency'> = { type: 'number', format, decimals, currency };
  const direction = typeof change === 'number' ? (change > 0 ? 'up' : change < 0 ? 'down' : 'flat') : null;
  const tone = direction === null || direction === 'flat' ? 'text-muted' : direction === goodWhen ? 'text-success' : 'text-error';
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs text-muted truncate">{label}</div>
        <div data-testid="stat-value" className="text-2xl font-semibold text-heading tabular-nums">{formatReportValue(value, column, locale)}</div>
        {direction !== null && typeof change === 'number' && (
          <div data-testid="stat-change" data-direction={direction} className={`text-xs tabular-nums ${tone}`}>
            <span aria-hidden>{direction === 'up' ? '▲' : direction === 'down' ? '▼' : '■'} </span>
            {`${change > 0 ? '+' : ''}${formatNumber(Math.round(change * 1000) / 10)}%`}
            <span className="text-subtle">
              {' '}
              {t('reportVsPrevious')}
              {previous !== undefined && previous !== null ? ` (${formatReportValue(previous, column, locale)})` : ''}
            </span>
          </div>
        )}
      </div>
      {sparkline && sparkline.length > 1 && (
        <svg width={WIDTH} height={HEIGHT} role="img" aria-label={label} data-testid="sparkline" className="shrink-0 text-primary">
          <path d={sparklinePath(sparkline)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
}
