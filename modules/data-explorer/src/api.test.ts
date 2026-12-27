// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  browseObject, cancelRequest, countObject, createSavedQuery, deleteSavedQuery, describeObject, executeDataExplorerQuery,
  explainQuery, exportRows, getAccess, getRelations, listObjects, listSavedQueries, updateSavedQuery, type Fetch, type SavedQueryInput,
} from './api';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const text = (status: number, body: string) => new Response(body, { status });
const answering = (res: () => Response) => vi.fn(async (path: string, init?: RequestInit) => (void path, void init, res())) satisfies Fetch;
const bodyOf = (f: { mock: { calls: unknown[][] } }, n = 0) => JSON.parse(String((f.mock.calls[n][1] as RequestInit).body));
const readBlob = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.readAsText(blob);
});
const abortError = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

const set = { columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 3 };
const result = { success: true, source: 's', ...set, error: null };

describe('executeDataExplorerQuery', () => {
  it('sends the options and exposes results and messages', async () => {
    const f = answering(() => json(200, { ...result, results: [set, set], messages: ['2 rows'] }));
    const out = await executeDataExplorerQuery(f, 's', 'select 1', { a: 1 }, { requestId: 'r1', statement: 2, confirmWrites: true, confirmed: false });
    expect(bodyOf(f)).toEqual({ source: 's', query: 'select 1', parameters: { a: 1 }, requestId: 'r1', statement: 2, confirmWrites: true, confirmed: false });
    expect(out).toMatchObject({ kind: 'rows', messages: ['2 rows'] });
    expect(out.kind === 'rows' && out.results).toHaveLength(2);
  });
  it('builds one result set from the top-level fields of an older server, and no messages', async () => {
    const out = await executeDataExplorerQuery(answering(() => json(200, result)), 's', 'q', undefined, {});
    expect(out).toMatchObject({ kind: 'rows', messages: [], results: [set] });
  });
  it('keeps the legacy call as it was (no extra fields sent)', async () => {
    const f = answering(() => json(200, result));
    await executeDataExplorerQuery(f, 's', 'q');
    expect(bodyOf(f)).toEqual({ source: 's', query: 'q' });
  });
  it('passes the signal and gives cancelled for an aborted fetch', async () => {
    const controller = new AbortController();
    const f = vi.fn(async (_p: string, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      controller.abort();
      throw abortError();
    });
    expect(await executeDataExplorerQuery(f, 's', 'q', undefined, { signal: controller.signal })).toEqual({ kind: 'cancelled' });
  });
  it('gives failed for a network error', async () => {
    const f = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await executeDataExplorerQuery(f, 's', 'q', undefined, {})).toEqual({ kind: 'failed', message: 'Failed to fetch' });
  });
  it.each(['cancelled', 'timeout', 'single_statement', 'not_supported', 'unknown_object', 'read_only'] as const)('refuses with the code %s', async (code) => {
    const out = await executeDataExplorerQuery(answering(() => json(200, { ...result, success: false, error: 'no', errorCode: code })), 's', 'q', undefined, {});
    expect(out).toEqual({ kind: 'refused', code, message: 'no' });
  });
  it('gives the statements to confirm', async () => {
    const confirmation = { statements: [{ statement: 'delete from t', kind: 'delete', object: 't', estimatedRows: 4 }] };
    const out = await executeDataExplorerQuery(
      answering(() => json(200, { ...result, success: false, error: 'confirm', errorCode: 'confirmation_required', confirmation })), 's', 'q', undefined, {},
    );
    expect(out).toEqual({ kind: 'refused', code: 'confirmation_required', message: 'confirm', confirmation });
  });
  it('keeps the token of the confirmation, and sends it back with the parameter types and never confirmed', async () => {
    const confirmation = { statements: [{ statement: 'delete from t', kind: 'delete' }], token: 'v1.abc.def.ghi' };
    const out = await executeDataExplorerQuery(
      answering(() => json(200, { ...result, success: false, error: 'confirm', errorCode: 'confirmation_required', confirmation })), 's', 'q', undefined, {},
    );
    expect(out).toMatchObject({ kind: 'refused', confirmation: { token: 'v1.abc.def.ghi' } });
    const f = answering(() => json(200, result));
    await executeDataExplorerQuery(f, 's', 'q @a', { a: '123456789012345678901' }, { confirmationToken: 'v1.abc.def.ghi', parameterTypes: { a: 'integer' } });
    expect(bodyOf(f)).toEqual({ source: 's', query: 'q @a', parameters: { a: '123456789012345678901' }, parameterTypes: { a: 'integer' }, confirmationToken: 'v1.abc.def.ghi' });
  });
  it('sends parameterTypes only with parameters, on execute, explain and export', async () => {
    const f = answering(() => json(200, result));
    await executeDataExplorerQuery(f, 's', 'q', undefined, { parameterTypes: { a: 'integer' } });
    expect(bodyOf(f)).toEqual({ source: 's', query: 'q' });
    const g = answering(() => json(200, { plan: [] }));
    await explainQuery(g, 's', 'q @a', { a: '1' }, 'r', undefined, { a: 'decimal' });
    expect(bodyOf(g)).toEqual({ source: 's', query: 'q @a', parameters: { a: '1' }, parameterTypes: { a: 'decimal' }, requestId: 'r' });
  });
  it('keeps the results so far of a batch that failed', async () => {
    const out = await executeDataExplorerQuery(answering(() => json(200, { ...result, success: false, error: 'boom', results: [set] })), 's', 'q', undefined, {});
    expect(out).toMatchObject({ kind: 'failed', message: 'boom', results: [set] });
  });
  it('403 and 429 are refusals, 404 unknown source too', async () => {
    expect(await executeDataExplorerQuery(answering(() => json(403, { error: 'no' })), 's', 'q', undefined, {})).toMatchObject({ kind: 'refused', code: 'forbidden' });
    expect(await executeDataExplorerQuery(answering(() => json(429, { error: 'slow' })), 's', 'q', undefined, {})).toMatchObject({ kind: 'refused', code: 'rate_limited' });
    expect(await executeDataExplorerQuery(answering(() => json(404, { error: "Unknown data source: 'x'" })), 's', 'q', undefined, {})).toMatchObject({ kind: 'refused', code: 'unknown_source' });
  });
});

