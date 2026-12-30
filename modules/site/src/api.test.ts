import { describe, expect, it } from 'vitest';
import { ApiError, createApi } from '@qodalis/console-kit';
import * as A from './api';

const B = '/api/v1/qd/site';

interface Call { path: string; init?: RequestInit }
function recorder(answer: unknown = { items: [], total: 0 }, status = 200) {
  const calls: Call[] = [];
  const fetcher = async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { api: createApi(fetcher), fetcher, calls };
}
const bodyOf = (call: Call) => JSON.parse(String(call.init?.body));
const methodOf = (call: Call) => call.init?.method ?? 'GET';

describe('reads', () => {
  it('has the fixed paths for info, catalog and stats', async () => {
    const { api, calls } = recorder({});
    await A.getInfo(api);
    await A.getCatalog(api);
    await A.getStats(api);
    expect(calls.map(c => c.path)).toEqual([`${B}/info`, `${B}/catalog`, `${B}/stats`]);
  });

  it('lists sites with the paging in the query and leaves empty values out', async () => {
    const { api, calls } = recorder();
    await A.getSites(api);
    await A.getSites(api, { page: 2, size: 50 });
    expect(calls[0].path).toBe(`${B}/sites`);
    expect(calls[1].path).toBe(`${B}/sites?page=2&size=50`);
  });

  it('encodes ids in the path', async () => {
    const { api, calls } = recorder({});
    await A.getSite(api, 'a/b c');
    await A.getPage(api, 'p#1');
    await A.getVersion(api, 'v?1');
    expect(calls.map(c => c.path)).toEqual([`${B}/sites/a%2Fb%20c`, `${B}/pages/p%231`, `${B}/versions/v%3F1`]);
  });

  it('lists pages with parent, state, q and paging; the empty parent means the root and is left out like the other empty values', async () => {
    const { api, calls } = recorder();
    await A.getPages(api, 's1');
    await A.getPages(api, 's1', { parent: 'p1', state: 'draft', q: 'ab c', page: 3, size: 10 });
    await A.getPages(api, 's1', { state: '' });
    expect(calls[0].path).toBe(`${B}/sites/s1/pages`);
    expect(calls[1].path).toBe(`${B}/sites/s1/pages?parent=p1&state=draft&q=ab+c&page=3&size=10`);
    expect(calls[2].path).toBe(`${B}/sites/s1/pages`);
  });

  it('reads revisions, one revision, and lists with paging', async () => {
    const { api, calls } = recorder({});
    await A.getRevisions(api, 'p1', { page: 1, size: 20 });
    await A.getRevision(api, 'p1', 4);
    expect(calls.map(c => c.path)).toEqual([`${B}/pages/p1/revisions?page=1&size=20`, `${B}/pages/p1/revisions/4`]);
  });

  it('lists versions, menus, forms, redirects, submissions and media with paging', async () => {
    const { api, calls } = recorder();
    const p = { page: 2, size: 5 };
    await A.getVersions(api, 's1', p);
    await A.getMenus(api, 's1', p);
    await A.getForms(api, 's1', p);
    await A.getRedirects(api, 's1', p);
    await A.getSubmissions(api, 'f1', { ...p, status: 'new' });
    await A.getSubmissions(api, 'f1', { status: '' });
    await A.getMedia(api, 's1', { ...p, q: 'logo' });
    await A.getMedia(api, 's1');
    expect(calls.map(c => c.path)).toEqual([
      `${B}/sites/s1/versions?page=2&size=5`,
      `${B}/sites/s1/menus?page=2&size=5`,
      `${B}/sites/s1/forms?page=2&size=5`,
      `${B}/sites/s1/redirects?page=2&size=5`,
      `${B}/forms/f1/submissions?status=new&page=2&size=5`,
      `${B}/forms/f1/submissions`,
      `${B}/sites/s1/media?q=logo&page=2&size=5`,
      `${B}/sites/s1/media`,
    ]);
    expect(calls.every(c => methodOf(c) === 'GET')).toBe(true);
  });

  it('reads the usage of a media file', async () => {
    const { api, calls } = recorder({ pages: [], site: false });
    await A.getMediaUsage(api, 'm1');
    expect(calls[0].path).toBe(`${B}/media/m1/usage`);
  });

  it('fetches all pages of a list in pages of 100', async () => {
    const calls: string[] = [];
    const api = createApi(async path => {
      calls.push(path);
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page'));
      const items = Array.from({ length: page === 1 ? 100 : 20 }, (_, i) => ({ id: `${page}-${i}` }));
      return new Response(JSON.stringify({ items, total: 120 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    expect(await A.getAllSites(api)).toHaveLength(120);
    expect(calls).toEqual([`${B}/sites?page=1&size=100`, `${B}/sites?page=2&size=100`]);
    calls.length = 0;
    await A.getAllPages(api, 's1');
    await A.getAllMenus(api, 's1');
    await A.getAllForms(api, 's1');
    await A.getAllMedia(api, 's1');
    expect(calls.map(c => c.split('?')[0])).toEqual([
      `${B}/sites/s1/pages`, `${B}/sites/s1/pages`, `${B}/sites/s1/menus`, `${B}/sites/s1/menus`, `${B}/sites/s1/forms`, `${B}/sites/s1/forms`, `${B}/sites/s1/media`, `${B}/sites/s1/media`,
    ]);
  });
});

describe('writes', () => {
  it('creates, updates and deletes a site', async () => {
    const { api, calls } = recorder({});
    await A.createSite(api, { name: 'N', pathPrefix: '/x', hosts: ['a.example'] });
    await A.updateSite(api, 's/1', { title: 'T', indexable: false });
    await A.deleteSite(api, 's1');
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([`POST ${B}/sites`, `PUT ${B}/sites/s%2F1`, `DELETE ${B}/sites/s1`]);
    expect(bodyOf(calls[0])).toEqual({ name: 'N', pathPrefix: '/x', hosts: ['a.example'] });
    expect(bodyOf(calls[1])).toEqual({ title: 'T', indexable: false });
    expect(calls[2].init?.body).toBeUndefined();
  });

  it('creates, saves, moves, duplicates, deletes and restores pages', async () => {
    const { api, calls } = recorder({});
    const document = { version: 1 as const, blocks: [] };
    await A.createPage(api, 's1', { title: 'T', slug: 't', parentId: 'p1', layout: 'narrow', document });
    await A.updatePage(api, 'p1', { title: 'T2', revision: 3 });
    await A.movePage(api, 'p1', 'p9', 2);
    await A.duplicatePage(api, 'p1');
    await A.deletePage(api, 'p1');
    await A.restoreRevision(api, 'p1', 2);
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([
      `POST ${B}/sites/s1/pages`,
      `PUT ${B}/pages/p1`,
      `POST ${B}/pages/p1/move`,
      `POST ${B}/pages/p1/duplicate`,
      `DELETE ${B}/pages/p1`,
      `POST ${B}/pages/p1/revisions/2/restore`,
    ]);
    expect(bodyOf(calls[0])).toEqual({ title: 'T', slug: 't', parentId: 'p1', layout: 'narrow', document });
    expect(bodyOf(calls[1])).toEqual({ title: 'T2', revision: 3 });
    expect(bodyOf(calls[2])).toEqual({ parentId: 'p9', position: 2 });
    expect(calls[3].init?.body).toBeUndefined();
  });

  it('publishes on the server, asks for bundles and uploads builds', async () => {
    const { api, calls } = recorder({});
    await A.publishOnServer(api, 's1', { publish: ['p1'], unpublish: ['p2'], note: 'n' });
    await A.getBundle(api, 's1', { publish: ['p1'], unpublish: [] });
    await A.getDraftBundle(api, 's1');
    await A.uploadBuild(api, 's1', { stamp: 'st', publish: ['p1'], unpublish: [], note: 'n', files: [{ path: '/', contentType: 'text/html', content: '<p>' }], routes: [{ pageId: 'p1', path: '/' }] });
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([`POST ${B}/sites/s1/publish`, `POST ${B}/sites/s1/bundle`, `POST ${B}/sites/s1/bundle`, `POST ${B}/sites/s1/versions`]);
    expect(bodyOf(calls[0])).toEqual({ publish: ['p1'], unpublish: ['p2'], note: 'n' });
    expect(bodyOf(calls[1])).toEqual({ publish: ['p1'], unpublish: [] });
    expect(bodyOf(calls[2])).toEqual({ draft: true });
    expect(bodyOf(calls[3])).toEqual({ stamp: 'st', publish: ['p1'], unpublish: [], note: 'n', files: [{ path: '/', contentType: 'text/html', content: '<p>' }], routes: [{ pageId: 'p1', path: '/' }] });
  });

  it('activates and deletes versions', async () => {
    const { api, calls } = recorder({});
    await A.activateVersion(api, 'v1');
    await A.deleteVersion(api, 'v1');
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([`POST ${B}/versions/v1/activate`, `DELETE ${B}/versions/v1`]);
  });

  it('creates, updates and deletes menus, forms and redirects', async () => {
    const { api, calls } = recorder({});
    const items = [{ label: 'Home', link: { type: 'url' as const, url: '/' } }];
    const form: A.FormInput = { name: 'F', fields: [], submitLabel: 'S', successMessage: 'ok', errorMessage: 'no', consentLabel: null, notify: true, retentionDays: 30 };
    await A.createMenu(api, 's1', { name: 'M', items });
    await A.updateMenu(api, 'mn1', { name: 'M2', items });
    await A.deleteMenu(api, 'mn1');
    await A.createForm(api, 's1', form);
    await A.updateForm(api, 'f1', form);
    await A.deleteForm(api, 'f1');
    await A.createRedirect(api, 's1', { fromPath: '/a', toPath: '/b' });
    await A.deleteRedirect(api, 'r1');
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([
      `POST ${B}/sites/s1/menus`, `PUT ${B}/menus/mn1`, `DELETE ${B}/menus/mn1`,
      `POST ${B}/sites/s1/forms`, `PUT ${B}/forms/f1`, `DELETE ${B}/forms/f1`,
      `POST ${B}/sites/s1/redirects`, `DELETE ${B}/redirects/r1`,
    ]);
    expect(bodyOf(calls[0])).toEqual({ name: 'M', items });
    expect(bodyOf(calls[1])).toEqual({ name: 'M2', items });
    expect(bodyOf(calls[3])).toEqual(form);
    expect(bodyOf(calls[6])).toEqual({ fromPath: '/a', toPath: '/b' });
  });

  it('patches and deletes submissions, updates and deletes media', async () => {
    const { api, calls } = recorder({});
    await A.setSubmissionStatus(api, 'x1', 'spam');
    await A.deleteSubmission(api, 'x1');
    await A.updateMedia(api, 'm1', { alt: 'Logo' });
    await A.deleteMedia(api, 'm1');
    expect(calls.map(c => `${methodOf(c)} ${c.path}`)).toEqual([`PATCH ${B}/submissions/x1`, `DELETE ${B}/submissions/x1`, `PUT ${B}/media/m1`, `DELETE ${B}/media/m1`]);
    expect(bodyOf(calls[0])).toEqual({ status: 'spam' });
    expect(bodyOf(calls[2])).toEqual({ alt: 'Logo' });
  });

  it('sends JSON bodies with the JSON content type', async () => {
    const { api, calls } = recorder({});
    await A.createRedirect(api, 's1', { fromPath: '/a', toPath: '/b' });
    expect(new Headers(calls[0].init?.headers).get('Content-Type')).toBe('application/json');
  });
});

describe('uploadMedia', () => {
  const file = new File(['png'], 'logo.png', { type: 'image/png' });

  it('sends multipart with file, alt, width and height', async () => {
    const { fetcher, calls } = recorder({ id: 'm9' }, 201);
    const media = await A.uploadMedia(fetcher, 's/1', file, 'The logo', { width: 640, height: 480 });
    expect(media).toEqual({ id: 'm9' });
    expect(calls[0].path).toBe(`${B}/sites/s%2F1/media`);
    expect(calls[0].init?.method).toBe('POST');
    const form = calls[0].init?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect((form.get('file') as File).name).toBe('logo.png');
    expect(form.get('alt')).toBe('The logo');
    expect(form.get('width')).toBe('640');
    expect(form.get('height')).toBe('480');
    expect(new Headers(calls[0].init?.headers).has('Content-Type')).toBe(false);
  });

  it('leaves width and height out when the size is null or absent', async () => {
    const { fetcher, calls } = recorder({ id: 'm9' }, 201);
    await A.uploadMedia(fetcher, 's1', file, '', null);
    await A.uploadMedia(fetcher, 's1', file, 'x');
    for (const call of calls) {
      const form = call.init?.body as FormData;
      expect(form.has('width')).toBe(false);
      expect(form.has('height')).toBe(false);
      expect(form.has('file')).toBe(true);
    }
    expect((calls[0].init?.body as FormData).get('alt')).toBe('');
  });

  it('throws an ApiError with the body of a refusal', async () => {
    const { fetcher } = recorder({ error: 'Too large', code: 'too_large' }, 413);
    const err = await A.uploadMedia(fetcher, 's1', file, '').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 413, body: { code: 'too_large' } });
    expect(A.isCode(err, 'too_large', 413)).toBe(true);
  });
});

describe('exports', () => {
  it('returns the zip of a version as a Blob', async () => {
    const calls: Call[] = [];
    const fetcher = async (path: string, init?: RequestInit) => {
      calls.push({ path, init });
      return new Response(new Blob(['zip-bytes']), { status: 200, headers: { 'Content-Type': 'application/zip' } });
    };
    const blob = await A.exportVersion(fetcher, 'v/1');
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob.text()).toBe('zip-bytes');
    expect(calls[0].path).toBe(`${B}/versions/v%2F1/export`);
    expect((calls[0].init?.headers as Record<string, string>).Accept).toBe('*/*');
  });

  it('returns the submissions CSV as a Blob', async () => {
    const calls: Call[] = [];
    const fetcher = async (path: string, init?: RequestInit) => {
      calls.push({ path, init });
      return new Response('id,email\n', { status: 200, headers: { 'Content-Type': 'text/csv' } });
    };
    const blob = await A.exportSubmissions(fetcher, 'f1');
    expect(await blob.text()).toBe('id,email\n');
    expect(calls[0].path).toBe(`${B}/forms/f1/submissions/export`);
  });

  it('throws an ApiError on a failure, with the status and the body', async () => {
    const json = (body: unknown, status: number) => async () => new Response(JSON.stringify(body), { status });
    const forbidden = await A.exportVersion(json({ error: 'forbidden: missing permission site:admin', code: 'forbidden' }, 403), 'v1').catch((e: unknown) => e);
    expect(forbidden).toBeInstanceOf(ApiError);
    expect(forbidden).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    const plain = await A.exportSubmissions(async () => new Response('boom', { status: 500, statusText: 'Server Error' }), 'f1').catch((e: unknown) => e);
    expect(plain).toBeInstanceOf(ApiError);
    expect(plain).toMatchObject({ status: 500, body: 'boom' });
    const empty = await A.exportSubmissions(async () => new Response(null, { status: 404 }), 'f1').catch((e: unknown) => e);
    expect(empty).toMatchObject({ status: 404 });
  });
});

describe('errorBody and isCode', () => {
  const err = (status: number, body?: unknown) => new ApiError(status, 'msg', body);

  it('reads the body of an ApiError with its status', () => {
    expect(A.errorBody(err(409, { error: 'x', code: 'in_use', usage: { pages: [], site: true } }))).toEqual({ error: 'x', code: 'in_use', usage: { pages: [], site: true }, status: 409 });
    expect(A.errorBody(err(400, { code: 'invalid_field', field: 'slug' }))).toMatchObject({ field: 'slug', status: 400 });
  });

  it('gives just the status when the body is not an object', () => {
    expect(A.errorBody(err(500, 'text'))).toEqual({ status: 500 });
    expect(A.errorBody(err(500))).toEqual({ status: 500 });
    expect(A.errorBody(err(502, null))).toEqual({ status: 502 });
  });

  it('is null for what is not an HTTP error', () => {
    expect(A.errorBody(new Error('x'))).toBeNull();
    expect(A.errorBody(null)).toBeNull();
    expect(A.errorBody(undefined)).toBeNull();
    expect(A.errorBody('boom')).toBeNull();
  });

  it('matches code and, when given, status', () => {
    const e = err(409, { code: 'stale' });
    expect(A.isCode(e, 'stale')).toBe(true);
    expect(A.isCode(e, 'stale', 409)).toBe(true);
    expect(A.isCode(e, 'stale', 400)).toBe(false);
    expect(A.isCode(e, 'conflict')).toBe(false);
    expect(A.isCode(new Error('x'), 'stale')).toBe(false);
    expect(A.isCode(err(409), 'stale')).toBe(false);
  });
});
