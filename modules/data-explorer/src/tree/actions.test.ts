// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DataExplorerObject, DataExplorerSource } from '../api';
import { nameForQuery, quoteKey, starterQuery } from './actions';
import { DOCUMENT, KEYVALUE, RELATIONAL, SEARCH, object, source } from './fixtures';

const o = (name: string, over: Partial<DataExplorerObject> = {}) => object(name, over);
const mssql: DataExplorerSource = { ...RELATIONAL, name: 'sql2022', dialect: 'mssql' };
const mysql: DataExplorerSource = { ...RELATIONAL, name: 'my', dialect: 'mysql' };

describe('starterQuery', () => {
  it('relational: the first 100 rows, the name quoted only when it needs it, the namespace apart', () => {
    expect(starterQuery(RELATIONAL, o('users'))).toBe('SELECT * FROM users LIMIT 100;');
    expect(starterQuery(RELATIONAL, o('order items'))).toBe('SELECT * FROM "order items" LIMIT 100;');
    expect(starterQuery(RELATIONAL, o('Users'))).toBe('SELECT * FROM "Users" LIMIT 100;');
    // A dot is the schema's only with a namespace: a table literally named a.b is one name
    expect(starterQuery(RELATIONAL, o('a.b'))).toBe('SELECT * FROM "a.b" LIMIT 100;');
    expect(starterQuery(RELATIONAL, o('a.b', { namespace: 'a' }))).toBe('SELECT * FROM a.b LIMIT 100;');
    expect(starterQuery(RELATIONAL, o('Reporting.order items', { namespace: 'Reporting' }))).toBe('SELECT * FROM "Reporting"."order items" LIMIT 100;');
    expect(starterQuery(RELATIONAL, o('x"; DROP'))).toBe('SELECT * FROM "x""; DROP" LIMIT 100;');
  });

  it('relational: the dialect decides the quotes and the limit', () => {
    expect(starterQuery(mysql, o('order items'))).toBe('SELECT * FROM `order items` LIMIT 100;');
    expect(starterQuery(mssql, o('users'))).toBe('SELECT TOP 100 * FROM users;');
    expect(starterQuery(mssql, o('order items'))).toBe('SELECT TOP 100 * FROM [order items];');
    expect(starterQuery(mssql, o('sales.Order items', { namespace: 'sales' }))).toBe('SELECT TOP 100 * FROM sales.[Order items];');
  });

  it('document: db.<name>.find, or getCollection for a name that is not an identifier', () => {
    expect(starterQuery(DOCUMENT, o('orders', { type: 'collection' }))).toBe('db.orders.find({}).limit(100)');
    expect(starterQuery(DOCUMENT, o('order items', { type: 'collection' }))).toBe("db.getCollection('order items').find({}).limit(100)");
    expect(starterQuery(DOCUMENT, o("it's", { type: 'collection' }))).toBe("db.getCollection('it\\'s').find({}).limit(100)");
    expect(starterQuery(DOCUMENT, o('a.b', { type: 'collection' }))).toBe("db.getCollection('a.b').find({}).limit(100)");
  });

  it('keyvalue: the command that reads the key by its subtype, a key with a space or quote double-quoted', () => {
    const key = (name: string, subtype?: string) => starterQuery(KEYVALUE, o(name, { type: 'key', subtype }));
    expect(key('user:1', 'string')).toBe('GET user:1');
    expect(key('user:1', 'hash')).toBe('HGETALL user:1');
    expect(key('queue', 'list')).toBe('LRANGE queue 0 99');
    expect(key('tags', 'set')).toBe('SMEMBERS tags');
    expect(key('scores', 'zset')).toBe('ZRANGE scores 0 99 WITHSCORES');
    expect(key('events', 'stream')).toBe('XRANGE events - + COUNT 100');
    expect(key('mystery')).toBe('TYPE mystery');
    expect(key('weird', 'ReJSON-RL')).toBe('TYPE weird');
    expect(key('my key', 'string')).toBe('GET "my key"');
    expect(key('say "hi"', 'hash')).toBe('HGETALL "say \\"hi\\""');
    expect(key("it's", 'string')).toBe('GET "it\'s"');
    expect(key('a\'b"c\\d', 'string')).toBe('GET "a\'b\\"c\\\\d"');
  });

  it('search: a match_all search of the index, the name encoded in the path', () => {
    expect(starterQuery(SEARCH, o('logs-2026', { type: 'index' }))).toBe('GET /logs-2026/_search\n{"query": {"match_all": {}}, "size": 100}');
    expect(starterQuery(SEARCH, o('a/b', { type: 'index' }))).toContain('GET /a%2Fb/_search');
  });

  it('any other kind: the name alone', () => {
    expect(starterQuery(source('other', { language: 'graphql' }), o('Thing', { type: 'object' }))).toBe('Thing');
  });

  it('a source of an older server is read by its language', () => {
    expect(starterQuery(source('old', { language: 'sql', dialect: 'sqlite' }), o('t'))).toBe('SELECT * FROM t LIMIT 100;');
    expect(starterQuery(source('old', { language: 'redis' }), o('k'))).toBe('TYPE k');
  });
});

