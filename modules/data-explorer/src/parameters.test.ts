// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activeRows, buildParameters, buildRunRequest, hasContent, isExactNumberText, renameRow, inferParameterType, isMissing, listItems, loadPanelOpen, missingParameterNames, patchRow, queryParameters, REMEMBERED_NAMES, savePanelOpen,
  buildParameterTypes, wireParameterType, toWireQuery, parameterScope, parameterStyleOf, type ParameterStyle, rowsFromParameters, loadParameters, parameterProblems, queryParameterNames, saveParameters, typedParameterValue, withRestoredNames, type ParameterRow,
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
    // an empty text is a value only when it is meant
    expect(sent(row('text', ''))).toBe('errRequired');
    expect(sent(row('text', '', { empty: true }))).toBe('');
  });
  it('auto sends a plain number as a number, true/false as a boolean, anything else as text', () => {
    expect(sent(row('auto', '5'))).toBe(5);
    expect(sent(row('auto', ' -2.5 '))).toBe(-2.5);
    expect(sent(row('auto', '1e3'))).toBe(1000);
    expect(sent(row('auto', 'true'))).toBe(true);
    expect(sent(row('auto', 'False'))).toBe(false);
    expect(sent(row('auto', 'abc'))).toBe('abc');
    expect(sent(row('auto', '12abc'))).toBe('12abc');
    // digits that a number would change stay text
    expect(sent(row('auto', '007'))).toBe('007');
    expect(sent(row('auto', '9007199254740993'))).toBe('9007199254740993');
    expect(sent(row('auto', ''))).toBe('errRequired');
    expect(sent(row('auto', '  '))).toBe('errRequired');
  });
  it('infers the type shown as a hint', () => {
    expect(['5', 'true', 'x', '', '0.5', '0x10'].map(inferParameterType)).toEqual(['number', 'boolean', 'text', undefined, 'number', 'text']);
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
    // Beyond what a double holds the digits travel as a string (the server binds them exactly); up to 40 digits
    expect(sent(row('integer', '9007199254740993'))).toBe('9007199254740993');
    expect(sent(row('integer', ' -12345678901234567890 '))).toBe('-12345678901234567890');
    expect(sent(row('integer', '9'.repeat(40)))).toBe('9'.repeat(40));
    expect(sent(row('integer', '9'.repeat(41)))).toBe('errInteger');
    expect(sent(row('integer', '-' + '9'.repeat(41)))).toBe('errInteger');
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
    expect(sent(row('list', '', { items: [], itemType: 'text' }))).toBe('errRequired');
    expect(typedParameterValue(row('list', '', { items: ['1', 'x'], itemType: 'integer' }))).toEqual({ ok: false, problem: 'errItem', item: 'x' });
  });
  it('null', () => expect(sent(row('null'))).toBeNull());
});

describe('buildParameters', () => {
  const named = (name: string, r: ParameterRow): ParameterRow => ({ ...r, name });
  it('types the value of every name, a name without a row is missing and not sent', () => {
    expect(buildParameters([
      named('a', row('integer', '1')), named('@ids', row('list', '', { items: ['1', '2'], itemType: 'integer' })), named('z', row('null')),
    ], ['a', 'ids', 'z', 'nothing'])).toEqual({ a: 1, ids: [1, 2], z: null });
  });
  it('does not send rows of names the text does not use (what was remembered for a name that left)', () => {
    expect(buildParameters([named('old', row('text', 'x')), named('a', row('text', 'y'))], ['a'])).toEqual({ a: 'y' });
    expect(buildParameters([named('old', row('text', 'x'))], ['a'])).toBeUndefined();
  });
  it('is undefined without values', () => expect(buildParameters([], [])).toBeUndefined());
});

describe('parameterProblems', () => {
  it('lists the invalid values of the names in use, not the missing ones nor the unused rows', () => {
    const rows: ParameterRow[] = [{ ...row('integer', '1.5'), name: 'a' }, { ...row('integer', ''), name: 'b' }, { ...row('integer', 'x'), name: 'unused' }, { ...row('text', 'ok'), name: 'c' }];
    expect(parameterProblems(rows, ['a', 'b', 'c'])).toEqual([{ name: 'a', problem: 'errInteger', item: undefined }]);
  });
});

