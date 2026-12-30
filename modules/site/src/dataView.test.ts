import { describe, expect, it } from 'vitest';
import {
  columnsFromFields, hasSeveralStatements, stripStatementEnd, columnsFromTest, formatCell, guessType, isFormCollection, keyOutsideFields, notOffered, toggled, toInput, validColumnName, validateColumns, validateId,
} from './dataView';

describe('collections', () => {
  it('adds and removes a collection without duplicating it', () => {
    expect(toggled(['a/b'], 'c/d', true)).toEqual(['a/b', 'c/d']);
    expect(toggled(['a/b', 'c/d'], 'a/b', true)).toEqual(['c/d', 'a/b']);
    expect(toggled(['a/b', 'c/d'], 'a/b', false)).toEqual(['c/d']);
  });
  it('knows the form collections', () => {
    expect(isFormCollection('forms/contact')).toBe(true);
    expect(isFormCollection('content/articles')).toBe(false);
  });
  it('finds the allowed collections nothing offers any more', () => {
    expect(notOffered(['content/articles', 'old/x', 'forms/gone'], new Set(['content/articles']))).toEqual(['old/x']);
  });
});

describe('validateId', () => {
  it('accepts a-z, 0-9 and hyphens, starting with a letter or digit', () => {
    expect(validateId('people')).toBeNull();
    expect(validateId('9-lives')).toBeNull();
    expect(validateId('')).toBe('required');
    expect(validateId('-x')).toBe('pattern');
    expect(validateId('Big')).toBe('pattern');
    expect(validateId('a'.repeat(32))).toBeNull();
    expect(validateId('a'.repeat(33))).toBe('pattern');
  });
});

describe('guessType', () => {
  it('guesses from the values', () => {
    expect(guessType([1, 2.5, null])).toBe('number');
    expect(guessType([true, false])).toBe('boolean');
    expect(guessType(['2026-12-30', '2026-12-31T10:00:00Z'])).toBe('date');
    expect(guessType(['https://a.example/x', 'http://b.example'])).toBe('url');
    expect(guessType([['a'], []])).toBe('list');
    expect(guessType(['a\nb'])).toBe('longtext');
    expect(guessType(['Ann', 'Bob'])).toBe('text');
    expect(guessType([1, 'a'])).toBe('text');
    expect(guessType([null, ''])).toBe('text');
  });
});

describe('columns', () => {
  it('starts every tested column unticked with a guessed type', () => {
    const cols = columnsFromTest({ columns: ['id', 'name'], rows: [{ id: 1, name: 'Ann' }] });
    expect(cols).toEqual([{ name: 'id', selected: false, label: 'id', type: 'number' }, { name: 'name', selected: false, label: 'name', type: 'text' }]);
  });
  it('keeps what a known column had after a new test and drops the others', () => {
    const before = columnsFromFields([{ name: 'id', label: 'Number', type: 'text' }, { name: 'gone', label: 'Gone', type: 'text' }]);
    const cols = columnsFromTest({ columns: ['id', 'extra'], rows: [{ id: 1, extra: true }] }, before);
    expect(cols).toEqual([{ name: 'id', selected: true, label: 'Number', type: 'text' }, { name: 'extra', selected: false, label: 'extra', type: 'boolean' }]);
  });
  it('does not keep a tick on a name that is not a valid field name', () => {
    const cols = columnsFromTest({ columns: ['bad name'], rows: [] }, [{ name: 'bad name', selected: true, label: 'x', type: 'text' }]);
    expect(cols[0].selected).toBe(false);
    expect(validColumnName('bad name')).toBe(false);
    expect(validColumnName('good_name1')).toBe(true);
    expect(validColumnName('1bad')).toBe(false);
  });
  it('needs 1..64 ticked columns and a key among them', () => {
    const col = (name: string, selected: boolean) => ({ name, selected, label: name, type: 'text' as const });
    expect(validateColumns([col('a', false)])).toBe('none');
    expect(validateColumns([col('a', true)])).toBeNull();
    expect(validateColumns(Array.from({ length: 65 }, (_, i) => col(`c${i}`, true)))).toBe('tooMany');
    expect(keyOutsideFields('', [col('a', true)])).toBe(false);
    expect(keyOutsideFields('a', [col('a', true)])).toBe(false);
    expect(keyOutsideFields('a', [col('a', false)])).toBe(true);
  });
  it('builds the body from the ticked columns', () => {
    const input = toInput({
      name: ' People ', source: 'main', query: ' SELECT 1 ', keyField: 'id',
      fields: [{ name: 'id', selected: true, label: ' ', type: 'number' }, { name: 'secret', selected: false, label: 'secret', type: 'text' }],
    });
    expect(input).toEqual({ name: 'People', source: 'main', query: 'SELECT 1', keyField: 'id', fields: [{ name: 'id', label: 'id', type: 'number' }] });
  });
});

describe('formatCell', () => {
  it('shows values as text', () => {
    expect(formatCell(null)).toBe('');
    expect(formatCell(['a', 'b'])).toBe('a, b');
    expect(formatCell(false)).toBe('false');
    expect(formatCell(3)).toBe('3');
    expect(formatCell({ a: 1 })).toBe('{"a":1}');
  });
});

describe('one statement', () => {
  it('allows one trailing semicolon and nothing else', () => {
    expect(stripStatementEnd(' SELECT 1 ;  ')).toBe('SELECT 1');
    expect(hasSeveralStatements('SELECT 1')).toBe(false);
    expect(hasSeveralStatements('SELECT 1;')).toBe(false);
    expect(hasSeveralStatements('SELECT 1 ;\n ')).toBe(false);
    expect(hasSeveralStatements('SELECT 1; SELECT 2')).toBe(true);
    expect(hasSeveralStatements('SELECT 1;;')).toBe(true);
    expect(hasSeveralStatements("SELECT ';'")).toBe(true);
  });
});
