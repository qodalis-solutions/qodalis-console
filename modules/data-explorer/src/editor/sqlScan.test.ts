import { describe, expect, it } from 'vitest';
import { queryParameterNames, type ParameterStyle } from '../parameters';
import { formatQuery, formatQueryResult } from './format';
import { dialectOfStyle, declaredNamesOf, protectedTexts, scanSql, type SqlDialect } from './sqlScan';
import { statementAt, statementsOf } from './statements';
import vectors from './sqlDeclaredNames.vectors.json';

const DIALECTS: SqlDialect[] = ['postgresql', 'mysql', 'mssql', 'sqlite', 'standard'];

describe('scanSql', () => {
  it('gives back the text: every character is in exactly one token', () => {
    const text = "SELECT a, 'x''y', \"q\", `b`, [c], E'\\'' -- c\n/* b /* n */ */ $$ s $$ @p :q $1 ; 12.5";
    for (const dialect of DIALECTS) expect(scanSql(text, dialect).tokens.map(t => t.text).join(''), dialect).toBe(text);
  });

  it('reads MySQL backslash escapes in both kinds of string, and PostgreSQL E strings', () => {
    expect(protectedTexts("SELECT 'it\\'s; ok', \"a\\\"b\"", 'mysql')).toEqual(["'it\\'s; ok'", '"a\\"b"']);
    expect(protectedTexts("SELECT E'a\\';b' AS x", 'postgresql')).toEqual(["E'a\\';b'"]);
    // a plain string of the others ends at the quote that follows a backslash
    expect(protectedTexts("SELECT 'a\\' , 'b'", 'postgresql')).toEqual(["'a\\'", "'b'"]);
    expect(protectedTexts("SELECT 'a\\' , 'b'", 'mssql')).toEqual(["'a\\'", "'b'"]);
  });

  it('reads the quoted names of each dialect', () => {
    expect(protectedTexts('SELECT "a;b", `c;d`, [e;f]', 'mssql')).toEqual(['"a;b"', '`c;d`', '[e;f]']);
    expect(protectedTexts('SELECT x[1], "a"', 'postgresql')).toEqual(['"a"']);
    expect(protectedTexts('SELECT x[1], `a`', 'mysql')).toEqual(['`a`']);
  });

  it('reads dollar quotes, and nested block comments where the dialect has them', () => {
    expect(protectedTexts('SELECT $$a; b$$, $t$ x $$ y $t$', 'postgresql')).toEqual(['$$a; b$$', '$t$ x $$ y $t$']);
    expect(protectedTexts('SELECT 1 /* a /* b */ c */ + 2', 'postgresql')).toEqual(['/* a /* b */ c */']);
    expect(protectedTexts('SELECT 1 /* a /* b */ c */ + 2', 'mysql')).toEqual(['/* a /* b */']);
    expect(protectedTexts('SELECT 1 # note\n, 2', 'mysql')).toEqual(['# note']);
    expect(protectedTexts('SELECT 1 # not a comment', 'postgresql')).toEqual([]);
  });

  it('reports a string, name, dollar quote or comment that is not closed', () => {
    expect(scanSql("SELECT 'abc", 'mysql').unterminatedAt).toBe(7);
    expect(scanSql('SELECT "abc', 'postgresql').unterminatedAt).toBe(7);
    expect(scanSql('SELECT /* abc', 'mssql').unterminatedAt).toBe(7);
    expect(scanSql('SELECT $$ abc', 'postgresql').unterminatedAt).toBe(7);
    expect(scanSql("SELECT 'a\\'", 'mysql').unterminatedAt).toBe(7);
    expect(scanSql("SELECT 'a'' b'", 'mysql').unterminatedAt).toBeUndefined();
    expect(scanSql('SELECT 1 -- open comment to the end', 'mysql').unterminatedAt).toBeUndefined();
  });

  it('is linear: a long text of open dollar quotes and quotes scans at once', () => {
    const started = Date.now();
    scanSql('$a$ '.repeat(50_000), 'postgresql');
    scanSql("'' ".repeat(100_000), 'mysql');
    scanSql('/* '.repeat(50_000), 'postgresql');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('the parameter detection and the shared vectors of the servers (declared names)', () => {
  const style = (name: string): ParameterStyle => name as ParameterStyle;

  it('reads the declared names of every case the servers share', () => {
    for (const c of vectors.declared) {
      const dialect = dialectOfStyle(style(c.style));
      expect(declaredNamesOf(scanSql(c.query, dialect), dialect), c.name).toEqual(c.declared);
    }
  });

  it('finds as parameters exactly what the servers bind (declared names are the statement\'s own, case-insensitively)', () => {
    let checked = 0;
    for (const c of vectors.bind) {
      if (!['named', 'question', 'dollar'].includes(c.style) || 'scriptDeclared' in c) continue;
      const found = queryParameterNames(c.query, style(c.style)).map(n => n.toLowerCase()).sort();
      const ignored = new Set(((c as { ignored?: string[] }).ignored ?? []).map(n => n.toLowerCase()));
      const expected = 'error' in c
        ? [(c as { error: { parameter: string } }).error.parameter.toLowerCase()]
        : Object.keys(c.parameters).map(n => n.toLowerCase()).filter(n => !ignored.has(n)).sort();
      expect(found, c.name).toEqual(expected);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(7);
  });

  it('agrees on the declared names of every declared case too: the names left are the ones that are not declared', () => {
    for (const c of vectors.declared) {
      const found = queryParameterNames(c.query, style(c.style)).map(n => n.toLowerCase());
      for (const name of c.declared) expect(found, `${c.name}: ${name}`).not.toContain(name.toLowerCase());
    }
  });

  it('a name after a closing quote is not a parameter (JSON keys)', () => {
    expect(queryParameterNames('db.users.find({"active":true,"n":null})', 'generic')).toEqual([]);
    expect(queryParameterNames('SELECT 1 WHERE a = :a', 'generic')).toEqual(['a']);
  });
});

/** Statements that hold what a formatter must not touch: strings, quoted names and comments, in every dialect. */
const CORPUS: Record<SqlDialect, string[]> = {
  mysql: [
    "UPDATE notes SET body = 'it\\'s Bob and Ann\\'s order, from where we left' WHERE id = 1",
    "select * from t where a = 'x\\\\' and b = 'select from where'",
    'select "a and b" as "from", `where` from t -- and or\nwhere x = 1 # group by',
    "insert into t(a) values ('o''clock', 'a\\'b group by c') /* limit 5 */ on duplicate key update a = values(a)",
    "select 'it\\'s' as a, 2 as b from dual where c in ('left join', \"inner join\") order by 1",
  ],
  postgresql: [
    "select E'a\\'b and c' as x from t where y = $$ from where $$ and z = 'o''k'",
    "select \"Select\" from \"from\" where a = $tag$ join and $tag$ -- c and d",
    'select 1 /* a /* nested from */ where */ from t where x = e\'\\\\\' or y = 1',
    "select 'a\\' from t where b = 'c'",
    'create function f() returns int as $body$ select 1 where true and false $body$ language sql',
  ],
  mssql: [
    "select [from], [a and b], 'it''s and' from [dbo].[where] where \"x y\" = 'q' -- order by\n",
    "select 'a\\' from t where b = 'c' and d = 'e'",
    'select @p, [x]]y] from t /* a /* b */ group by */ where a=1 order by 1',
    "select top 5 * from t where a = N'select from' and b like '%and%'",
  ],
  sqlite: [
    "select `a and b`, [c from d], \"e where f\", 'g''h order by i' from t where j = 1 group by k",
    "select 'a\\' from t where b = 'c'",
    'select * from t -- c1 and\nwhere a = 1 /* c2 or */ and b = 2',
  ],
  standard: [
    "select a, 'b and c' from t where \"d or e\" = 1 -- f\n and g = $$ h from i $$",
    "select 'a''b and c' from t where a = 'b'",
    'select [x from y], `z where w` from t',
  ],
};

describe('formatting never changes a string, a comment or a quoted name', () => {
  for (const dialect of DIALECTS) {
    it(`${dialect}: the strings, comments and quoted names are the same before and after`, () => {
      for (const sql of CORPUS[dialect]) {
        const result = formatQueryResult(sql, 'sql', dialect);
        expect(result.problem, sql).toBeUndefined();
        expect(protectedTexts(result.text, dialect), sql).toEqual(protectedTexts(sql, dialect));
        // and it is stable: formatting the result again changes nothing
        expect(formatQuery(result.text, 'sql', dialect), sql).toBe(result.text);
      }
    });
  }

  it('the case of I1: a MySQL UPDATE with \\\' and the words and / or keeps its text exactly', () => {
    const sql = "UPDATE notes SET body = 'it\\'s Bob and Ann\\'s order, from where we left' WHERE id = 1 and x = 2";
    const out = formatQuery(sql, 'sql', 'mysql');
    expect(out).toContain("'it\\'s Bob and Ann\\'s order, from where we left'");
    expect(out).toBe("UPDATE notes\nSET body = 'it\\'s Bob and Ann\\'s order, from where we left'\nWHERE id = 1 AND x = 2");
  });

  it('still formats the plain cases', () => {
    expect(formatQuery('select a,b from t where x = 1 and y = 2 order by a', 'sql', 'postgresql'))
      .toBe('SELECT a,b\nFROM t\nWHERE x = 1 AND y = 2\nORDER BY a');
  });

  it('leaves a text with a string that is not closed as it is, and says so', () => {
    for (const [sql, dialect] of [["select 'abc where a = 1", 'mysql'], ["update t set a = 'it\\' where b = 1", 'mysql'], ['select $$ x', 'postgresql'], ['select /* x from t', 'mssql']] as const) {
      expect(formatQueryResult(sql, 'sql', dialect)).toEqual({ text: sql, problem: 'unterminated' });
      expect(formatQuery(sql, 'sql', dialect)).toBe(sql);
    }
  });
});

describe('the statement under the cursor follows the dialect of the source', () => {
  it('I2, MySQL: a \\\' in a string does not end it, so the script is cut where it really ends', () => {
    const text = "SELECT 'it\\'s'; SELECT 2;\nUPDATE t SET a = 1 WHERE id = 3;";
    expect(statementAt(text, 3, 'sql', 'mysql')).toEqual({ text: "SELECT 'it\\'s'", index: 0 });
    expect(statementAt(text, text.indexOf('SELECT 2') + 2, 'sql', 'mysql')).toEqual({ text: 'SELECT 2', index: 1 });
    expect(statementAt(text, text.indexOf('UPDATE') + 2, 'sql', 'mysql').text).toBe('UPDATE t SET a = 1 WHERE id = 3');
    expect(statementsOf(text, 'mysql')).toEqual(["SELECT 'it\\'s'", 'SELECT 2', 'UPDATE t SET a = 1 WHERE id = 3']);
  });

  it('I2, PostgreSQL: E strings take the backslash, and the statement after is not a fragment', () => {
    const text = "SELECT E'a\\';b' AS x; DELETE FROM t WHERE id = 1";
    expect(statementsOf(text, 'postgresql')).toEqual(["SELECT E'a\\';b' AS x", 'DELETE FROM t WHERE id = 1']);
    expect(statementAt(text, 5, 'sql', 'postgresql').text).toBe("SELECT E'a\\';b' AS x");
    // another dialect reads the same text another way: the string ends at the quote after the backslash
    expect(statementsOf("SELECT 'a\\'; SELECT 2", 'mssql')).toEqual(["SELECT 'a\\'", 'SELECT 2']);
  });

  it('does not cut at a ; in a dollar quote, a comment, a quoted name', () => {
    expect(statementsOf('SELECT $$a;b$$; SELECT 2 -- x;y\n; SELECT "p;q"', 'postgresql')).toEqual(['SELECT $$a;b$$', 'SELECT 2 -- x;y', 'SELECT "p;q"']);
    expect(statementsOf('SELECT 1 # a;b\n; SELECT 2', 'mysql')).toEqual(['SELECT 1 # a;b', 'SELECT 2']);
  });

  it('gives no statement for a piece with a string that is never closed', () => {
    const text = "SELECT 1; SELECT 'open; SELECT 3";
    expect(statementAt(text, 3, 'sql', 'mysql')).toEqual({ text: 'SELECT 1', index: 0 });
    expect(statementAt(text, 15, 'sql', 'mysql')).toEqual({ text: '', index: 1, problem: 'unterminated' });
    expect(statementAt("SELECT 'a\\'; SELECT 2", 3, 'sql', 'mysql')).toEqual({ text: '', index: 0, problem: 'unterminated' });
  });
});
