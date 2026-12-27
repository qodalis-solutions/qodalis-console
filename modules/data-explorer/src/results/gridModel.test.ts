import { describe, expect, it } from 'vitest';
import { autoColumnWidths, columnIndexOf, columnKey, filterRows, isDateType, isNumericType, modelOf, plainText, sortRows, toGrid } from './gridModel';

describe('modelOf', () => {
  it('keeps two columns named id as two columns, by position', () => {
    const model = modelOf({ columns: ['id', 'id'], columnTypes: ['int4', 'int8'], rows: [[1, 2], [3, 4]] });
    expect(model.columns).toEqual(['id', 'id']);
    expect(model.types).toEqual(['int4', 'int8']);
    expect(model.rows).toEqual([[1, 2], [3, 4]]);
  });

  it('makes the columns of document rows the union of their keys in first-seen order', () => {
    const model = modelOf({ columns: null, rows: [{ _id: 1, name: 'a' }, { _id: 2, tags: ['x'], name: 'b' }, { extra: true }] });
    expect(model.columns).toEqual(['_id', 'name', 'tags', 'extra']);
    expect(model.rows[0]).toEqual([1, 'a', undefined, undefined]);
    expect(model.rows[1]).toEqual([2, 'b', ['x'], undefined]);
    expect(model.rows[2]).toEqual([undefined, undefined, undefined, true]);
  });

  it('reads object rows by column name when columns are given', () => {
    expect(modelOf({ columns: ['a', 'b'], rows: [{ b: 2, a: 1 }] }).rows).toEqual([[1, 2]]);
  });

  it('turns a row that is a single value into a value column', () => {
    const model = modelOf({ columns: null, rows: ['x', 'y'] });
    expect(model.columns).toEqual(['value']);
    expect(model.rows).toEqual([['x'], ['y']]);
  });

  it('names the columns of array rows without columns 1, 2, ...', () => {
    expect(modelOf({ columns: null, rows: [['a', 'b']] }).columns).toEqual(['1', '2']);
  });

  it('is empty without a result', () => {
    expect(modelOf(undefined)).toEqual({ columns: [], types: [], rows: [] });
  });
});

describe('types', () => {
  it('knows numeric and date types', () => {
    for (const type of ['int4', 'int8', 'bigint', 'integer', 'decimal(10,2)', 'numeric', 'float8', 'double precision', 'number', 'tinyint(1)', 'money']) expect(isNumericType(type), type).toBe(true);
    for (const type of ['text', 'varchar', 'interval', 'point', 'string', 'boolean', null, undefined]) expect(isNumericType(type), String(type)).toBe(false);
    for (const type of ['date', 'timestamp', 'datetime2', 'timestamptz', 'time']) expect(isDateType(type), type).toBe(true);
    expect(isDateType('text')).toBe(false);
  });
});

describe('sortRows', () => {
  const column = (rows: unknown[][]) => rows.map(r => r[0]);

  it('sorts numbers numerically, not as text', () => {
    const rows = [[10], [9], [100], [-5]];
    expect(column(sortRows(rows, 0, 'asc'))).toEqual([-5, 9, 10, 100]);
    expect(column(sortRows(rows, 0, 'desc'))).toEqual([100, 10, 9, -5]);
  });

  it('sorts bigint and decimal strings by their digits, never through Number', () => {
    const big = '9007199254740993';
    const bigger = '9007199254740995';
    const rows = [[bigger], ['12'], [big], ['9007199254740992'], ['-9007199254740993']];
    expect(column(sortRows(rows, 0, 'asc', 'int8'))).toEqual(['-9007199254740993', '12', '9007199254740992', big, bigger]);
    expect(column(sortRows(rows, 0, 'desc', 'int8'))).toEqual([bigger, big, '9007199254740992', '12', '-9007199254740993']);
    const decimals = [['1.10'], ['1.9'], ['10.5'], ['-0.5'], ['1.100000000000000000001']];
    expect(column(sortRows(decimals, 0, 'asc', 'decimal'))).toEqual(['-0.5', '1.10', '1.100000000000000000001', '1.9', '10.5']);
  });

  it('puts null last in both directions', () => {
    const rows = [[null], [2], [undefined], [1]];
    expect(column(sortRows(rows, 0, 'asc'))).toEqual([1, 2, null, undefined]);
    expect(column(sortRows(rows, 0, 'desc'))).toEqual([2, 1, null, undefined]);
  });

  it('sorts dates by time', () => {
    const rows = [['2026-03-01T00:00:00Z'], ['2025-12-31T23:59:59Z'], ['2026-01-15T12:00:00+02:00']];
    expect(column(sortRows(rows, 0, 'asc', 'timestamptz'))).toEqual(['2025-12-31T23:59:59Z', '2026-01-15T12:00:00+02:00', '2026-03-01T00:00:00Z']);
  });

  it('sorts anything else by locale, keeps equal rows in order and leaves its input alone', () => {
    const rows = [['b', 1], ['a', 2], ['b', 3], ['a', 4]];
    const sorted = sortRows(rows, 0, 'asc');
    expect(sorted.map(r => r[1])).toEqual([2, 4, 1, 3]);
    expect(sortRows(rows, 0, 'desc').map(r => r[1])).toEqual([1, 3, 2, 4]);
    expect(rows.map(r => r[1])).toEqual([1, 2, 3, 4]);
  });

  it('sorts each of two columns with the same name on its own', () => {
    const rows = [[1, 30], [2, 20], [3, 10]];
    expect(sortRows(rows, 0, 'desc').map(r => r[0])).toEqual([3, 2, 1]);
    expect(sortRows(rows, 1, 'asc').map(r => r[0])).toEqual([3, 2, 1]);
    expect(sortRows(rows, 1, 'desc').map(r => r[0])).toEqual([1, 2, 3]);
  });
});

