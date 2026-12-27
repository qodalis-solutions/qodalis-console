import { describe, expect, it } from 'vitest';
import { exportRequestOf } from './exportable';
import { outcomeRun, resultSet, rowsRun, runOf } from './testUtils';

const set = resultSet(['id'], [[1]]);

describe('exportRequestOf', () => {
  it('sends the query that ran with the parameters it ran with', () => {
    const run = rowsRun([set], [], { request: { mode: 'all', text: 'SELECT * FROM t WHERE id = @id', parameters: { id: 7 } } });
    expect(exportRequestOf(run, set)).toEqual({ query: 'SELECT * FROM t WHERE id = @id', parameters: { id: 7 } });
  });
  it('sends the statement of the set, not the whole script (SQL)', () => {
    const run = rowsRun([set], [], { request: { mode: 'all', text: 'SELECT 1; SELECT 2' } });
    expect(exportRequestOf(run, { ...set, statement: 'SELECT 2' }, { language: 'sql', name: 'pg' })).toEqual({ query: 'SELECT 2' });
  });
  it('splits the script like the editor does: a ; inside a MySQL string with a backslash is not an end', () => {
    const text = "SELECT 'it\\'s; fine' AS a; SELECT 2";
    const mysql = { language: 'sql', name: 'mysql_main', dialect: 'mysql' };
    const run = rowsRun([set], [], { request: { mode: 'all', text } });
    expect(exportRequestOf(run, { ...set, statement: "SELECT 'it\\'s; fine' AS a" }, mysql)).toEqual({ query: "SELECT 'it\\'s; fine' AS a" });
    expect(exportRequestOf(run, { ...set, statement: "SELECT 'it\\'s" }, mysql)).toEqual({ query: text });
  });

  // A result set's `statement` can be a label, not a statement: Elasticsearch names its sets `hits` and `aggregations`.
  // The export always sends the text the run sent.
  describe.each([
    ['Elasticsearch search with aggregations', { language: 'elasticsearch', name: 'es' }, 'GET /products/_search\n{"size":2,"aggs":{"n":{"max":{"field":"price"}}}}', 'hits'],
    ['Elasticsearch, a label that occurs in the text', { language: 'elasticsearch', name: 'es' }, 'GET /p/_search\n{"track_total_hits":true}', 'hits'],
    ['MongoDB', { language: 'json', name: 'mongo' }, 'db.orders.find({"status":"open"})', 'orders'],
    ['Redis', { language: 'redis', name: 'redis' }, 'HGETALL user:1', 'HGETALL'],
    ['a source of an unknown language', { language: 'graphql', name: 'g' }, '{ users { id } }', 'users'],
    ['SQL whose set names something that is no statement of the text', { language: 'sql', name: 'pg' }, 'SELECT * FROM t', 'hits'],
  ])('%s', (_name, source, text, label) => {
    it('exports the text of the run, not the label of the set', () => {
      const run = rowsRun([set], [], { request: { mode: 'all', text } });
      expect(exportRequestOf(run, { ...set, statement: label }, source)).toEqual({ query: text });
      expect(exportRequestOf(run, { ...set, statement: label })).toEqual({ query: text });
    });
  });
  it('is never offered for a run that was confirmed (a confirmed write would run again)', () => {
    expect(exportRequestOf(rowsRun([set], [], { request: { mode: 'all', text: 'INSERT INTO t VALUES (1) RETURNING *', confirmed: true } }), set)).toBeUndefined();
  });
  it('is never offered for a set that has affectedRows or no columns', () => {
    const run = rowsRun([set]);
    expect(exportRequestOf(run, { ...set, affectedRows: 3 })).toBeUndefined();
    expect(exportRequestOf(run, resultSet([], []))).toBeUndefined();
    expect(exportRequestOf(run, resultSet(null, []))).toBeUndefined();
  });
  it('is offered for document rows (columns come from the keys)', () => {
    const docs = resultSet(null, [{ a: 1 }]);
    expect(exportRequestOf(rowsRun([docs]), docs)).toMatchObject({ query: 'SELECT 1' });
  });
  it('is never offered while the outcome is a question about a write or a failure', () => {
    const confirmation = outcomeRun({ kind: 'confirmation', message: 'm', confirmation: { statements: [] } });
    expect(exportRequestOf(confirmation, set)).toBeUndefined();
    expect(exportRequestOf(outcomeRun({ kind: 'failed', message: 'x', results: [set] }), set)).toBeUndefined();
    expect(exportRequestOf(runOf(), set)).toBeUndefined();
  });
});
