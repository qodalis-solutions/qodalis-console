import { describe, expect, it } from 'vitest';
import { CHART_ROWS, defaultChoice, numericColumns, toChartData } from './chart';

const columns = ['day', 'region', 'sales', 'big'];
const types = ['date', 'text', 'int4', 'int8'];
const rows = [
  ['2026-01-01', 'north', 10, '9007199254740993'],
  ['2026-01-02', 'south', 20.5, '5'],
  ['2026-01-03', 'north', null, 'n/a'],
];

describe('numericColumns and defaultChoice', () => {
  it('finds the columns that are numbers, or a numeric type with numbers in it', () => {
    expect(numericColumns({ columns, types, rows })).toEqual([2, 3]);
    expect(numericColumns({ columns: ['a'], types: [null], rows: [['1']] })).toEqual([]);
    expect(numericColumns({ columns: ['a'], types: ['int4'], rows: [[null], [null]] })).toEqual([]);
  });

  it('offers the first column that is not numeric as the category and the first numeric column as the value', () => {
    expect(defaultChoice({ columns, types, rows })).toEqual({ kind: 'bar', category: 0, values: [2] });
    expect(defaultChoice({ columns: ['n'], types: [null], rows: [[1], [2]] })).toEqual({ kind: 'bar', category: null, values: [0] });
    expect(defaultChoice({ columns: ['t'], types: [null], rows: [['x']] })).toBeUndefined();
    expect(defaultChoice({ columns: ['n'], types: [null], rows: [] })).toBeUndefined();
  });
});

describe('toChartData', () => {
  it('draws a bar chart with a date category as ISO text and a gap for a missing value', () => {
    const data = toChartData(columns, types, rows, { kind: 'bar', category: 0, values: [2] });
    expect(data).toMatchObject({ kind: 'bar', xType: 'date', categories: ['2026-01-01', '2026-01-02', '2026-01-03'] });
    expect(data.series).toEqual([{ key: 'c2', label: 'sales', values: [10, 20.5, null] }]);
  });

  it('draws one series per value column and skips values that are not numbers; bigint strings become numbers for drawing', () => {
    const data = toChartData(columns, types, rows, { kind: 'line', category: 1, values: [2, 3] });
    expect(data.kind).toBe('line');
    expect(data.xType).toBe('category');
    expect(data.categories).toEqual(['north', 'south', 'north']);
    expect(data.series.map(s => s.label)).toEqual(['sales', 'big']);
    expect(data.series[1].values).toEqual([Number('9007199254740993'), 5, null]);
  });

  it('uses the row number without a category column', () => {
    expect(toChartData(columns, types, rows, { kind: 'bar', category: null, values: [2] }).categories).toEqual([1, 2, 3]);
  });

  it('takes one value column for a donut and carries its total', () => {
    const data = toChartData(columns, types, rows, { kind: 'donut', category: 1, values: [2, 3] });
    expect(data.series).toHaveLength(1);
    expect(data.total).toBe(30.5);
  });

  it('draws the first 500 rows and says there were more', () => {
    const many = Array.from({ length: 600 }, (_, i) => [`r${i}`, i]);
    const data = toChartData(['k', 'v'], [null, null], many, { kind: 'bar', category: 0, values: [1] });
    expect(data.categories).toHaveLength(CHART_ROWS);
    expect(data.truncated).toBe(true);
    expect(toChartData(['k', 'v'], [null, null], many.slice(0, 500), { kind: 'bar', category: 0, values: [1] }).truncated).toBeUndefined();
  });
});
