// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildParameters, guessParameterType, loadParameters, parameterProblems, queryParameterNames, saveParameters, typedParameterValue, withDetectedNames, type ParameterRow,
} from './parameters';

describe('queryParameterNames', () => {
  it('finds @names once, in order', () => {
    expect(queryParameterNames('SELECT * FROM t WHERE a = @from AND b < @to OR c = @from')).toEqual(['from', 'to']);
  });
  it('leaves @@variables, literals, quoted names and comments alone', () => {
    expect(queryParameterNames("SELECT @@VERSION, '@no', \"@no\", [@no], `@no` -- @no\n/* @no */ WHERE a = @yes")).toEqual(['yes']);
  });
  it('handles an unterminated literal', () => {
    expect(queryParameterNames("SELECT 'abc @x")).toEqual([]);
  });
});

const row = (type: ParameterRow['type'], value = '', extra: Partial<ParameterRow> = {}): ParameterRow => ({ name: 'p', type, value, ...extra });
const sent = (r: ParameterRow) => {
  const typed = typedParameterValue(r);
  return typed.ok ? typed.value : typed.problem;
};

describe('typedParameterValue', () => {
  it('sends text as it is, even when it looks like something else', () => {
    expect(sent(row('text', '42'))).toBe('42');
    expect(sent(row('text', 'true'))).toBe('true');
    expect(sent(row('text', ''))).toBe('');
  });
  it('numbers', () => {
    expect(sent(row('number', '-1.5'))).toBe(-1.5);
    expect(sent(row('number', '1e3'))).toBe(1000);
    expect(sent(row('number', '12abc'))).toBe('errNumber');
    expect(sent(row('number', ''))).toBe('errRequired');
  });
  it('integers reject decimals', () => {
    expect(sent(row('integer', '42'))).toBe(42);
    expect(sent(row('integer', '1.5'))).toBe('errInteger');
    expect(sent(row('integer', '9007199254740993'))).toBe('errInteger');
  });
  it('booleans', () => {
    expect(sent(row('boolean', 'true'))).toBe(true);
    expect(sent(row('boolean', 'false'))).toBe(false);
  });
  it('dates stay YYYY-MM-DD', () => {
    expect(sent(row('date', '2026-01-31'))).toBe('2026-01-31');
    expect(sent(row('date', '2026-02-31'))).toBe('errDate');
    expect(sent(row('date', ''))).toBe('errRequired');
  });
  it('a local date and time becomes an ISO instant in UTC', () => {
    expect(sent(row('datetime', '2026-01-31T23:00'))).toBe(new Date(2026, 0, 31, 23, 0).toISOString());
    expect(sent(row('datetime', '2026-01-31T23:00:15'))).toBe(new Date(2026, 0, 31, 23, 0, 15).toISOString());
    expect(String(sent(row('datetime', '2026-01-31T23:00')))).toMatch(/^2026-0[12]-\d\dT\d\d:00:00\.000Z$/);
    expect(sent(row('datetime', 'nope'))).toBe('errDateTime');
    expect(sent(row('datetime', ''))).toBe('errRequired');
  });
  it('lists hold typed items', () => {
    expect(sent(row('list', '', { items: ['1', '2.5'], itemType: 'number' }))).toEqual([1, 2.5]);
    expect(sent(row('list', '', { items: ['1', '2'], itemType: 'integer' }))).toEqual([1, 2]);
    expect(sent(row('list', '', { items: ['a', '1'], itemType: 'text' }))).toEqual(['a', '1']);
    expect(sent(row('list', '', { items: ['2026-01-01'], itemType: 'date' }))).toEqual(['2026-01-01']);
    expect(sent(row('list', '', { items: [], itemType: 'text' }))).toEqual([]);
    expect(typedParameterValue(row('list', '', { items: ['1', 'x'], itemType: 'integer' }))).toEqual({ ok: false, problem: 'errItem', item: 'x' });
  });
  it('null', () => expect(sent(row('null'))).toBeNull());
});