type Op = { name: string; run: (f: Fetch, signal?: AbortSignal) => Promise<{ kind: string }>; ok: unknown };

const input: SavedQueryInput = { name: 'n', query: 'q', shared: false };
const ops: Op[] = [
  { name: 'listObjects', run: (f, s) => listObjects(f, 's', {}, s), ok: { source: 's', items: [] } },
  { name: 'describeObject', run: (f, s) => describeObject(f, 's', 'o', s), ok: { source: 's', fields: [] } },
  { name: 'browseObject', run: (f, s) => browseObject(f, 's', { object: 'o' }, s), ok: { success: true, source: 's', error: null, ...set, size: 50 } },
  { name: 'countObject', run: (f, s) => countObject(f, 's', 'o', s), ok: { source: 's', object: 'o', count: 3, estimated: false } },
  { name: 'explainQuery', run: (f, s) => explainQuery(f, 's', 'q', undefined, 'r', s), ok: { source: 's', format: 'text', text: 'x', raw: null } },
  { name: 'exportRows', run: (f, s) => exportRows(f, { source: 's', query: 'q', format: 'csv' }, s), ok: 'a\n1\n' },
  { name: 'listSavedQueries', run: (f, s) => listSavedQueries(f, {}, s), ok: { items: [], total: 0 } },
  { name: 'createSavedQuery', run: (f, s) => createSavedQuery(f, input, s), ok: { id: '1' } },
  { name: 'updateSavedQuery', run: (f, s) => updateSavedQuery(f, '1', { ...input, version: 1 }, s), ok: { id: '1' } },
  { name: 'deleteSavedQuery', run: (f, s) => deleteSavedQuery(f, '1', s), ok: '' },
];