describe('missing values', () => {
  it('an empty field is missing, whatever the type with a field; null and a switch are never missing', () => {
    expect(['auto', 'text', 'number', 'integer', 'date', 'datetime', 'list'].map(t => isMissing(row(t as ParameterRow['type'])))).toEqual(Array(7).fill(true));
    expect([row('null'), row('boolean'), row('text', '', { empty: true }), row('text', ' ')].map(isMissing)).toEqual([false, false, false, false]);
    expect(isMissing(row('list', '', { items: ['a'] }))).toBe(false);
  });
});

describe('rows follow the text', () => {
  const r = (name: string, value: string, type: ParameterRow['type'] = 'text'): ParameterRow => ({ name, type, value });
  it('activeRows gives a row per name in order, a fresh Auto one when there is none', () => {
    expect(activeRows([r('b', '2'), r('a', '1')], ['a', 'c', 'b'])).toEqual([r('a', '1'), r('c', '', 'auto'), r('b', '2')]);
  });
  it('queryParameters tells where each name first appears, with its prefix', () => {
    expect(queryParameters('select :a, @b, :a')).toEqual([{ name: 'a', prefix: ':', from: 7, to: 9 }, { name: 'b', prefix: '@', from: 11, to: 13 }]);
  });
  it('patchRow makes the row, keeps the rows of names that left (the last 20) and drops older ones', () => {
    let rows: ParameterRow[] = [];
    rows = patchRow(rows, ['a'], 'a', { value: '1' });
    expect(rows).toEqual([{ name: 'a', type: 'auto', value: '1' }]);
    rows = patchRow(rows, ['a'], 'a', { type: 'text' });
    expect(rows).toEqual([{ name: 'a', type: 'text', value: '1' }]);
    // 'a' left the text and stays remembered
    rows = patchRow(rows, ['b'], 'b', { value: '2' });
    expect(rows.map(x => x.name)).toEqual(['a', 'b']);
    for (let i = 0; i < REMEMBERED_NAMES + 3; i++) rows = patchRow(rows, ['b'], `n${i}`, { value: String(i) });
    const unused = rows.filter(x => x.name !== 'b');
    expect(unused).toHaveLength(REMEMBERED_NAMES);
    expect(unused[0].name).toBe('n3');
    expect(rows.some(x => x.name === 'b')).toBe(true);
  });
  it('listItems splits comma-separated text', () => expect(listItems(' 1, 2,,x ')).toEqual(['1', '2', 'x']));
});