describe('guessParameterType', () => {
  it.each([
    ['created_at', 'datetime'], ['start_date', 'datetime'], ['from', 'datetime'], ['to', 'datetime'], ['since', 'datetime'], ['until', 'datetime'],
    ['user_id', 'integer'], ['limit', 'integer'], ['count', 'integer'],
    ['is_active', 'boolean'], ['has_items', 'boolean'],
    ['name', 'text'], ['status', 'text'],
  ])('%s is %s', (name, type) => expect(guessParameterType(name)).toBe(type));
});

describe('buildParameters', () => {
  it('types each value and skips rows without a name', () => {
    expect(buildParameters([
      { name: 'a', type: 'integer', value: '1' }, { name: ' ', type: 'text', value: 'x' }, { name: '@ids', type: 'list', value: '', items: ['1', '2'], itemType: 'integer' },
      { name: 'z', type: 'null', value: '' },
    ])).toEqual({ a: 1, ids: [1, 2], z: null });
  });
  it('is undefined without rows', () => expect(buildParameters([{ name: '', type: 'text', value: '1' }])).toBeUndefined());
});

describe('parameterProblems', () => {
  it('lists the named rows with an invalid value', () => {
    expect(parameterProblems([row('integer', '1.5'), { name: '', type: 'integer', value: 'x' }, row('text', 'ok')])).toEqual([{ index: 0, problem: 'errInteger', item: undefined }]);
  });
});

describe('saved parameters', () => {
  beforeEach(() => localStorage.clear());
  it('keeps the rows per source and query text', () => {
    saveParameters('db', 'SELECT @a', [row('integer', '5', { name: 'a', auto: true })]);
    expect(loadParameters('db', 'SELECT @a')).toEqual([{ name: 'a', type: 'integer', value: '5' }]);
    expect(loadParameters('db', 'SELECT @a ')).toBeUndefined();
    expect(loadParameters('other', 'SELECT @a')).toBeUndefined();
  });
  it('survives unusable storage', () => {
    localStorage.setItem('qodalis-console.data-explorer.parameters', '{oops');
    expect(loadParameters('db', 'x')).toBeUndefined();
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveParameters('db', 'x', [row('text', '1')])).not.toThrow();
    spy.mockRestore();
  });
});

describe('withDetectedNames', () => {
  it('adds only the names that have no row, with a type guessed from the name', () => {
    expect(withDetectedNames([{ name: 'a', type: 'text', value: '1' }], ['a', 'created_at', 'is_on'])).toEqual([
      { name: 'a', type: 'text', value: '1' },
      { name: 'created_at', type: 'datetime', value: '', auto: true },
      { name: 'is_on', type: 'boolean', value: 'false', auto: true },
    ]);
  });
  it('takes a name\'s type and value from the restored rows', () => {
    expect(withDetectedNames([], ['a'], () => ({ name: 'a', type: 'number', value: '2' }))).toEqual([{ name: 'a', type: 'number', value: '2', auto: true }]);
  });
  it('drops the rows it added for a name the query stopped using (typing @mi on the way to @min), keeps the others', () => {
    let rows = withDetectedNames([{ name: 'own', type: 'text', value: '' }], ['m']);
    rows = withDetectedNames(rows, ['mi']);
    rows = withDetectedNames(rows, ['min']);
    expect(rows).toEqual([{ name: 'own', type: 'text', value: '' }, { name: 'min', type: 'text', value: '', auto: true }]);
    // a row the reader edited stays whatever the query says
    rows = withDetectedNames([{ name: 'min', type: 'text', value: '5', auto: false }], []);
    expect(rows).toEqual([{ name: 'min', type: 'text', value: '5', auto: false }]);
    expect(withDetectedNames(rows, [])).toEqual(rows);
  });
});
