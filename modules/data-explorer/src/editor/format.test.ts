import { describe, expect, it } from 'vitest';
import { formatQuery } from './format';

const sql = (text: string, dialect?: string) => formatQuery(text, 'sql', dialect);

describe('formatQuery sql', () => {
  it('writes keywords in capitals and puts the major clauses on their own lines', () => {
    expect(sql('select id, name from users where id = 1 order by name limit 10')).toBe(
      'SELECT id, name\nFROM users\nWHERE id = 1\nORDER BY name\nLIMIT 10',
    );
  });

  it('breaks before every join of the family and before GROUP BY, HAVING, UNION ALL', () => {
    expect(sql('select a from t left outer join u on u.id = t.id inner join v on v.id = t.id group by a having count(*) > 1 union all select b from w')).toBe(
      'SELECT a\nFROM t\nLEFT OUTER JOIN u ON u.id = t.id\nINNER JOIN v ON v.id = t.id\nGROUP BY a\nHAVING count(*) > 1\nUNION ALL\nSELECT b\nFROM w',
    );
  });

  it('keeps multi-word clauses together', () => {
    expect(sql('delete from t where a = 1')).toBe('DELETE FROM t\nWHERE a = 1');
    expect(sql('insert into t (a) values (1)')).toBe('INSERT INTO t (a)\nVALUES (1)');
    expect(sql('update t set a = 1 where b = 2')).toBe('UPDATE t\nSET a = 1\nWHERE b = 2');
  });

  it('is idempotent', () => {
    const inputs = [
      'select a, b from t where x in (select y from u order by y) and z = 1 order by a',
      "select 'from where' as s -- from here\nfrom t /* group by */ where a = @limit",
      'select * from t;\nselect 2; select 3',
      'SELECT a\nFROM   t\n   WHERE a = 1',
    ];
    for (const input of inputs) {
      const once = sql(input);
      expect(sql(once)).toBe(once);
    }
  });

  it('never changes a string, a comment or a quoted name', () => {
    const text = `select 'select from where' as "from", [order by] from t -- select from\n/* where */ where \`limit\` = 'x'`;
    const out = sql(text, 'mssql');
    expect(out).toContain("'select from where'");
    expect(out).toContain('"from"');
    expect(out).toContain('[order by]');
    expect(out).toContain('-- select from');
    expect(out).toContain('/* where */');
    expect(out).toContain('`limit`');
    expect(out).toContain("'x'");
  });

  it('leaves what it does not format exactly as written (spacing, case of names, parameters)', () => {
    expect(sql('select   MyCol,  other_col\n\nfrom   "My Table"  where  x = @from  and y = :limit')).toBe(
      'SELECT   MyCol,  other_col\n\nFROM   "My Table"\nWHERE  x = @from  AND y = :limit',
    );
  });

  it('does not break inside parentheses or after a dot', () => {
    expect(sql('select (select 1 from t where a = 1) as c from u')).toBe('SELECT (SELECT 1 FROM t WHERE a = 1) AS c\nFROM u');
    expect(sql('select t.from, t.select from t')).toBe('SELECT t.from, t.select\nFROM t');
  });

  it('returns the text unchanged when a string, comment or quoted name is not closed', () => {
    for (const bad of ["select 'abc from t", 'select 1 /* from t', 'select "abc from t', 'select $$ abc from t']) expect(sql(bad)).toBe(bad);
  });

  it('keeps an empty text and keyword-only text sensible', () => {
    expect(sql('')).toBe('');
    expect(sql('  select 1')).toBe('  SELECT 1');
  });
});

describe('formatQuery http', () => {
  it('keeps the first line and re-indents the JSON body with two spaces', () => {
    expect(formatQuery('GET /users/_search\n{"query":{"match_all":{}},"size":10,"sort":["a","b"]}', 'http')).toBe(
      'GET /users/_search\n{\n  "query": {\n    "match_all": {}\n  },\n  "size": 10,\n  "sort": [\n    "a",\n    "b"\n  ]\n}',
    );
  });

  it('is idempotent and keeps strings and numbers as written', () => {
    const text = 'POST /i/_search\n{"a":"x, y: {z}","n":12345678901234567890,"f":1.50,"e":1E5,"t":true,"z":null}';
    const once = formatQuery(text, 'http');
    expect(once).toContain('"x, y: {z}"');
    expect(once).toContain('12345678901234567890');
    expect(once).toContain('1.50');
    expect(once).toContain('1E5');
    expect(formatQuery(once, 'http')).toBe(once);
  });

  it('leaves a body that is not strict JSON, and a text with no body', () => {
    const lax = "GET /i/_search\n{query: {match_all: {}}}";
    expect(formatQuery(lax, 'http')).toBe(lax);
    expect(formatQuery('GET /_cat/indices', 'http')).toBe('GET /_cat/indices');
    const bulk = 'POST /_bulk\n{"index":{}}\n{"a":1}';
    expect(formatQuery(bulk, 'http')).toBe(bulk);
  });
});

describe('formatQuery mongo', () => {
  it('re-indents the argument when it is strict JSON, and keeps the rest of the call', () => {
    expect(formatQuery('db.users.find({"a":1,"b":{"c":[1,2]}}).limit(10)', 'mongo')).toBe(
      'db.users.find({\n  "a": 1,\n  "b": {\n    "c": [\n      1,\n      2\n    ]\n  }\n}).limit(10)',
    );
    const once = formatQuery('db.users.find({"a":1}).limit(10)', 'mongo');
    expect(formatQuery(once, 'mongo')).toBe(once);
  });

  it('leaves relaxed arguments, several arguments and unbalanced text as they are', () => {
    for (const text of [
      "db.users.find({a: 1})", "db.users.find({'a': 1})", 'db.users.find({"a":1}, {"b":1})', 'db.users.find({"a":ObjectId("x")})', 'db.users.find({"a":1}', 'db.users.find({"a":"(")',
    ]) {
      expect(formatQuery(text, 'mongo')).toBe(text);
    }
  });

  it('finds the JSON argument after getCollection', () => {
    expect(formatQuery("db.getCollection('a b').find({\"x\":1})", 'mongo')).toBe("db.getCollection('a b').find({\n  \"x\": 1\n})");
  });
});

describe('formatQuery other languages', () => {
  it('leaves redis and text alone', () => {
    expect(formatQuery('get   a', 'redis')).toBe('get   a');
    expect(formatQuery('select  1', 'text')).toBe('select  1');
  });
});