describe('saved parameters', () => {
  beforeEach(() => localStorage.clear());
  it('keeps the rows per source and query text', () => {
    saveParameters('db', 'SELECT @a', [row('integer', '5', { name: 'a' })]);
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

describe('withRestoredNames', () => {
  it('adds the restored rows of the names that have none yet, and nothing for the others', () => {
    const rows: ParameterRow[] = [{ name: 'a', type: 'text', value: '1' }];
    expect(withRestoredNames(rows, ['a', 'b', 'c'], name => (name === 'b' ? { name, type: 'number', value: '2' } : undefined))).toEqual([...rows, { name: 'b', type: 'number', value: '2' }]);
    expect(withRestoredNames(rows, ['a'], () => ({ name: 'a', type: 'number', value: '9' }))).toEqual(rows);
  });
});

describe('the panel choice of a tab', () => {
  beforeEach(() => localStorage.clear());
  it('is remembered per tab and scope; unknown until chosen', () => {
    expect(loadPanelOpen('s', 't1')).toBeUndefined();
    savePanelOpen('s', 't1', false);
    savePanelOpen('s', 't2', true);
    expect([loadPanelOpen('s', 't1'), loadPanelOpen('s', 't2'), loadPanelOpen('other', 't1')]).toEqual([false, true, undefined]);
  });
});

describe('rowsFromParameters', () => {
  it('gives typed rows for the typed values of a saved query', () => {
    expect(rowsFromParameters({ n: 7, f: 1.5, t: 'abc', b: true, z: null, l: [1, 2], s: ['a', 'b'], m: [1, 2.5] })).toEqual([
      { name: 'n', type: 'integer', value: '7' },
      { name: 'f', type: 'number', value: '1.5' },
      { name: 't', type: 'text', value: 'abc' },
      { name: 'b', type: 'boolean', value: 'true' },
      { name: 'z', type: 'null', value: '' },
      { name: 'l', type: 'list', value: '', items: ['1', '2'], itemType: 'integer' },
      { name: 's', type: 'list', value: '', items: ['a', 'b'], itemType: 'text' },
      { name: 'm', type: 'list', value: '', items: ['1', '2.5'], itemType: 'number' },
    ]);
  });

  it('is the inverse of buildParameters for what it sends', () => {
    const sent = { n: 7, t: 'abc', b: false, z: null, l: [1, 2] };
    expect(buildParameters(rowsFromParameters(sent), Object.keys(sent))).toEqual(sent);
  });

  it('gives nothing for nothing, an object value as its JSON text', () => {
    expect(rowsFromParameters(undefined)).toEqual([]);
    expect(rowsFromParameters({})).toEqual([]);
    expect(rowsFromParameters({ o: { a: 1 } })).toEqual([{ name: 'o', type: 'text', value: '{"a":1}' }]);
    // an empty text that was saved is a value
    expect(rowsFromParameters({ e: '' })).toEqual([{ name: 'e', type: 'text', value: '', empty: true }]);
  });
});

describe('stored values are kept per server and user', () => {
  beforeEach(() => localStorage.clear());
  const rows = [{ name: 'a', type: 'text' as const, value: 'mine' }];
  it('one person\'s values are not shown to another on the same browser profile', () => {
    saveParameters('pg', 'SELECT @a', rows, parameterScope('http://x', '1'));
    expect(loadParameters('pg', 'SELECT @a', parameterScope('http://x', '1'))?.[0].value).toBe('mine');
    expect(loadParameters('pg', 'SELECT @a', parameterScope('http://x', '2'))).toBeUndefined();
    expect(loadParameters('pg', 'SELECT @a', parameterScope('http://y', '1'))).toBeUndefined();
    expect(loadParameters('pg', 'SELECT @a')).toBeUndefined();
  });
});

describe(':name placeholders', () => {
  it('finds :name next to @name, once each, in order', () => {
    expect(queryParameterNames('select id from customers where id <= :max and x = @min and y = :max')).toEqual(['max', 'min']);
  });
  it('ignores PostgreSQL casts, array slices, strings, comments, quoted identifiers and dollar-quoted text', () => {
    expect(queryParameterNames("select a::int, b::text, arr[1:n], '12:30', \"x:y\", $$ :no $$, $t$ :no $t$ -- :no\n/* :no */ from t where c = :yes")).toEqual(['yes']);
    expect(queryParameterNames('select x::numeric from t')).toEqual([]);
    expect(queryParameterNames('select 1 :: int')).toEqual([]);
    expect(queryParameterNames('select a := 1')).toEqual([]);
  });
  it('writes :name as @name for the server and leaves everything else as it is', () => {
    expect(toWireQuery('select id from customers where id <= :max::int and s = \':no\'')).toBe("select id from customers where id <= @max::int and s = ':no'");
    expect(toWireQuery('select 1 where a = @x')).toBe('select 1 where a = @x');
  });
  it('names the parameters that have no value to send', () => {
    const row = (name: string, value: string, empty?: boolean): ParameterRow => ({ name, type: 'text', value, ...(empty ? { empty } : {}) });
    expect(missingParameterNames('select :a, :b, :c', [row('a', 'x'), row('b', ''), row('c', '', true)])).toEqual(['b']);
    expect(missingParameterNames('select :a', [])).toEqual(['a']);
    expect(missingParameterNames('select 1', [])).toEqual([]);
  });
});

describe('what is a parameter, as the server binds it (per dialect)', () => {
  const names = (query: string, style: ParameterStyle) => queryParameterNames(query, style);
  const ALL: ParameterStyle[] = ['dollar', 'question', 'named', 'generic'];

  it('maps the dialects to the server\'s binding styles', () => {
    expect(['postgresql', 'mysql', 'mssql', 'sqlite', 'standard'].map(parameterStyleOf)).toEqual(['dollar', 'question', 'named', 'named', 'generic']);
  });
  it('@name is a parameter, in every style; @@name never is (MySQL @@system, SQL Server @@ROWCOUNT, PostgreSQL @@ operator)', () => {
    for (const style of ALL) {
      expect(names('select * from t where a = @a and b = @b_1', style), style).toEqual(['a', 'b_1']);
      expect(names('select @@ROWCOUNT, @@version, @@session.x where a = @a', style), style).toEqual(['a']);
      expect(names('select * from t where doc @@ query and a = @a', style), style).toEqual(['a']);
    }
  });
  it('an @ that is not followed by a name is never a parameter (PostgreSQL @> <@ @ operators, a lone @)', () => {
    for (const style of ALL) {
      expect(names('select 1 where a @> b and c <@ d and @ e = 1 and f @ 2 and g = @1 and h = @-5', style), style).toEqual([]);
    }
  });
  it('a name right after a word is not one (an e-mail, a time)', () => {
    for (const style of ALL) expect(names("select user@host, a@b from t where x = @x and t = 12:30", style), style).toEqual(['x']);
  });
  it('names in strings, comments and quoted identifiers are not parameters (also JSON and Mongo texts)', () => {
    for (const style of ALL) {
      expect(names("select '@a', \"@b\", `@c` -- @d\n, 1 /* @e */ where x = @x", style), style).toEqual(['x']);
      expect(names('db.users.find({ email: "ann@example.com", note: \'@who\', id: @id })', style), style).toEqual(['id']);
    }
  });
  it('MySQL strings take backslash escapes, the others do not', () => {
    const q = "select 'it\\'s @x'";
    expect(names(q, 'question')).toEqual([]);
    expect(names(q, 'dollar')).toEqual(['x']);
  });
  it('# starts a comment only in MySQL', () => {
    expect(names('select 1 # @x', 'question')).toEqual([]);
    expect(names('select 1 # @x', 'dollar')).toEqual(['x']);
  });
  it('[x] is an identifier in SQL Server and SQLite (and in other languages), not in PostgreSQL where it is an array subscript', () => {
    expect(names('select [@x] from t where a = @a', 'named')).toEqual(['a']);
    expect(names('select arr[@i]', 'dollar')).toEqual(['i']);
    expect(names('select arr[@i]', 'question')).toEqual(['i']);
    expect(names('select [@x]', 'generic')).toEqual([]);
  });
  it('PostgreSQL: E strings, $$ and $tag$ strings; block comments nest in PostgreSQL and SQL Server only', () => {
    expect(names("select E'\\'@x' , $$ @y $$, $t$ @z $t$ where a = @a", 'dollar')).toEqual(['a']);
    expect(names('select 1 /* a /* b */ @x */ where a = @a', 'dollar')).toEqual(['a']);
    expect(names('select 1 /* a /* b */ @x */ where a = @a', 'named')).toEqual(['a']);
    expect(names('select 1 /* a /* b */ @x */ where a = @a', 'question')).toEqual(['x', 'a']);
  });
  it('a name the statement declares or assigns is not a parameter (DECLARE @x, SET @x =, @x :=)', () => {
    expect(names('declare @x int = 1; select @x, @y', 'named')).toEqual(['y']);
    expect(names('DECLARE @a int, @b int; select @a + @b + @c', 'named')).toEqual(['c']);
    expect(names('set @v = 1; select @v, @w', 'question')).toEqual(['w']);
    expect(names('select @n := 1, @m', 'question')).toEqual(['m']);
    // SET in an UPDATE assigns a column, not a variable
    expect(names('update t set a = @a, b = @b', 'question')).toEqual(['a', 'b']);
  });
  it(':name is an alias with the same exclusions, never a cast, an array slice or a time; one name with both prefixes is one parameter', () => {
    for (const style of ALL) {
      expect(names("select :a, x::int, y::text, a[1:n], '12:30', time '12:30:00' -- :c\n where z = 12:30 and w = :b", style), style).toEqual(['a', 'b']);
      expect(names('select :a, @a, :a', style), style).toEqual(['a']);
    }
  });
  it('the alias is sent as @name only; everything else stays as written', () => {
    expect(toWireQuery("select :a, @b, '@c', x::int, :a", 'dollar')).toBe("select @a, @b, '@c', x::int, @a");
    expect(toWireQuery('select @a', 'question')).toBe('select @a');
  });
});

describe('a name typed letter by letter leaves nothing behind', () => {
  const r = (name: string, value = '', type: ParameterRow['type'] = 'auto'): ParameterRow => ({ name, type, value });
  it('hasContent: a value or another type than Auto counts, the default does not', () => {
    expect([r('a'), r('a', '1'), r('a', '', 'date'), r('a', '', 'null'), { ...r('a', '', 'text'), empty: true }, { ...r('a'), items: ['x'] }].map(hasContent)).toEqual([false, true, true, true, true, true]);
  });
  it('patchRow does not keep a row nobody gave a value or a type', () => {
    expect(patchRow([], ['t'], 't', {})).toEqual([]);
    let rows: ParameterRow[] = [];
    for (const names of [['t'], ['to'], ['tot']]) rows = patchRow(rows, names, names[0], { value: '' });
    expect(rows).toEqual([]);
    // a value that is cleared again is the default again
    rows = patchRow(patchRow([], ['a'], 'a', { value: '1' }), ['a'], 'a', { value: '' });
    expect(rows).toEqual([]);
    // a changed type is something given
    expect(patchRow([], ['a'], 'a', { type: 'date' })).toEqual([{ name: 'a', type: 'date', value: '' }]);
  });
  it('renameRow moves the row to the new name; nothing moves without content or onto a name that has its own row', () => {
    expect(renameRow([r('tot', '5', 'number')], 'tot', 'total')).toEqual([r('total', '5', 'number')]);
    expect(renameRow([r('tot')], 'tot', 'total')).toEqual([r('tot')]);
    expect(renameRow([r('tot', '5'), r('total', '9')], 'tot', 'total')).toEqual([r('tot', '5'), r('total', '9')]);
    expect(renameRow([r('x', '5')], 'tot', 'total')).toEqual([r('x', '5')]);
  });
  it('what is stored and loaded for a query text has no row without content', () => {
    saveParameters('db', 'SELECT @a', [r('a', '5'), r('tota'), r('to')]);
    expect(loadParameters('db', 'SELECT @a')).toEqual([r('a', '5')]);
    localStorage.setItem('qodalis-console.data-explorer.parameters', JSON.stringify({ 'db\nx\n1': [r('t'), r('b', '2')] }));
  });
});

describe('numbers a double cannot hold digit for digit (decimals and big integers)', () => {
  const LONG = ['12345678901234567.25', '0.12345678901234567891', '12345678901234567890.0', '12345678901234567890', '-9007199254740993', '1.0000000000000000000001', '1e20'];
  const FINE = ['5', '-5', '1.5', '0.1', '123456789012345', '9007199254740991', '1e3', '12345678901234.5', '0.000000000000001', '1.50'];

  it('knows which typed numbers are exact as a JavaScript number', () => {
    for (const t of LONG) expect(isExactNumberText(t), t).toBe(false);
    for (const t of FINE) expect(isExactNumberText(t), t).toBe(true);
    expect(isExactNumberText('abc')).toBe(false);
    expect(isExactNumberText('1e400')).toBe(false);
  });

  it('Auto sends the typed text of a long number, never a rounded Number', () => {
    for (const t of LONG) {
      expect(inferParameterType(t), t).toBe('text');
      expect(typedParameterValue({ name: 'x', type: 'auto', value: t })).toEqual({ ok: true, value: t });
    }
    expect(typedParameterValue({ name: 'x', type: 'auto', value: ' 12345678901234567.25 ' })).toEqual({ ok: true, value: '12345678901234567.25' });
    expect(typedParameterValue({ name: 'x', type: 'auto', value: '1.5' })).toEqual({ ok: true, value: 1.5 });
  });

  it('the Number and Integer types keep the typed text of what a double cannot hold', () => {
    expect(typedParameterValue({ name: 'x', type: 'number', value: '0.12345678901234567891' })).toEqual({ ok: true, value: '0.12345678901234567891' });
    expect(typedParameterValue({ name: 'x', type: 'number', value: '0.5' })).toEqual({ ok: true, value: 0.5 });
    expect(typedParameterValue({ name: 'x', type: 'integer', value: '12345678901234567890' })).toEqual({ ok: true, value: '12345678901234567890' });
    expect(typedParameterValue({ name: 'x', type: 'integer', value: '12345678901234567.25' })).toEqual({ ok: false, problem: 'errInteger' });
    expect(typedParameterValue({ name: 'x', type: 'number', value: '1e400' })).toEqual({ ok: false, problem: 'errNumber' });
  });

  it('list items follow the same rule', () => {
    expect(typedParameterValue({ name: 'x', type: 'list', value: '', items: ['1', '0.12345678901234567891'], itemType: 'number' }))
      .toEqual({ ok: true, value: [1, '0.12345678901234567891'] });
  });

  it('the request carries the typed digits', () => {
    const request = buildRunRequest('SELECT @a, @b', [{ name: 'a', type: 'auto', value: '12345678901234567.25' }, { name: 'b', type: 'number', value: '0.12345678901234567891' }], true, 'named');
    expect(request.parameters).toEqual({ a: '12345678901234567.25', b: '0.12345678901234567891' });
    expect(JSON.stringify(request.parameters)).toContain('12345678901234567.25');
  });
});

describe('parameterTypes (the contract names of the panel types)', () => {
  const type = (r: ParameterRow) => wireParameterType(r);

  it('maps every panel type to the contract name', () => {
    expect(type(row('text', 'x'))).toBe('text');
    expect(type(row('number', '1.5'))).toBe('number');
    expect(type(row('integer', '4'))).toBe('integer');
    expect(type(row('boolean', 'true'))).toBe('boolean');
    expect(type(row('date', '2026-12-27'))).toBe('date');
    expect(type(row('datetime', '2026-12-27T10:00'))).toBe('datetime');
    expect(type(row('null'))).toBe('null');
    expect(type(row('list', '', { items: ['1'], itemType: 'integer' }))).toBe('integer');
    expect(type(row('list', '', { items: ['1.5'], itemType: 'number' }))).toBe('number');
    expect(type(row('list', '', { items: ['a'] }))).toBe('text');
  });

  it('Auto is what it inferred', () => {
    expect(type(row('auto', '42'))).toBe('integer');
    expect(type(row('auto', '-1.5'))).toBe('number');
    expect(type(row('auto', 'true'))).toBe('boolean');
    expect(type(row('auto', 'hello'))).toBe('text');
    expect(type(row('auto', '007'))).toBe('text');
    // a number a double cannot hold travels as a string typed as exact
    expect(type(row('auto', '12345678901234567890'))).toBe('integer');
    expect(type(row('auto', '12345678901234567.25'))).toBe('decimal');
    expect(type(row('auto', '1e400'))).toBe('text');
    expect(type(row('auto', ''))).toBeUndefined();
  });

  it('is built with the parameters, only for the values that are sent', () => {
    const rows = [row('integer', '9007199254740993', { name: 'big' }), row('auto', 'x', { name: 'w' }), row('integer', '', { name: 'empty' }), row('number', 'abc', { name: 'bad' })];
    const names = ['big', 'w', 'empty', 'bad'];
    expect(buildParameters(rows, names)).toEqual({ big: '9007199254740993', w: 'x' });
    expect(buildParameterTypes(rows, names)).toEqual({ big: 'integer', w: 'text' });
    const request = buildRunRequest('SELECT @big, @w', rows.slice(0, 2), true, 'named');
    expect(request.parameterTypes).toEqual({ big: 'integer', w: 'text' });
    expect(buildRunRequest('SELECT 1', [], true, 'named').parameterTypes).toBeUndefined();
    expect(buildRunRequest('SELECT @a', [row('text', 'x', { name: 'a' })], false, 'named').parameterTypes).toBeUndefined();
  });
});