describe.each(ops)('$name outcomes', ({ run, ok, name }) => {
  const reply = (status: number, body: unknown) => (typeof body === 'string' ? text(status, body) : json(status, body));
  it('ok on 200 (204 for a delete)', async () => {
    const out = await run(answering(() => (name === 'deleteSavedQuery' ? new Response(null, { status: 204 }) : reply(200, ok))));
    expect(out.kind).toBe('ok');
  });
  it('400 missing fields is failed with the status and the message', async () => {
    expect(await run(answering(() => json(400, { error: 'source is required' })))).toEqual({ kind: 'failed', message: 'source is required', status: 400 });
  });
  it('403 is forbidden', async () => {
    expect(await run(answering(() => json(403, { error: 'forbidden: missing permission' })))).toMatchObject({ kind: 'refused', code: 'forbidden' });
  });
  it('404 unknown source is unknown_source', async () => {
    expect(await run(answering(() => json(404, { error: "Unknown data source: 'x'" })))).toMatchObject({ kind: 'refused', code: 'unknown_source' });
  });
  it('404 unknown object is unknown_object', async () => {
    expect(await run(answering(() => json(404, { error: 'nope', errorCode: 'unknown_object' })))).toMatchObject({ kind: 'refused', code: 'unknown_object' });
  });
  it('429 is rate_limited', async () => {
    expect(await run(answering(() => json(429, { error: 'rate_limited: 5 per 60s' })))).toMatchObject({ kind: 'refused', code: 'rate_limited' });
  });
  it('400 with an errorCode on a GET route is a refusal with that code', async () => {
    expect(await run(answering(() => json(400, { error: 'not supported', errorCode: 'not_supported' })))).toEqual({ kind: 'refused', code: 'not_supported', message: 'not supported' });
  });
  it('an HTML error page gives its text, never throws', async () => {
    expect(await run(answering(() => text(502, '<html><body><h1>Bad Gateway</h1></body></html>')))).toMatchObject({ kind: 'failed', status: 502 });
  });
  it('a network error is failed', async () => {
    expect(await run(vi.fn(async () => { throw new TypeError('Failed to fetch'); }))).toEqual({ kind: 'failed', message: 'Failed to fetch' });
  });
  it('an aborted request is cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await run(vi.fn(async () => { throw abortError(); }), controller.signal)).toEqual({ kind: 'cancelled' });
  });
});

describe('the routes', () => {
  it('listObjects builds the query string', async () => {
    const f = answering(() => json(200, { source: 'a b', items: [], total: 0 }));
    await listObjects(f, 'a b', { namespace: 'public', q: ' us ', page: 2, size: 25 });
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/objects?source=a%20b&namespace=public&q=us&page=2&size=25');
    await listObjects(f, 's', { cursor: 'c1', size: 10 });
    expect(f.mock.calls[1][0]).toBe('/api/qcli/data-explorer/objects?source=s&cursor=c1&size=10');
  });
  it('describeObject encodes the object (an odd name is only ever a parameter)', async () => {
    const f = answering(() => json(200, { source: 's' }));
    await describeObject(f, 's', 'x"; DROP&a.b');
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/objects/describe?source=s&object=x%22%3B%20DROP%26a.b');
  });
  it('browseObject, countObject and explainQuery post their bodies', async () => {
    const f = answering(() => json(200, { source: 's', object: 'o', count: 1, estimated: true }));
    await browseObject(f, 's', { object: 'o', page: 2, sort: { field: 'id', descending: true }, requestId: 'r' });
    await countObject(f, 's', 'o');
    await explainQuery(f, 's', 'q', { a: 1 }, 'r');
    expect(bodyOf(f, 0)).toEqual({ source: 's', object: 'o', page: 2, sort: { field: 'id', descending: true }, requestId: 'r' });
    expect(bodyOf(f, 1)).toEqual({ source: 's', object: 'o' });
    expect(bodyOf(f, 2)).toEqual({ source: 's', query: 'q', parameters: { a: 1 }, requestId: 'r' });
  });
  it('browse answers success: false with a code as a refusal (200 like execute)', async () => {
    const out = await browseObject(answering(() => json(200, { success: false, error: 'not supported', errorCode: 'not_supported' })), 's', { object: 'o' });
    expect(out).toEqual({ kind: 'refused', code: 'not_supported', message: 'not supported' });
  });
  it('explain answers { error, errorCode } as a refusal', async () => {
    const out = await explainQuery(answering(() => json(200, { error: 'writes are not allowed', errorCode: 'read_only' })), 's', 'delete from t');
    expect(out).toEqual({ kind: 'refused', code: 'read_only', message: 'writes are not allowed' });
  });
  it('browse and explain keep the codes cancelled and timeout', async () => {
    expect(await browseObject(answering(() => json(200, { success: false, error: 'x', errorCode: 'timeout' })), 's', { object: 'o' })).toMatchObject({ code: 'timeout' });
    expect(await explainQuery(answering(() => json(200, { error: 'x', errorCode: 'cancelled' })), 's', 'q')).toMatchObject({ code: 'cancelled' });
  });
});

