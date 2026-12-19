import { describe, expect, it } from 'vitest';
import { ApiError } from '@qodalis/console-kit';
import type { ExtensionApi } from '@qodalis/console-kit';
import { asPage, compileModel, exportQuery, fileNameOf, getSchema, getSources, reportListQueryString, upgradeDefinition, upgradeSource, type ReportDefinition } from './api';

const fakeApi = (routes: Record<string, unknown>) => {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const handle = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const answer = routes[path];
    if (answer instanceof ApiError) throw answer;
    if (answer === undefined) throw new ApiError(404, 'Not Found');
    return answer;
  };
  return { api: { get: handle('GET'), post: handle('POST'), put: handle('PUT'), del: handle('DELETE') } as unknown as ExtensionApi, calls };
};

describe('api helpers', () => {
  it('reads the file name of a Content-Disposition: the RFC 5987 name first', () => {
    expect(fileNameOf(`attachment; filename="a.csv"; filename*=UTF-8''r%C3%A9sum%C3%A9.csv`, 'x')).toBe('résumé.csv');
    expect(fileNameOf('attachment; filename="sales-2026-03-04-1000.csv"', 'x')).toBe('sales-2026-03-04-1000.csv');
    expect(fileNameOf('attachment; filename=plain.pdf', 'x')).toBe('plain.pdf');
    expect(fileNameOf(null, 'fallback.csv')).toBe('fallback.csv');
    expect(fileNameOf('inline', 'fallback.csv')).toBe('fallback.csv');
  });

  it('builds the export query with the parameters as JSON', () => {
    const q = new URLSearchParams(exportQuery('csv', { range: 'last-7-days', ids: [1, 2] }, 'Europe/Chisinau', { dataset: 'daily' }));
    expect(q.get('format')).toBe('csv');
    expect(JSON.parse(q.get('params')!)).toEqual({ range: 'last-7-days', ids: [1, 2] });
    expect(q.get('timeZone')).toBe('Europe/Chisinau');
    expect(q.get('dataset')).toBe('daily');
    expect(q.has('block')).toBe(false);
  });

  it('builds the list query and leaves out what is empty', () => {
    expect(reportListQueryString({})).toBe('');
    expect(reportListQueryString({ q: ' a b ', category: 'Ops', favorite: true, origin: 'code', page: 2, size: 50 })).toBe('?q=a+b&category=Ops&origin=code&favorite=true&page=2&size=50');
    expect(reportListQueryString({ favorite: false })).toBe('');
  });

  it('reads a page, or a plain list from a server that does not page that route', () => {
    expect(asPage({ items: [1, 2], total: 7 })).toEqual({ items: [1, 2], total: 7 });
    expect(asPage([1, 2, 3])).toEqual({ items: [1, 2, 3], total: 3 });
    expect(asPage(null)).toEqual({ items: [], total: 0 });
  });
});

describe('data providers (api)', () => {
  const QUERY = 'SELECT 1';

  it('converts the older dataset sources (kind) to the provider shape', () => {
    expect(upgradeSource({ kind: 'query', source: 'main', query: QUERY })).toEqual({ provider: 'data-explorer', source: 'main', query: QUERY });
    const model = { from: { table: 'users' }, columns: [{ column: 'id' }] };
    expect(upgradeSource({ kind: 'builder', source: 'main', model })).toEqual({ provider: 'data-explorer', source: 'main', model });
    expect(upgradeSource({ kind: 'handler', handler: 'sales.plans' })).toEqual({ provider: 'code', source: 'sales.plans' });
    const current = { provider: 'http', source: 'rates', query: '$.x' };
    expect(upgradeSource(current)).toBe(current);
  });

  it('upgrades a definition, and returns the same object when nothing is old', () => {
    const old = { id: 'r', datasets: [{ id: 'a', source: { kind: 'query', source: 's', query: QUERY } }, { id: 'b', source: { provider: 'code', source: 'x' } }] } as unknown as ReportDefinition;
    expect(upgradeDefinition(old).datasets.map(d => d.source)).toEqual([{ provider: 'data-explorer', source: 's', query: QUERY }, { provider: 'code', source: 'x' }]);
    const current = { id: 'r', datasets: [{ id: 'b', source: { provider: 'code', source: 'x' } }] } as unknown as ReportDefinition;
    expect(upgradeDefinition(current)).toBe(current);
  });

  it('lists the providers and the sources of every one', async () => {
    const sources = [{ provider: 'code', id: 'x', title: 'X', capabilities: { query: false, builder: false, schema: false, parameters: false } }];
    const { api } = fakeApi({ '/api/v1/qcli/reports/providers': [{ id: 'code', title: 'Code' }], '/api/v1/qcli/reports/sources': sources });
    expect(await getSources(api)).toEqual({ providers: [{ id: 'code', title: 'Code' }], sources });
  });

  it('treats the sources of an older server (providers answers 404) as the Data explorer\'s', async () => {
    const { api } = fakeApi({ '/api/v1/qcli/reports/sources': [{ name: 'main', language: 'sql', dialect: 'postgres', builder: true }, { name: 'legacy', language: 'sql', builder: false }] });
    expect(await getSources(api)).toEqual({
      providers: [{ id: 'data-explorer', title: 'Data explorer' }],
      sources: [
        { provider: 'data-explorer', id: 'main', title: 'main', language: 'sql', dialect: 'postgres', capabilities: { query: true, builder: true, schema: true, parameters: false } },
        { provider: 'data-explorer', id: 'legacy', title: 'legacy', language: 'sql', dialect: undefined, capabilities: { query: true, builder: false, schema: true, parameters: false } },
      ],
    });
  });

  it('does not hide another failure of the providers route', async () => {
    const { api } = fakeApi({ '/api/v1/qcli/reports/providers': new ApiError(500, 'boom'), '/api/v1/qcli/reports/sources': [] });
    await expect(getSources(api)).rejects.toMatchObject({ status: 500 });
  });

  it('reads the schema of a source of a provider (both encoded)', async () => {
    const { api, calls } = fakeApi({ '/api/v1/qcli/reports/sources/data-explorer/my%20db%2Fx/schema': { tables: [{ name: 'users', columns: [] }] } });
    expect(await getSchema(api, 'data-explorer', 'my db/x')).toEqual([{ name: 'users', columns: [] }]);
    expect(calls).toHaveLength(1);
  });

  it('compiles with provider and source, and reads `query` and `language` (the older `sql` too)', async () => {
    const model = { from: { table: 'users' }, columns: [{ column: 'id' }] };
    const { api, calls } = fakeApi({ '/api/v1/qcli/reports/compile': { query: 'SELECT id FROM users', language: 'sql', parameters: { p0: 1 } } });
    expect(await compileModel(api, 'data-explorer', 'main', model)).toEqual({ query: 'SELECT id FROM users', language: 'sql', parameters: { p0: 1 } });
    expect(calls[0].body).toEqual({ provider: 'data-explorer', source: 'main', model });
    const old = fakeApi({ '/api/v1/qcli/reports/compile': { sql: 'SELECT 1', parameters: {} } });
    expect(await compileModel(old.api, 'data-explorer', 'main', model)).toEqual({ query: 'SELECT 1', language: 'sql', parameters: {} });
  });
});
