import { niceScale } from '../charts/chartUtils';
import { numberFormat } from '../intlCache';
import { formatReportValue } from './formatReportValue';
import type { ReportChartOptions } from './types';

/** Series colors from the Console's theme tokens, so the chart follows the light/dark scheme (and the server's theme). */
export const SERIES_COLORS = [
  'var(--qcli-primary)',
  'var(--qcli-info)',
  'var(--qcli-success)',
  'var(--qcli-warning)',
  'var(--qcli-accent)',
  'var(--qcli-error)',
  'color-mix(in srgb, var(--qcli-info) 55%, var(--qcli-heading))',
  'color-mix(in srgb, var(--qcli-success) 55%, var(--qcli-heading))',
];

/** The color of the `index`-th series or slice; the server's "Other" is always the neutral one. */
export function seriesColor(index: number, label?: string): string {
  return label === 'Other' ? 'var(--qcli-subtle)' : SERIES_COLORS[index % SERIES_COLORS.length];
}

export interface Domain {
  min: number;
  max: number;
  ticks: number[];
}

/** The axis range for the values (always containing 0, as bars and areas need), with round ticks. */
export function axisDomain(lo: number, hi: number, integer: boolean): Domain {
  const pos = niceScale(Math.max(0, hi), integer);
  if (!(lo < 0)) return { min: 0, max: pos.max, ticks: pos.ticks };
  const neg = niceScale(-lo, integer);
  return { min: -neg.max, max: pos.max, ticks: [...neg.ticks.slice(1).reverse().map(t => -t), ...pos.ticks] };
}

/** Lowest and highest value drawn per category: stacked series add up (positives and negatives apart). */
export function extent(series: { values: (number | null)[] }[], stacked: boolean, count: number): { lo: number; hi: number } {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < count; i++) {
    let pos = 0;
    let neg = 0;
    for (const s of series) {
      const v = s.values[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      if (stacked) {
        if (v >= 0) pos += v;
        else neg += v;
      } else {
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
      }
    }
    if (stacked) {
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    }
  }
  return { lo, hi };
}

type Parts = { y: string; mo: string; d: string; h: string; mi: string; s: string };

/** One formatter per time zone; a zone the browser refuses is remembered as UTC, so it throws once, not per call. */
const zoneFormats = new Map<string, Intl.DateTimeFormat>();

function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let format = zoneFormats.get(timeZone);
  if (!format) {
    const options = (zone: string): Intl.DateTimeFormatOptions => ({ timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    try {
      format = new Intl.DateTimeFormat('en-US', options(timeZone));
    } catch {
      format = zoneFormat('UTC');
    }
    zoneFormats.set(timeZone, format);
  }
  return format;
}

/** `yyyy-MM-dd` style parts of an instant in a time zone (digits only, as the server's SVG labels them). */
function zonedParts(date: Date, timeZone: string): Parts {
  const parts = zoneFormat(timeZone).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00';
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') === '24' ? '00' : get('hour'), mi: get('minute'), s: get('second') };
}

interface AxisShape {
  subMinute: boolean;
  hourly: boolean;
  monthly: boolean;
  /** The one day (`yyyy|mm|dd`) all the dates lie on, or null when they span several (or there are none). */
  day: string | null;
}

/** What the whole axis looks like, worked out once per categories array and time zone (the array's identity is the key). */
const shapes = new WeakMap<object, Map<string, AxisShape>>();

function axisShape(all: (string | number)[], timeZone: string): AxisShape {
  let byZone = shapes.get(all);
  if (!byZone) {
    byZone = new Map();
    shapes.set(all, byZone);
  }
  let shape = byZone.get(timeZone);
  if (!shape) {
    const parts = all.map(c => new Date(c)).filter(d => !Number.isNaN(d.getTime())).map(d => zonedParts(d, timeZone));
    const subMinute = parts.some(p => p.s !== '00');
    const hourly = parts.some(p => p.h !== '00' || p.mi !== '00');
    const dayOf = (p: Parts) => `${p.y}|${p.mo}|${p.d}`;
    shape = {
      subMinute,
      hourly,
      monthly: !hourly && parts.every(p => p.d === '01'),
      day: parts.length > 0 && parts.every(p => dayOf(p) === dayOf(parts[0])) ? dayOf(parts[0]) : null,
    };
    byZone.set(timeZone, shape);
  }
  return shape;
}

/**
 * A category as an axis label: dates (ISO bucket starts) as the server's SVG writes them, in the run's time zone:
 * `yyyy-MM-dd`, `yyyy-MM` when every bucket starts a month (monthly or coarser), `MM-dd HH:mm` when any starts
 * within a day (hourly), `HH:mm:ss` when points lie less than a minute apart on one day (a live chart). Other categories (including the server's `Other` and `(empty)`) are shown as they are.
 */
export function categoryLabel(category: string | number, xType: 'category' | 'date' | 'number', all: (string | number)[], locale: string, timeZone = 'UTC'): string {
  if (xType === 'number' && typeof category === 'number') return numberFormat(locale, { maximumFractionDigits: 2 }).format(category);
  if (xType !== 'date') return String(category);
  const date = new Date(category);
  if (Number.isNaN(date.getTime())) return String(category);
  const { subMinute, hourly, monthly, day } = axisShape(all, timeZone);
  const p = zonedParts(date, timeZone);
  // `all` need not contain the category: then it must lie on the same day as all of them
  if (subMinute && day !== null && day === `${p.y}|${p.mo}|${p.d}`) return `${p.h}:${p.mi}:${p.s}`;
  return hourly ? `${p.mo}-${p.d} ${p.h}:${p.mi}` : monthly ? `${p.y}-${p.mo}` : `${p.y}-${p.mo}-${p.d}`;
}

/** A value of the left (`left`) or right axis as text. */
export function chartValue(value: number | null, axis: 'left' | 'right', options: ReportChartOptions, locale: string): string {
  if (value === null || value === undefined) return '—';
  const format = axis === 'right' ? options.y2Format : options.yFormat;
  const text = formatReportValue(value, { type: 'number', format, currency: options.currency }, locale);
  return options.percent && !format ? `${text}%` : text;
}

/** An axis tick: the same, compact (1.2K) for plain numbers. */
export function tickValue(value: number, axis: 'left' | 'right', options: ReportChartOptions, locale: string): string {
  const format = axis === 'right' ? options.y2Format : options.yFormat;
  if (format && format !== 'number') return chartValue(value, axis, options, locale);
  const text = numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  return options.percent ? `${text}%` : text;
}