describe('cancelRequest', () => {
  it('posts the id and resolves on 204', async () => {
    const f = answering(() => new Response(null, { status: 204 }));
    await expect(cancelRequest(f, 'r1')).resolves.toBeUndefined();
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/cancel');
    expect(bodyOf(f)).toEqual({ requestId: 'r1' });
  });
  it('is quiet on 404, other statuses and network errors', async () => {
    await expect(cancelRequest(answering(() => json(404, { error: 'unknown request' })), 'r')).resolves.toBeUndefined();
    await expect(cancelRequest(answering(() => json(500, { error: 'x' })), 'r')).resolves.toBeUndefined();
    await expect(cancelRequest(vi.fn(async () => { throw new TypeError('offline'); }), 'r')).resolves.toBeUndefined();
  });
});

describe('exportRows', () => {
  it('gives the blob, the limit and the file name', async () => {
    const f = answering(() => new Response('a\n1\n', { status: 200, headers: { 'X-Qcli-Export-Max-Rows': '100000', 'Content-Disposition': 'attachment; filename="rows.csv"' } }));
    const out = await exportRows(f, { source: 's', object: 'o', format: 'csv', requestId: 'r' });
    expect(bodyOf(f)).toEqual({ source: 's', object: 'o', format: 'csv', requestId: 'r' });
    expect(out.kind === 'ok' && out.data.maxRows).toBe(100000);
    expect(out.kind === 'ok' && out.data.filename).toBe('rows.csv');
    expect(out.kind === 'ok' && (await readBlob(out.data.blob))).toBe('a\n1\n');
  });
  it('reads an encoded file name, and falls back to export.<format> and a null limit', async () => {
    const encoded = await exportRows(answering(() => new Response('x', { headers: { 'Content-Disposition': "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.json" } })), { source: 's', query: 'q', format: 'json' });
    expect(encoded.kind === 'ok' && encoded.data.filename).toBe('résumé.json');
    const bare = await exportRows(answering(() => new Response('x')), { source: 's', query: 'q', format: 'ndjson' });
    expect(bare).toMatchObject({ kind: 'ok', data: { filename: 'export.ndjson', maxRows: null } });
  });
  it('a failure after the headers (the server drops the connection) is a failure, and the part that came is not a file', async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('id\n1\n2\n')); },
      pull(controller) { controller.error(new TypeError('network error')); },
    });
    const out = await exportRows(answering(() => new Response(broken, { status: 200, headers: { 'Content-Disposition': 'attachment; filename="rows.csv"' } })), { source: 's', query: 'q', format: 'csv' });
    expect(out).toMatchObject({ kind: 'failed' });
    expect(out.kind === 'ok').toBe(false);
  });
  it('a 403 (no export permission) is forbidden', async () => {
    expect(await exportRows(answering(() => json(403, { error: 'forbidden' })), { source: 's', query: 'q', format: 'csv' })).toMatchObject({ kind: 'refused', code: 'forbidden' });
  });

  it('a 200 JSON refusal (not_supported, single_statement, masked_column) is a refusal, never a file', async () => {
    for (const code of ['not_supported', 'single_statement', 'masked_column'] as const) {
      const out = await exportRows(answering(() => json(200, { success: false, error: `no: ${code}`, errorCode: code })), { source: 's', query: 'q', format: 'csv' });
      expect(out).toMatchObject({ kind: 'refused', code, message: `no: ${code}` });
    }
    expect(await exportRows(answering(() => json(200, { success: false, error: 'boom' })), { source: 's', query: 'q', format: 'ndjson' })).toMatchObject({ kind: 'failed', message: 'boom' });
    expect(await exportRows(answering(() => json(200, { error: 'boom' })), { source: 's', query: 'q', format: 'csv' })).toMatchObject({ kind: 'failed', message: 'boom' });
  });
  it('a JSON export is told from a JSON refusal by Content-Disposition: attachment', async () => {
    const disposition = { 'Content-Disposition': 'attachment; filename="rows.json"' };
    const real = await exportRows(answering(() => json(200, [{ a: 1 }, { a: 2 }], disposition)), { source: 's', query: 'q', format: 'json' });
    expect(real).toMatchObject({ kind: 'ok', data: { filename: 'rows.json', records: 2 } });
    const refused = await exportRows(answering(() => json(200, { success: false, error: 'x', errorCode: 'not_supported' })), { source: 's', query: 'q', format: 'json' });
    expect(refused).toMatchObject({ kind: 'refused', code: 'not_supported' });
    // Without the header an array body is still a file (an older server)
    expect(await exportRows(answering(() => json(200, [{ a: 1 }])), { source: 's', query: 'q', format: 'json' })).toMatchObject({ kind: 'ok', data: { records: 1 } });
  });
  it('counts the records while it reads the body in chunks (the file is the whole body)', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode('a,b\n1,"é\n2"\n3,x\n');
        for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
        controller.close();
      },
    });
    const out = await exportRows(answering(() => new Response(body, { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="r.csv"' } })), { source: 's', query: 'q', format: 'csv' });
    expect(out.kind === 'ok' && out.data.records).toBe(2);
    expect(out.kind === 'ok' && (await readBlob(out.data.blob))).toBe('a,b\n1,"é\n2"\n3,x\n');
  });
  it('counts through the blob when the response has no readable body', async () => {
    const res = { ok: true, status: 200, headers: new Headers({ 'Content-Disposition': 'attachment' }), body: null, blob: async () => new Blob(['a\n1\n2\n']), text: async () => '' } as unknown as Response;
    const out = await exportRows(async () => res, { source: 's', query: 'q', format: 'csv' });
    expect(out).toMatchObject({ kind: 'ok', data: { records: 2 } });
  });
});

