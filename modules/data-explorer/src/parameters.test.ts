import { describe, expect, it } from 'vitest';
import { buildParameters, parseParameterValue, queryParameterNames, withDetectedNames } from './parameters';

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

describe('parseParameterValue', () => {
  it.each([
    ['[1,2]', [1, 2]],
    ['["a", "b"]', ['a', 'b']],
    ['true', true],
    ['false', false],
    ['42', 42],
    ['-1.5', -1.5],
    ['abc', 'abc'],
    ['12abc', '12abc'],
    ['[oops', '[oops'],
    ['[not json]', '[not json]'],
    ['9007199254740993', '9007199254740993'],
    ['', ''],
  ])('%s', (text, expected) => expect(parseParameterValue(text)).toEqual(expected));
});

describe('buildParameters', () => {
  it('types each value and skips rows without a name', () => {
    expect(buildParameters([{ name: 'a', value: '1' }, { name: ' ', value: 'x' }, { name: '@ids', value: '[1,2]' }])).toEqual({ a: 1, ids: [1, 2] });
  });
  it('is undefined without rows', () => expect(buildParameters([{ name: '', value: '1' }])).toBeUndefined());
});

describe('withDetectedNames', () => {
  it('adds only the names that have no row', () => {
    expect(withDetectedNames([{ name: 'a', value: '1' }], ['a', 'b'])).toEqual([{ name: 'a', value: '1' }, { name: 'b', value: '', auto: true }]);
  });
  it('drops the rows it added for a name the query stopped using (typing @mi on the way to @min), keeps the others', () => {
    let rows = withDetectedNames([{ name: 'own', value: '' }], ['m']);
    rows = withDetectedNames(rows, ['mi']);
    rows = withDetectedNames(rows, ['min']);
    expect(rows).toEqual([{ name: 'own', value: '' }, { name: 'min', value: '', auto: true }]);
    // a row the reader edited stays whatever the query says
    rows = withDetectedNames([{ name: 'min', value: '5', auto: false }], []);
    expect(rows).toEqual([{ name: 'min', value: '5', auto: false }]);
    expect(withDetectedNames(rows, [])).toEqual(rows);
  });
});
