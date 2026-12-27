import { describe, expect, it } from 'vitest';
import type { DataExplorerSource } from '../api';
import { completionsFor } from './completions';

const src = (language: string, readOnly: boolean): DataExplorerSource => ({ name: 's', description: '', language, templates: [], parameters: [], readOnly });
const labels = (source: DataExplorerSource, objects: string[] = [], fields: string[] = []) => completionsFor(source, { objects, fields }).map(c => c.label);

describe('completionsFor', () => {
  it('mongo: db, read methods, the objects both ways, fields and operators; writes only when writable', () => {
    const readOnly = labels(src('json', true), ['users'], ['email']);
    expect(readOnly).toEqual(expect.arrayContaining(['db', 'find', 'findOne', 'aggregate', 'countDocuments', 'estimatedDocumentCount', 'distinct', 'db.users', 'users', 'email', '$eq', '$lookup', '$avg']));
    expect(readOnly).not.toContain('insertOne');
    expect(labels(src('json', false))).toEqual(expect.arrayContaining(['insertOne', 'updateMany', 'deleteMany']));
  });

  it('redis: read commands, write commands only when writable, the keys', () => {
    const readOnly = labels(src('redis', true), ['a:1']);
    expect(readOnly).toEqual(expect.arrayContaining(['GET', 'MGET', 'XRANGE', 'KEYS', 'DBSIZE', 'a:1']));
    expect(readOnly).not.toContain('SET');
    expect(labels(src('redis', false))).toEqual(expect.arrayContaining(['SET', 'DEL', 'EXPIRE', 'HSET', 'LPUSH', 'ZADD', 'ZREM']));
  });

  it('elasticsearch: verbs, paths of the listed indices, _cat/indices and the DSL keys', () => {
    expect(labels(src('elasticsearch', true), ['logs'])).toEqual(expect.arrayContaining(['GET', 'POST', 'PUT', 'DELETE', '/logs/_search', '/logs/_count', '/logs/_mapping', '_cat/indices', 'must_not', 'size', 'from']));
  });

  it('offers a word once even when an object has the name of a keyword, and nothing for text or SQL', () => {
    const list = labels(src('redis', true), ['GET']);
    expect(list.filter(l => l === 'GET')).toHaveLength(1);
    expect(labels(src('graphql', true), ['x'])).toEqual([]);
    expect(labels(src('sql', true), ['x'])).toEqual([]);
  });
});
