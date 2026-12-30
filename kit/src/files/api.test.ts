import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../extension/defineExtension';
import {
  baseName, errorCode, fileUsage, listDir, listRoots, normalizePath, parentOf, pathIn, readText, removeEntries, transfer, uploadOne, validName, writeText,
} from './api';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('paths and names', () => {
  it('normalizes, joins and splits paths', () => {
    expect(normalizePath('\\a\\b//c/')).toBe('/a/b/c');
    expect(normalizePath('/')).toBe('/');
    expect(pathIn('/', 'x.txt')).toBe('/x.txt');
    expect(pathIn('/a/b/', 'x.txt')).toBe('/a/b/x.txt');
    expect(parentOf('/a/b/x.txt')).toBe('/a/b');
    expect(parentOf('/x.txt')).toBe('/');
    expect(baseName('/a/b/x.txt')).toBe('x.txt');
  });

  it.each([
    ['photo.jpg', true], ['a b', true], ['', false], ['.', false], ['..', false], ['a/b', false], ['a\\b', false], [' lead', false],
    ['trail ', false], ['dot.', false], ['bad\u0000', false], ['tab\t', false], ['x'.repeat(255), true], ['x'.repeat(256), false],
  ])('name %j is %s', (name, ok) => expect(validName(name)).toBe(ok));
});

describe('listRoots', () => {
  it('reads `{ items }`', async () => {
    const roots = [{ path: '/data', name: 'Data', writable: true }];
    expect(await listRoots(async () => json({ items: roots }))).toEqual(roots);
  });
  it('falls back to one writable root on a server without /roots (404), but not on other failures', async () => {
    expect(await listRoots(async () => json({ error: 'nf' }, 404))).toEqual([{ path: '/', name: '/', writable: true }]);
    await expect(listRoots(async () => json({ error: 'boom' }, 500))).rejects.toBeInstanceOf(ApiError);
  });
});

describe('listDir', () => {
  it('sends paging, sort, filter and kind, and returns `{ items, total }` with paths', async () => {
    const fetch = vi.fn(async () => json({ items: [{ name: 'a.png', type: 'file', size: 1, modified: '2026-01-01T00:00:00Z', etag: 'x', mime: 'image/png' }], total: 31 }));
    const page = await listDir(fetch, '/pics', { page: 2, size: 20, q: ' a ', sort: 'size', dir: 'desc', kind: 'image', hidden: true });
    const url = new URL(fetch.mock.calls[0][0] as string, 'http://x');
    expect(Object.fromEntries(url.searchParams)).toEqual({ path: '/pics', page: '2', size: '20', q: 'a', sort: 'size', dir: 'desc', kind: 'image', hidden: '1' });
    expect(page.total).toBe(31);
    expect(page.items[0].path).toBe('/pics/a.png');
  });

  it('serves an old server (the whole folder as `{ entries }`) by filtering, ordering and cutting here', async () => {
    const entries = [
      { name: 'b.txt', type: 'file', size: 5, modified: '2026-01-02T00:00:00Z' },
      { name: '.secret', type: 'file', size: 1, modified: '2026-01-01T00:00:00Z' },
      { name: 'zdir', type: 'directory', size: 0, modified: '2026-01-01T00:00:00Z' },
      { name: 'a.txt', type: 'file', size: 9, modified: '2026-01-03T00:00:00Z' },
    ];
    const fetch = async () => json({ entries });
    expect((await listDir(fetch, '/', { page: 1, size: 10 })).items.map(e => e.name)).toEqual(['zdir', 'a.txt', 'b.txt']);
    expect((await listDir(fetch, '/', { page: 1, size: 10, hidden: true })).items.map(e => e.name)).toEqual(['zdir', '.secret', 'a.txt', 'b.txt']);
    expect((await listDir(fetch, '/', { page: 1, size: 10, sort: 'size', dir: 'desc' })).items.map(e => e.name)).toEqual(['zdir', 'a.txt', 'b.txt']);
    const second = await listDir(fetch, '/', { page: 2, size: 2 });
    expect(second.total).toBe(3);
    expect(second.items.map(e => e.name)).toEqual(['b.txt']);
  });
});