describe('saved queries', () => {
  it('lists with the filters in the query string', async () => {
    const f = answering(() => json(200, { items: [], total: 0 }));
    await listSavedQueries(f, { source: 's', q: 'x y', scope: 'shared', page: 1, size: 20 });
    await listSavedQueries(f);
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/saved-queries?source=s&q=x%20y&scope=shared&page=1&size=20');
    expect(f.mock.calls[1][0]).toBe('/api/qcli/data-explorer/saved-queries');
  });
  it('creates, updates (PUT with the version) and deletes', async () => {
    const f = answering(() => json(200, { id: 'a/b' }));
    await createSavedQuery(f, input);
    await updateSavedQuery(f, 'a/b', { ...input, version: 3 });
    await deleteSavedQuery(f, 'a/b');
    expect(f.mock.calls.map((c) => [c[0], (c[1] as RequestInit).method])).toEqual([
      ['/api/qcli/data-explorer/saved-queries', 'POST'],
      ['/api/qcli/data-explorer/saved-queries/a%2Fb', 'PUT'],
      ['/api/qcli/data-explorer/saved-queries/a%2Fb', 'DELETE'],
    ]);
    expect(bodyOf(f, 1)).toEqual({ ...input, version: 3 });
  });
  it('409 is a conflict on update (and delete)', async () => {
    expect(await updateSavedQuery(answering(() => json(409, { error: 'changed' })), '1', { ...input, version: 1 })).toEqual({ kind: 'conflict' });
    expect(await deleteSavedQuery(answering(() => json(409, { error: 'x' })), '1')).toEqual({ kind: 'conflict' });
  });
  it('404 on update or delete is failed with the status; 403 for a shared write is forbidden', async () => {
    expect(await deleteSavedQuery(answering(() => json(404, { error: 'unknown saved query' })), '1')).toEqual({ kind: 'failed', message: 'unknown saved query', status: 404 });
    expect(await createSavedQuery(answering(() => json(403, { error: 'data:manage required' })), { ...input, shared: true })).toMatchObject({ kind: 'refused', code: 'forbidden' });
  });
});