describe('filterRows', () => {
  const rows = [['Alice', 1], ['bob', null], ['Carol', { tag: 'ALPHA' }]];

  it('matches a substring of any cell, ignoring case', () => {
    expect(filterRows(rows, 'ALI')).toEqual([rows[0]]);
    expect(filterRows(rows, 'alpha')).toEqual([rows[2]]);
  });

  it('reads the displayed text: NULL and numbers', () => {
    expect(filterRows(rows, 'null')).toEqual([rows[1]]);
    expect(filterRows(rows, '1')).toEqual([rows[0]]);
  });

  it('gives every row for an empty filter, the same array', () => {
    expect(filterRows(rows, '  ')).toBe(rows);
  });
});

describe('helpers', () => {
  it('writes cells as text', () => {
    expect(plainText(null)).toBe('NULL');
    expect(plainText({ $binary: 'AA', size: 3 })).toBe('3 B');
    expect(plainText({ a: 1 })).toBe('{"a":1}');
    expect(plainText(false)).toBe('false');
  });

  it('keys columns by position', () => {
    expect(columnKey(3)).toBe('c3');
    expect(columnIndexOf('c3')).toBe(3);
    expect(columnIndexOf('#')).toBe(-1);
  });
});

describe('toGrid', () => {
  it('keys columns by position so two columns named id stay two', () => {
    const grid = toGrid({ columns: ['id', 'id'], rows: [[1, 2]] });
    expect(grid.columns.map(c => [c.key, c.label])).toEqual([['c0', 'id'], ['c1', 'id']]);
    expect(grid.rows).toEqual([[1, 2]]);
  });

  it('reads object rows by column name, or by their keys without columns', () => {
    expect(toGrid({ columns: ['a', 'b'], rows: [{ b: 2, a: 1 }] }).rows).toEqual([[1, 2]]);
    const keyed = toGrid({ columns: null, rows: [{ a: 1 }, { b: 2 }] });
    expect(keyed.columns.map(c => c.label)).toEqual(['a', 'b']);
    expect(keyed.rows).toEqual([[1, undefined], [undefined, 2]]);
  });

  it('names the columns of array rows without columns by position', () => {
    expect(toGrid({ columns: null, rows: [['x', 'y']] }).columns.map(c => c.label)).toEqual(['1', '2']);
  });

  it('carries column types and right-aligns columns of numbers only', () => {
    const grid = toGrid({ columns: ['n', 'm', 't'], columnTypes: ['integer', null, 'text'], rows: [[1, 2, 'a'], [null, '3', 'b']] });
    expect(grid.columns.map(c => c.type)).toEqual(['integer', undefined, 'text']);
    expect(grid.columns.map(c => c.align)).toEqual(['right', undefined, undefined]);
  });

  it('right-aligns the columns of a numeric type, also when their values are text', () => {
    const grid = toGrid({ columns: ['n', 't'], columnTypes: ['int8', 'text'], rows: [['9007199254740993', 'x']] });
    expect(grid.columns.map(c => c.align)).toEqual(['right', undefined]);
  });

  it('is empty without a result', () => {
    expect(toGrid(undefined)).toEqual({ columns: [], rows: [] });
  });
});

describe('sortRows with masked values and bytes', () => {
  const MASK = '***';
  it('puts masked values with the nulls (last in both directions) instead of ordering them by text', () => {
    const rows = [[10], [MASK], [9], [null], [100], [MASK]];
    expect(sortRows(rows, 0, 'asc', 'int4').map(r => r[0])).toEqual([9, 10, 100, MASK, null, MASK]);
    expect(sortRows(rows, 0, 'desc', 'int4').map(r => r[0]).slice(0, 3)).toEqual([100, 10, 9]);
    expect(sortRows(rows, 0, 'desc', 'int4').slice(3).map(r => r[0])).toEqual([MASK, null, MASK]);
  });
  it('sorts bytes by their size, not by the text "N B"', () => {
    const rows = [[{ $binary: 'AA==', size: 10 }], [{ $binary: 'AA==', size: 9 }], [{ $binary: 'AA==', size: 100 }]];
    expect(sortRows(rows, 0, 'asc').map(r => (r[0] as { size: number }).size)).toEqual([9, 10, 100]);
    expect(sortRows(rows, 0, 'desc').map(r => (r[0] as { size: number }).size)).toEqual([100, 10, 9]);
  });
});

describe('autoColumnWidths', () => {
  it('fits the header and the first rows, shows a date in full and cuts a long text at 320', () => {
    const model = modelOf({ columns: ['n', 'created_at', 'long'], columnTypes: ['int4', 'timestamptz', 'text'], rows: [[1, '2026-12-26T19:57:36.000Z', 'x'.repeat(500)]] });
    const w = autoColumnWidths(model);
    expect(w.c0).toBe(96);
    expect(w.c1).toBeGreaterThanOrEqual(200);
    expect(w.c2).toBe(320);
  });
});