describe('readText and writeText', () => {
  it('reads the text with the ETag header without quotes', async () => {
    const fetch = async () => new Response('plain body', { headers: { 'Content-Type': 'text/plain', ETag: '"abc"' } });
    expect(await readText(fetch, '/a.txt')).toEqual({ content: 'plain body', etag: 'abc' });
    const asJson = async () => json({ content: 'from json' }, 200, { ETag: 'W/"def"' });
    expect(await readText(asJson, '/a.txt')).toEqual({ content: 'from json', etag: 'def' });
  });

  it('throws the server’s code for a file too large or not text', async () => {
    const error = await readText(async () => json({ error: 'too big', code: 'too_large' }, 413), '/a.log').catch(e => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(413);
    expect(errorCode(error)).toBe('too_large');
  });

  it('writes with If-Match (quoted) or If-None-Match: *, never neither', async () => {
    const fetch = vi.fn(async () => json({ etag: 'n', size: 3, modified: 'x' }));
    await writeText(fetch, '/a.txt', 'abc', { ifMatch: 'e1' });
    expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ 'If-Match': '"e1"' });
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({ content: 'abc' });
    expect(fetch.mock.calls[0][1]?.method).toBe('PUT');
    await writeText(fetch, '/new.txt', 'abc', { ifNoneMatch: true });
    expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'If-None-Match': '*' });
  });

  it('a 412 carries the current etag in its body', async () => {
    const error = await writeText(async () => json({ error: 'changed', code: 'conflict', etag: 'cur' }, 412), '/a.txt', 'x', { ifMatch: 'old' }).catch(e => e);
    expect(error.status).toBe(412);
    expect(errorCode(error)).toBe('conflict');
    expect(error.body.etag).toBe('cur');
  });
});

describe('transfer, remove, usage', () => {
  it('moves and copies several paths with a result each', async () => {
    const fetch = vi.fn(async () => json({ items: [{ from: '/a', path: '/d/a' }, { from: '/b', error: 'exists', code: 'exists' }] }));
    const results = await transfer(fetch, 'move', ['/a', '/b'], '/d', true);
    expect(fetch.mock.calls[0][0]).toBe('/api/qd/fs/move');
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({ from: ['/a', '/b'], to: '/d', overwrite: true });
    expect(results[1].code).toBe('exists');
  });

  it('remove returns per-item results, with the usages of an in_use refusal, even on a 409', async () => {
    const items = [{ from: '/a.png', error: 'in use', code: 'in_use', usages: [{ plugin: 'site', label: 'Site Home: 2 pages', link: '/site/1' }] }, { from: '/b.png', path: '/b.png' }];
    const fetch = vi.fn(async () => json({ items }, 409));
    const results = await removeEntries(fetch, ['/a.png', '/b.png'], { recursive: true });
    expect(results).toEqual(items);
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({ paths: ['/a.png', '/b.png'], recursive: true });
  });

  it('a refusal without items (403) is thrown', async () => {
    await expect(removeEntries(async () => json({ error: 'no' }, 403), ['/a'])).rejects.toMatchObject({ status: 403 });
  });

  it('reads usages by path', async () => {
    const usage = await fileUsage(async () => json({ items: [{ path: '/a.png', usages: [{ plugin: 'site', label: 'Site X: 1 page' }] }, { path: '/b.png', usages: [] }] }), ['/a.png', '/b.png']);
    expect(usage.get('/a.png')).toEqual([{ plugin: 'site', label: 'Site X: 1 page' }]);
    expect(usage.get('/b.png')).toEqual([]);
  });
});

describe('uploadOne', () => {
  it('posts the file with the folder, the conflict choice and the relative path of a dropped folder', async () => {
    const fetch = vi.fn(async (_p: string, init?: RequestInit) => json({ items: [{ path: `/up/${((init!.body as FormData).get('file') as File).name}` }] }));
    const result = await uploadOne(fetch, '/up', new File(['x'], 'a.png'), { conflict: 'rename', relativePath: 'album/a.png' });
    const form = fetch.mock.calls[0][1]!.body as FormData;
    expect(Object.fromEntries([...form.entries()].filter(([k]) => k !== 'file'))).toEqual({ path: '/up', conflict: 'rename', relativePath: 'album/a.png' });
    expect(result.path).toBe('/up/a.png');
  });

  it('turns a per-file error of a 200 answer into a thrown error with its code', async () => {
    const error = await uploadOne(async () => json({ items: [{ error: 'exists', code: 'exists' }] }), '/up', new File(['x'], 'a.png')).catch(e => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(errorCode(error)).toBe('exists');
  });
});