describe('getRelations', () => {
  const answer = { source: 's', truncated: false, objects: [], relations: [] };
  it('asks for the source, the schema, the search and the limit, encoded', async () => {
    const f = answering(() => json(200, answer));
    expect(await getRelations(f, 'my db', { namespace: 'sales', q: ' a&b ', limit: 50 })).toEqual({ kind: 'ok', data: answer });
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/relations?source=my%20db&namespace=sales&q=a%26b&limit=50');
  });
  it('sends only the source by default', async () => {
    const f = answering(() => json(200, answer));
    await getRelations(f, 's');
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/relations?source=s');
  });
  it('refuses with the server code and fails on a network error', async () => {
    expect(await getRelations(answering(() => json(400, { error: 'no', errorCode: 'not_supported' })), 's')).toEqual({ kind: 'refused', code: 'not_supported', message: 'no' });
    expect(await getRelations(answering(() => json(403, { error: 'no' })), 's')).toMatchObject({ kind: 'refused', code: 'forbidden' });
    expect(await getRelations(answering(() => json(404, { error: "Unknown data source: 'x'" })), 'x')).toMatchObject({ kind: 'refused', code: 'unknown_source' });
    const f = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await getRelations(f, 's')).toEqual({ kind: 'failed', message: 'Failed to fetch' });
  });
});

describe('getAccess', () => {
  const answer = { source: 's', account: { name: 'a' }, server: { product: 'P', version: '1' }, readOnlySource: true, summary: { read: 'all', write: 'none', ddl: 'no', admin: 'no' }, objects: { items: [], total: 0 }, notes: [] };
  it('asks for a page (1-based), a size, a search and a refresh', async () => {
    const f = answering(() => json(200, answer));
    expect(await getAccess(f, 's', { page: 2, size: 25, q: 'ord', refresh: true })).toEqual({ kind: 'ok', data: answer });
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/access?source=s&page=2&size=25&q=ord&refresh=true');
  });
  it('sends only the source by default, and no refresh=false', async () => {
    const f = answering(() => json(200, answer));
    await getAccess(f, 's', { refresh: false });
    expect(f.mock.calls[0][0]).toBe('/api/qcli/data-explorer/access?source=s');
  });
  it('refuses and cancels like the other calls', async () => {
    expect(await getAccess(answering(() => json(429, { error: 'slow' })), 's')).toMatchObject({ kind: 'refused', code: 'rate_limited' });
    const controller = new AbortController();
    const f = vi.fn(async () => { controller.abort(); throw abortError(); });
    expect(await getAccess(f, 's', {}, controller.signal)).toEqual({ kind: 'cancelled' });
  });
});
