// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { errorCode, failure, fileUsage, listDir, readText, removeEntries, searchFiles, statEntry, transfer, uploadOne, validName, writeText } from './api';
import { getTicket } from './tickets';
import { fakeFileServer, fakeTicket } from './fakeFileServer';
import type { FsFetch } from './types';

/**
 * The client against the literal answers of the Node server's `plugins/filesystem/CONTRACT.md` (the reference the other servers
 * are ported from), and the fake server against the same rules. A change in either that the contract does not say fails here.
 */
const answer = (status: number, body: unknown, headers: Record<string, string> = {}): FsFetch => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const file = (name = 'a.txt') => new File(['x'], name);

describe('the client reads the contract\'s answers', () => {
  it('a batch is { results }; one item worked: 200 with the failed item inside', async () => {
    const results = await transfer(answer(200, { results: [{ from: '/a', path: '/d/a' }, { from: '/b', error: 'exists', code: 'exists' }] }), 'move', ['/a', '/b'], '/d');
    expect(results.map(r => r.code)).toEqual([undefined, 'exists']);
    expect(results[0].path).toBe('/d/a');
  });

  it('a batch where every item failed has the status of the first error but is still a list of results, not a throw', async () => {
    const results = await transfer(answer(409, { results: [{ from: '/b', error: 'exists', code: 'exists' }] }), 'move', ['/b'], '/d');
    expect(results[0].code).toBe('exists');
    const missing = await removeEntries(answer(404, { results: [{ from: '/x', error: 'not found', code: 'not_found' }] }), ['/x']);
    expect(missing[0].code).toBe('not_found');
  });

  it('an empty or malformed request (400 invalid_request) is thrown with its message and code', async () => {
    await expect(transfer(answer(400, { error: 'from must be a list', code: 'invalid_request' }), 'move', [], '/d')).rejects.toMatchObject({ status: 400, body: { code: 'invalid_request' } });
  });

  it('rm: an in_use item carries usages: [{ path, usages }], read as one list with the file of each', async () => {
    const [item] = await removeEntries(answer(409, { results: [{ from: '/site', error: 'in use', code: 'in_use', usages: [
      { path: '/site/hero.png', usages: [{ plugin: 'site', label: 'Home page', link: '/x/site/pages/home' }] },
      { path: '/site/logo.png', usages: [{ plugin: 'site', label: 'Header' }, { plugin: 'blog', label: 'Post 4' }] },
    ] }] }), ['/site']);
    expect(item.code).toBe('in_use');
    expect(item.usages).toEqual([
      { plugin: 'site', label: 'Home page', link: '/x/site/pages/home', path: '/site/hero.png' },
      { plugin: 'site', label: 'Header', path: '/site/logo.png' },
      { plugin: 'blog', label: 'Post 4', path: '/site/logo.png' },
    ]);
  });

  it('rm: a deleted item is { from, path, deleted: true, warning? }', async () => {
    const [item] = await removeEntries(answer(200, { results: [{ from: '/a', path: '/a', deleted: true, warning: 'usage_unknown' }] }), ['/a']);
    expect(item).toMatchObject({ deleted: true, warning: 'usage_unknown' });
  });

  it('upload: success is { results: [{ from, path, size, etag }] }, with the stored path of a renamed file', async () => {
    const stored = await uploadOne(answer(200, { results: [{ from: 'a.txt', path: '/pics/a (2).txt', size: 1, etag: 'ab12' }] }), '/pics', file(), { conflict: 'rename' });
    expect(stored).toEqual({ from: 'a.txt', path: '/pics/a (2).txt', size: 1, etag: 'ab12' });
  });

  it('upload: a taken name is 409 with results[0].code exists, thrown with that code (the conflict prompt hangs on it)', async () => {
    const error = await uploadOne(answer(409, { results: [{ from: 'a.txt', error: 'exists', code: 'exists' }] }), '/pics', file()).catch(e => e);
    expect(errorCode(error)).toBe('exists');
    expect(error.message).toBe('exists');
  });

  it('upload: a 200 with a failed item (one of several) is that item\'s error; the legacy { path, size } answer works', async () => {
    const error = await uploadOne(answer(200, { results: [{ from: 'a', error: 'bad', code: 'invalid_name' }] }), '/', file()).catch(e => e);
    expect(errorCode(error)).toBe('invalid_name');
    expect(await uploadOne(answer(200, { path: '/f.txt', size: 3 }), '/f.txt', file())).toMatchObject({ path: '/f.txt', size: 3 });
  });

  it('413 too_large keeps its limit; 412 conflict keeps the current etag (null when gone)', async () => {
    const big = await failure(new Response(JSON.stringify({ error: 'too large', code: 'too_large', limit: 100 }), { status: 413 }));
    expect(big.body).toMatchObject({ code: 'too_large', limit: 100 });
    const gone = await writeText(answer(412, { error: 'changed', code: 'conflict', etag: null }), '/a', 'x', { ifMatch: 'e1' }).catch(e => e);
    expect(errorCode(gone)).toBe('conflict');
    expect(gone.body.etag).toBeNull();
  });

  it('cat is JSON { content } with an ETag header', async () => {
    expect(await readText(answer(200, { content: 'héllo' }, { ETag: '"abc"' }), '/a.txt')).toEqual({ content: 'héllo', etag: 'abc' });
  });

  it('ls entries have no path (built from the folder); search items have one', async () => {
    const page = await listDir(answer(200, { items: [{ name: 'a.png', type: 'file', size: 1, modified: '2026-01-01T00:00:00.000Z', etag: 'e', mime: 'image/png' }], total: 1 }), '/pics', { page: 1, size: 20 });
    expect(page.items[0].path).toBe('/pics/a.png');
    const found = await searchFiles(answer(200, { items: [{ path: '/pics/deep/b.png', name: 'b.png', type: 'file', size: 1, modified: '2026-01-01T00:00:00.000Z' }], total: 1, truncated: true }), '/pics', 'b', 1, 20);
    expect(found.items[0].path).toBe('/pics/deep/b.png');
    expect(found.truncated).toBe(true);
    expect((await statEntry(answer(200, { name: 'a.png', type: 'file', size: 1, created: 'x', modified: 'y', etag: 'e', mime: 'image/png' }), '/pics/a.png')).path).toBe('/pics/a.png');
  });

  it('usage is { items: [{ path, usages }] }', async () => {
    const map = await fileUsage(answer(200, { items: [{ path: '/a', usages: [{ plugin: 'site', label: 'Home' }] }, { path: '/b', usages: [] }] }), ['/a', '/b']);
    expect(map.get('/a')).toHaveLength(1);
    expect(map.get('/b')).toEqual([]);
  });

  it('ticket is { ticket, expiresIn }; a 404 means an older server', async () => {
    expect(await getTicket(answer(200, { ticket: 'a'.repeat(64), expiresIn: 300 }))).toBe('a'.repeat(64));
    expect(await getTicket(answer(404, { error: 'not found', code: 'not_found' }))).toBeNull();
  });

  it('name rules: code points, control characters U+0000-U+001F and U+007F-U+009F, dots and spaces', () => {
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a\u0000b', 'a\u0007b', 'a\nb', 'a\u007fb', 'a\u0085b', 'a\u009fb', ' lead', 'trail ', 'trailing.', 'x'.repeat(256), '😀'.repeat(256)]) expect(validName(bad), JSON.stringify(bad)).toBe(false);
    for (const good of ['x'.repeat(255), '😀'.repeat(100), 'with space.txt', '.dotfile', 'ünï.txt', 'a\u00a0b']) expect(validName(good), good).toBe(true);
  });
});

