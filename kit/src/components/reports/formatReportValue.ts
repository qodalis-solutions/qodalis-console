import { dateFormat, numberFormat } from '../intlCache';
import { formatBytes, shortDuration } from '../../format';
import type { ReportColumn } from './types';

type Formatted = Pick<ReportColumn, 'type' | 'format' | 'decimals' | 'currency' | 'currencyColumn'>;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const INTEGER_TEXT = /^-?\d+$/;

function defaultFormat(type: ReportColumn['type']): ReportColumn['format'] | undefined {
  return type === 'number' || type === 'integer' ? 'number' : type === 'date' ? 'date' : type === 'datetime' ? 'datetime' : type === 'duration' ? 'duration' : undefined;
}

/** A number, or an integer text too big for a double (the wire sends those as strings: Intl formats them exactly). */
function numeric(value: unknown): number | string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    if (INTEGER_TEXT.test(value.trim()) && !Number.isSafeInteger(Number(value))) return value.trim();
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * A cell or axis value as text in the reader's language: numbers with the column's decimals, currencies (the column's
 * `currency`, or the value of its `currencyColumn` in `row`), percents (already percentages: 25 is 25 %), dates, durations
 * (milliseconds) and sizes (bytes). Empty values are `—`; what the format cannot read is shown as it is.
 */
export function formatReportValue(value: unknown, column: Formatted, locale: string, row?: Record<string, unknown>): string {
  if (value === null || value === undefined) return '—';
  const format = column.format ?? defaultFormat(column.type);
  const nf = (options: Intl.NumberFormatOptions) => numberFormat(locale, options);
  const decimals = column.decimals;
  switch (format) {
    case 'number': {
      const n = numeric(value);
      if (n === null) return String(value);
      const fraction = decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : { maximumFractionDigits: column.type === 'integer' ? 0 : 2 };
      return nf(fraction).format(n as number);
    }
    case 'currency': {
      const n = numeric(value);
      if (n === null) return String(value);
      const code = column.currency ?? (column.currencyColumn && row ? String(row[column.currencyColumn] ?? '') : '');
      const fraction = decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : {};
      return /^[A-Za-z]{3}$/.test(code)
        ? nf({ style: 'currency', currency: code.toUpperCase(), ...fraction }).format(n as number)
        : nf({ maximumFractionDigits: decimals ?? 2, minimumFractionDigits: decimals }).format(n as number) + (code ? ` ${code}` : '');
    }
    case 'percent': {
      const n = numeric(value);
      if (n === null) return String(value);
      // Already a percentage (25 is 25 %)
      return nf({ style: 'percent', minimumFractionDigits: decimals ?? 0, maximumFractionDigits: decimals ?? 1 }).format(Number(n) / 100);
    }
    case 'date': {
      const date = toDate(value);
      if (!date) return String(value);
      // A date without a time is a calendar day: it must not move with the reader's time zone
      return dateFormat(locale, { dateStyle: 'medium', ...(typeof value === 'string' && DATE_ONLY.test(value) ? { timeZone: 'UTC' } : {}) }).format(date);
    }
    case 'datetime': {
      const date = toDate(value);
      return date ? dateFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date) : String(value);
    }
    case 'duration': {
      const n = numeric(value);
      return typeof n === 'number' ? shortDuration(n) : String(value);
    }
    case 'bytes': {
      const n = numeric(value);
      return typeof n === 'number' ? formatBytes(n, (v, o) => nf(o ?? {}).format(v)) : String(value);
    }
    default:
      return String(value);
  }
}

/** The header text of a column: its label, else its key. */
export const columnLabel = (column: Pick<ReportColumn, 'key' | 'label'>) => column.label ?? column.key;
