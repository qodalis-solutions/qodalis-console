import type { ReportChartData } from '@qodalis/console-kit';
import { ISO_DATE, PLAIN_NUMBER, isDateType, isNumericType, type RowsModel } from './gridModel';

/** How many loaded rows a chart draws. */
export const CHART_ROWS = 500;

export type ChartKind = 'bar' | 'line' | 'donut';
export const CHART_KINDS: readonly ChartKind[] = ['bar', 'line', 'donut'];

/** What the chart tab draws: the kind, the category column (`null`: the row number) and the value columns, by position. */
export interface ChartChoice {
  kind: ChartKind;
  category: number | null;
  values: number[];
}

/** A cell as a number for drawing: numbers, and numbers written in full (bigint, decimal); anything else is skipped. */
function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && PLAIN_NUMBER.test(value.trim())) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** The columns a chart can plot: numbers, or a numeric type whose values are numbers; at least one value to draw. */
export function numericColumns(model: Pick<RowsModel, 'columns' | 'types' | 'rows'>): number[] {
  const out: number[] = [];
  model.columns.forEach((_, i) => {
    const values = model.rows.map(r => r[i]).filter(v => v !== null && v !== undefined);
    if (values.length === 0) return;
    const numeric = isNumericType(model.types[i])
      ? values.some(v => numberOf(v) !== null)
      : values.every(v => typeof v === 'number');
    if (numeric) out.push(i);
  });
  return out;
}

/** The first choice the tab offers: a bar chart of the first numeric column by the first other column (else by row number). */
export function defaultChoice(model: Pick<RowsModel, 'columns' | 'types' | 'rows'>): ChartChoice | undefined {
  const numeric = numericColumns(model);
  if (numeric.length === 0 || model.rows.length === 0) return undefined;
  const category = model.columns.findIndex((_, i) => !numeric.includes(i));
  const values = numeric.find(i => i !== category) ?? numeric[0];
  return { kind: 'bar', category: category < 0 ? null : category, values: [values] };
}

/**
 * The kit chart's data for the first 500 loaded rows: categories from the category column (dates as ISO text when it
 * is a date column, else text; the row number without one), one series per value column. Values that are not numbers
 * are skipped (a gap); numbers written as text (bigint, decimal) are converted for drawing only. A donut takes the
 * first value column and carries its total.
 */
export function toChartData(
  columns: readonly string[], columnTypes: readonly (string | null)[], rows: readonly (readonly unknown[])[], choice: ChartChoice,
): ReportChartData {
  const used = rows.slice(0, CHART_ROWS);
  const donut = choice.kind === 'donut';
  const valueColumns = donut ? choice.values.slice(0, 1) : choice.values;
  const category = choice.category;
  const raw = category === null ? [] : used.map(r => r[category]);
  const dates = category !== null
    && isDateType(columnTypes[category])
    && raw.some(v => typeof v === 'string')
    && raw.every(v => v === null || v === undefined || (typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))));
  const categories: (string | number)[] = category === null
    ? used.map((_, i) => i + 1)
    : raw.map(v => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)));
  const series = valueColumns.map(i => ({
    key: `c${i}`,
    label: columns[i] ?? String(i + 1),
    values: used.map(r => numberOf(r[i])),
  }));
  const data: ReportChartData = { kind: choice.kind, categories, xType: dates ? 'date' : 'category', series };
  if (donut) data.total = (series[0]?.values ?? []).reduce<number>((sum, v) => sum + (v ?? 0), 0);
  if (rows.length > CHART_ROWS) data.truncated = true;
  return data;
}

/** The choice as the result set allows it: columns that are gone, or no longer numeric, are replaced by the defaults. */
export function validChoice(choice: ChartChoice | undefined, model: Pick<RowsModel, 'columns' | 'types' | 'rows'>): ChartChoice | undefined {
  const numeric = numericColumns(model);
  const fallback = defaultChoice(model);
  if (!choice || !fallback) return fallback;
  const category = choice.category === null || choice.category < model.columns.length ? choice.category : fallback.category;
  const values = choice.values.filter(i => numeric.includes(i));
  return { kind: choice.kind, category, values: values.length > 0 ? values : fallback.values };
}