describe('the fake server answers as the contract says', () => {
  const seed = () => fakeFileServer([
    { path: '/d', type: 'directory' }, { path: '/d/a.txt', type: 'file', content: 'a' }, { path: '/e', type: 'directory' }, { path: '/e/a.txt', type: 'file', content: 'old' },
    { path: '/pics/hero.png', type: 'file', content: new Uint8Array(4) },
  ], { tickets: true, usages: { '/pics/hero.png': [{ plugin: 'site', label: 'Home page' }] } });
  const post = (server: ReturnType<typeof seed>, route: string, body: unknown) => server.fetch(`/api/qd/fs/${route}`, { method: 'POST', body: JSON.stringify(body) });

  it('batches are { results }; all-failed takes the first item\'s status; a mixed one is 200', async () => {
    const server = seed();
    const mixed = await post(server, 'move', { from: ['/d/a.txt', '/missing'], to: '/' });
    expect(mixed.status).toBe(200);
    const body = await mixed.json();
    expect(Object.keys(body)).toEqual(['results']);
    expect(body.results[0]).toMatchObject({ from: '/d/a.txt' });
    expect(body.results[1]).toMatchObject({ from: '/missing', code: 'not_found' });
    expect((await post(server, 'move', { from: ['/missing'], to: '/e' })).status).toBe(404);
    expect((await post(server, 'copy', { from: ['/e/a.txt'], to: '/nope' })).status).toBe(404);
    expect((await post(server, 'move', { from: [], to: '/e' })).status).toBe(400);
  });

  it('copy onto a taken name is numbered, move is `exists` unless overwrite', async () => {
    const server = seed();
    const copy = await (await post(server, 'copy', { from: ['/d/a.txt'], to: '/e' })).json();
    expect(copy.results[0].path).toBe('/e/a (2).txt');
    const move = await (await post(server, 'move', { from: ['/d/a.txt'], to: '/e' })).json();
    expect(move.results[0].code).toBe('exists');
    const over = await (await post(server, 'move', { from: ['/d/a.txt'], to: '/e', overwrite: true })).json();
    expect(over.results[0].path).toBe('/e/a.txt');
  });

  it('rm: in_use nests usages by used file, force deletes with deleted: true, usage_unknown is a warning', async () => {
    const server = seed();
    const refused = await post(server, 'rm', { paths: ['/pics'] });
    expect(refused.status).toBe(409);
    expect((await refused.json()).results[0]).toMatchObject({ code: 'in_use', usages: [{ path: '/pics/hero.png', usages: [{ plugin: 'site', label: 'Home page' }] }] });
    const forced = await (await post(server, 'rm', { paths: ['/pics'], force: true })).json();
    expect(forced.results[0]).toMatchObject({ from: '/pics', path: '/pics', deleted: true });
    const flaky = fakeFileServer([{ path: '/a.txt', type: 'file', content: 'x' }], { usageUnknown: true });
    expect((await (await post(flaky as never, 'rm', { paths: ['/a.txt'] })).json()).results[0].warning).toBe('usage_unknown');
  });

  it('upload: results carry { from, path, size, etag }; a taken name is 409 exists; rename numbers it', async () => {
    const server = seed();
    const form = (conflict: string) => { const f = new FormData(); f.append('path', '/e'); f.append('conflict', conflict); f.append('file', new File(['zz'], 'a.txt')); return f; };
    const taken = await server.fetch('/api/qd/fs/upload', { method: 'POST', body: form('fail') });
    expect(taken.status).toBe(409);
    expect((await taken.json()).results[0]).toMatchObject({ from: 'a.txt', code: 'exists' });
    const renamed = await (await server.fetch('/api/qd/fs/upload', { method: 'POST', body: form('rename') })).json();
    expect(renamed.results[0]).toMatchObject({ from: 'a.txt', path: '/e/a (2).txt', size: 2 });
    expect(renamed.results[0].etag).toBeTruthy();
  });

  it('cat is JSON { content }; a folder is 400 is_a_directory on cat and download; mkdir answers { path }; search has no kind', async () => {
    const server = seed();
    expect(await (await server.fetch('/api/qd/fs/cat?path=/d/a.txt')).json()).toEqual({ content: 'a' });
    expect((await server.fetch('/api/qd/fs/cat?path=/d')).status).toBe(400);
    const dl = await server.fetch('/api/qd/fs/download?path=/d');
    expect(dl.status).toBe(400);
    expect((await dl.json()).code).toBe('is_a_directory');
    expect(await (await post(server, 'mkdir', { path: '/x/y' })).json()).toEqual({ path: '/x/y' });
    expect(server.has('/x')).toBe(true);
    expect((await server.fetch('/api/qd/fs/search?path=/&q=%20')).status).toBe(400);
  });

  it('a ticket is 64 hex characters and counts only with inline=1; a wrong one is 401 invalid_ticket', async () => {
    const server = seed();
    const { ticket, expiresIn } = await (await server.fetch('/api/qd/fs/ticket', { method: 'POST' })).json();
    expect(ticket).toBe(fakeTicket(1));
    expect(ticket).toMatch(/^[0-9a-f]{64}$/);
    expect(expiresIn).toBe(300);
    const ok = await server.fetch(`/api/qd/fs/download?path=/d/a.txt&inline=1&ticket=${ticket}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Content-Disposition')).toBe('inline');
    expect(ok.headers.get('Content-Security-Policy')).toContain('sandbox');
    const bad = await server.fetch('/api/qd/fs/download?path=/d/a.txt&inline=1&ticket=nope');
    expect(bad.status).toBe(401);
    expect((await bad.json()).code).toBe('invalid_ticket');
    const plain = await server.fetch(`/api/qd/fs/download?path=/d/a.txt&ticket=${ticket}`);
    expect(plain.headers.get('Content-Disposition')).toContain('attachment');
  });

  it('write: neither header 428, If-None-Match * on an existing file 409, stale If-Match 412 with the current etag, JSON content must be a string', async () => {
    const server = seed();
    const put = (headers: Record<string, string>, body: unknown = { content: 'n' }) => server.fetch('/api/qd/fs/write?path=/d/a.txt', { method: 'PUT', headers, body: JSON.stringify(body) });
    expect((await put({})).status).toBe(428);
    expect((await put({ 'If-None-Match': '*' })).status).toBe(409);
    const stale = await put({ 'If-Match': '"zzz"' });
    expect(stale.status).toBe(412);
    expect((await stale.json()).etag).toBe(server.get('/d/a.txt')!.etag);
    expect((await put({ 'If-Match': `"${server.get('/d/a.txt')!.etag}"` }, { content: 1 })).status).toBe(400);
    const done = await put({ 'If-Match': `"${server.get('/d/a.txt')!.etag}"` });
    expect(done.status).toBe(200);
    expect(done.headers.get('ETag')).toBeTruthy();
  });
});
