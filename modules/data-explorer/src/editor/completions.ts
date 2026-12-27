import type { CodeEditorCompletion } from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { editorLanguageOf } from '../capabilities';

/** What the page knows of a source's objects: the names the tree listed and the field names of objects described this session. */
export interface CompletionContext {
  objects: readonly string[];
  fields: readonly string[];
}

const MONGO_READ = ['find', 'findOne', 'aggregate', 'countDocuments', 'estimatedDocumentCount', 'distinct'];
const MONGO_WRITE = ['insertOne', 'insertMany', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany'];
const MONGO_OPERATORS = [
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$and', '$or', '$not', '$exists', '$regex', '$match', '$group',
  '$sort', '$limit', '$skip', '$project', '$lookup', '$unwind', '$count', '$sum', '$avg', '$min', '$max',
];

const REDIS_READ = [
  'GET', 'MGET', 'EXISTS', 'TYPE', 'TTL', 'PTTL', 'STRLEN', 'GETRANGE', 'HGET', 'HGETALL', 'HMGET', 'HKEYS', 'HVALS', 'HLEN',
  'HEXISTS', 'LRANGE', 'LLEN', 'LINDEX', 'SMEMBERS', 'SCARD', 'SISMEMBER', 'ZRANGE', 'ZREVRANGE', 'ZCARD', 'ZSCORE', 'ZRANK',
  'XRANGE', 'XLEN', 'SCAN', 'HSCAN', 'SSCAN', 'ZSCAN', 'KEYS', 'DBSIZE', 'INFO',
];
const REDIS_WRITE = ['SET', 'DEL', 'EXPIRE', 'HSET', 'HDEL', 'LPUSH', 'RPUSH', 'SADD', 'SREM', 'ZADD', 'ZREM'];

const HTTP_VERBS = ['GET', 'POST', 'PUT', 'DELETE', 'HEAD'];
const HTTP_DSL = ['query', 'match', 'match_all', 'term', 'terms', 'range', 'bool', 'must', 'should', 'must_not', 'filter', 'sort', 'size', 'from', 'aggs', '_source'];

const words = (labels: readonly string[], kind: CodeEditorCompletion['kind'], detail?: string): CodeEditorCompletion[] =>
  labels.map((label) => ({ label, kind, ...(detail ? { detail } : {}) }));

const unique = (list: CodeEditorCompletion[]): CodeEditorCompletion[] => {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.label) ? false : (seen.add(c.label), true)));
};

/**
 * The words the editor offers for a source that is not SQL (SQL completes from the schema): the language's commands or
 * methods (writes only when the source allows them), the objects the tree has listed, field names of described objects
 * and the operators or keys of the language. A text source has none.
 */
export function completionsFor(source: DataExplorerSource, context: CompletionContext): CodeEditorCompletion[] {
  const writable = source.readOnly === false;
  switch (editorLanguageOf(source)) {
    case 'mongo':
      return unique([
        { label: 'db', kind: 'keyword' },
        ...words([...MONGO_READ, ...(writable ? MONGO_WRITE : [])], 'function'),
        ...context.objects.flatMap((name): CodeEditorCompletion[] => [{ label: `db.${name}`, kind: 'object' }, { label: name, kind: 'object' }]),
        ...words(context.fields, 'field'),
        ...words(MONGO_OPERATORS, 'keyword'),
      ]);
    case 'redis':
      return unique([
        ...words([...REDIS_READ, ...(writable ? REDIS_WRITE : [])], 'function'),
        ...words(context.objects, 'object'),
      ]);
    case 'http':
      return unique([
        ...words(HTTP_VERBS, 'keyword'),
        ...context.objects.flatMap((name): CodeEditorCompletion[] => [
          { label: `/${name}/_search`, kind: 'object' }, { label: `/${name}/_count`, kind: 'object' }, { label: `/${name}/_mapping`, kind: 'object' },
        ]),
        { label: '_cat/indices', kind: 'object' },
        ...words(context.fields, 'field'),
        ...words(HTTP_DSL, 'keyword'),
      ]);
    default:
      return [];
  }
}
