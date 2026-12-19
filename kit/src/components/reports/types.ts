/** Wire types of the Reports plugin's runs (contract: web-cli docs/superpowers/specs/2026-12-19-reports-plugin-design.md, sections 3, 5 and 7). */

export type ReportBucket = 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year';
export type ReportFormat = 'number' | 'currency' | 'percent' | 'date' | 'datetime' | 'duration' | 'badge' | 'link' | 'bytes';
export type ReportColumnType = 'string' | 'number' | 'integer' | 'boolean' | 'date' | 'datetime' | 'duration';

export interface ReportColumn {
  key: string;
  label?: string;
  type: ReportColumnType;
  format?: ReportFormat;
  decimals?: number;
  currency?: string;
  currencyColumn?: string;
  /** Kept for charts, not shown in tables. */
  hidden?: boolean;
}

export type ReportChartKind = 'line' | 'area' | 'bar' | 'donut' | 'scatter' | 'combo';

export interface ReportChartSeries {
  key: string;
  label: string;
  values: (number | null)[];
  kind?: 'bar' | 'line';
  axis?: 'left' | 'right';
}

/** What the server computed for a chart block (bucketing, aggregation, split, top-N, percent). */
export interface ReportChartData {
  kind: ReportChartKind;
  /** x values in order; dates as ISO bucket starts. */
  categories: (string | number)[];
  xType: 'category' | 'date' | 'number';
  series: ReportChartSeries[];
  /** Donut. */
  total?: number;
  truncated?: boolean;
}

/** The drawing options of a chart block (the definition's `ReportChart` fields the data does not carry). */
export interface ReportChartOptions {
  stacked?: boolean;
  horizontal?: boolean;
  percent?: boolean;
  yFormat?: ReportFormat;
  y2Format?: ReportFormat;
  /** ISO 4217 code for `currency` formats. */
  currency?: string;
}
