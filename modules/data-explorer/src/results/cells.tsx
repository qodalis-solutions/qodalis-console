import type { ReactNode } from 'react';
import { Badge, formatBytes, type DataGridColumn } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { ISO_DATE, MASKED_VALUE, PLAIN_NUMBER, binarySize, isDateType, isNumericType } from './gridModel';

/** What `renderCell` needs from the language: the NULL text, number and date formatting and the two small labels. */
export interface CellFormat {
  nullText: string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate?: (value: string, options?: Intl.DateTimeFormatOptions) => string;
  /** The title of a masked value. */
  maskedTitle?: string;
  /** The badge next to the size of bytes. */
  binaryBadge?: string;
}

/** Longest text a cell shows before it is cut (the record view shows the whole value, the title keeps up to `TITLE_LENGTH`). */
export const CELL_TEXT_LENGTH = 200;
const TITLE_LENGTH = 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function compactJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function text(value: string, full = value): ReactNode {
  const cut = value.length > CELL_TEXT_LENGTH ? `${value.slice(0, CELL_TEXT_LENGTH)}…` : value;
  return <span title={full.length > TITLE_LENGTH ? full.slice(0, TITLE_LENGTH) : full}>{cut}</span>;
}

/**
 * A cell by its column's type when there is one, else by its value: null dimmed as NULL; numbers (and bigint and decimal
 * strings) right-aligned as written; booleans as text; dates in the reader's format with the raw value in the title;
 * `{ $binary, size }` as its size with a "binary" badge; objects and arrays as one line of JSON; long text cut with the
 * full value in the title; a masked value dimmed.
 */
export function renderCell(value: unknown, column: DataGridColumn, format: CellFormat): ReactNode {
  if (value === null || value === undefined) return <span className="text-subtle italic">{format.nullText}</span>;
  if (typeof value === 'number') return <span className="block text-right tabular-nums">{String(value)}</span>;
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') {
    if (value === MASKED_VALUE) return <span className="text-subtle" title={format.maskedTitle ?? 'Masked by the source'}>{value}</span>;
    if (isNumericType(column.type) && PLAIN_NUMBER.test(value.trim())) return <span className="block text-right tabular-nums">{value}</span>;
    if (format.formatDate && isDateType(column.type) && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value))) {
      const shown = DATE_ONLY.test(value) ? format.formatDate(value, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : format.formatDate(value);
      return <span className="tabular-nums" title={value}>{shown}</span>;
    }
    return text(value);
  }
  const size = binarySize(value);
  if (size !== undefined) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-muted tabular-nums">{formatBytes(size, format.formatNumber)}</span>
        <Badge variant="neutral">{format.binaryBadge ?? 'binary'}</Badge>
      </span>
    );
  }
  return <span className="font-mono text-xs">{text(compactJson(value))}</span>;
}

/** `renderCell` bound to the Console's language, in the shape `DataGrid` takes. */
export function useCellRenderer(): (value: unknown, column: DataGridColumn) => ReactNode {
  const { t, formatNumber, formatDate } = useI18n();
  const format: CellFormat = {
    nullText: t('tree.nullValue'),
    formatNumber,
    formatDate,
    maskedTitle: t('results.masked'),
    binaryBadge: t('results.binary'),
  };
  return (value, column) => renderCell(value, column, format);
}