describe('names in a query', () => {
  it('quoteKey leaves a plain key and double-quotes the rest with backslash escapes', () => {
    expect(quoteKey('user:1')).toBe('user:1');
    expect(quoteKey('{x}:1')).toBe('{x}:1');
    expect(quoteKey('naïve:é')).toBe('naïve:é');
    expect(quoteKey('')).toBe('""');
    expect(quoteKey('a b')).toBe('"a b"');
    expect(quoteKey('back\\slash')).toBe('"back\\\\slash"');
    expect(quoteKey('say "hi"')).toBe('"say \\"hi\\""');
    expect(quoteKey('a\'b"c\\d')).toBe('"a\'b\\"c\\\\d"');
    expect(quoteKey('line\nbreak\r\tx')).toBe('"line\\nbreak\\r\\tx"');
    expect(quoteKey('nul\u0000bell\u0007del\u007f')).toBe('"nul\\x00bell\\x07del\\x7F"');
    // a C1 control goes as its UTF-8 bytes, a run of which the servers read as one character
    expect(quoteKey('a\u0085b')).toBe('"a\\xC2\\x85b"');
  });

  /** The command reader of the three servers for the policy and the provider (redis-cli rules, vectors `redisQuoting`). */
  const serverWords = (input: string): string[] => {
    const words: string[] = [];
    let current = '';
    let started = false;
    let bytes: number[] = [];
    const flushBytes = () => {
      if (bytes.length) current += new TextDecoder().decode(new Uint8Array(bytes));
      bytes = [];
    };
    const chars = [...input];
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === '"' || ch === "'") {
        started = true;
        const quote = ch;
        for (i++; i < chars.length && chars[i] !== quote; i++) {
          let c = chars[i];
          if (c === '\\' && i + 1 < chars.length) {
            const next = chars[++i];
            if (quote === "'") {
              c = next === "'" || next === '\\' ? next : `\\${next}`;
            } else if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(chars.slice(i + 1, i + 3).join(''))) {
              bytes.push(parseInt(chars.slice(i + 1, i + 3).join(''), 16));
              i += 2;
              continue;
            } else {
              c = ({ n: '\n', r: '\r', t: '\t', b: '\b', a: '\x07' } as Record<string, string>)[next] ?? next;
            }
          }
          flushBytes();
          current += c;
        }
        flushBytes();
      } else if (/\s/.test(ch)) {
        if (started || current) words.push(current);
        current = '';
        started = false;
      } else {
        current += ch;
        started = true;
      }
    }
    if (started || current) words.push(current);
    return words;
  };

  it('a key written with quoteKey reaches the server as the same key', () => {
    const keys = [
      'user:1', 'a b', 'back\\slash', 'a\\"b', 'say "hi"', "it's", 'a\'b"c\\d', 'line\nbreak', 'tab\there', 'cr\rlf\n', 'a\\', '{x}:1',
      'both \' and " and \\', 'nul\u0000x', 'bell\u0007', 'esc\u001b[0m', 'del\u007f', 'c1\u0085x', 'ünï cødé 日本語', 'emoji 😀 key', '\\x41', '\\n', '"', "'", '  lead and trail  ',
    ];
    for (const key of keys) {
      expect(serverWords(`GET ${quoteKey(key)}`), JSON.stringify(key)).toEqual(['GET', key]);
      expect(serverWords(`HSET ${quoteKey(key)} f v`), JSON.stringify(key)).toEqual(['HSET', key, 'f', 'v']);
    }
  });

  it('a key with blanks or quotes is one word in the starter queries of every type', () => {
    const redis = source('r', { language: 'redis' });
    const key = 'my "odd" key\\n';
    for (const subtype of ['string', 'hash', 'list', 'set', 'zset', 'stream', undefined]) {
      const words = serverWords(starterQuery(redis, { ...o(key), subtype }));
      expect(words[1], String(subtype)).toBe(key);
    }
  });

  it('nameForQuery writes a name the way the source expects it', () => {
    expect(nameForQuery(RELATIONAL, 'order items')).toBe('"order items"');
    expect(nameForQuery(RELATIONAL, 'users')).toBe('users');
    expect(nameForQuery(KEYVALUE, 'my key')).toBe('"my key"');
    expect(nameForQuery(DOCUMENT, 'order items')).toBe('order items');
  });
});
