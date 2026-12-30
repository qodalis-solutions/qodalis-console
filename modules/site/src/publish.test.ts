import { describe, expect, it, vi } from 'vitest';
import { createApi, ApiError } from '@qodalis/console-kit';
import { json } from '@qodalis/console-kit/testing';
import { buildSite } from '@qodalis/site-engine';
import { isCode } from './api';
import { publishSite, siteChangedSince } from './publish';
import { INFO_SERVER, siteServer, type Options } from './test/server';

const CLIENT = { ...INFO_SERVER, render: 'client' as const };
const REQUEST = { publish: ['p1', 'p2'], unpublish: ['p3'], note: 'Spring launch' };

function setup(options: Options = {}, render: 'server' | 'client' = 'client') {
  const fake = siteServer({ ...options, info: { render } });
  return { ...fake, api: createApi(fake.server), info: render === 'client' ? CLIENT : INFO_SERVER };
}
const bodyOf = (calls: { method: string; path: string; body?: unknown }[], suffix: string) => calls.filter(c => c.path.endsWith(suffix));

describe('publishSite on the server', () => {
  it('posts the request to /publish and nothing else', async () => {
    const { api, info, calls } = setup({}, 'server');
    const version = await publishSite(api, info, 's1', REQUEST);
    expect(version).toMatchObject({ siteId: 's1', active: true, note: 'Spring launch' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/v1/qd/site/sites/s1/publish', body: REQUEST });
  });

  it('does not call onStep and surfaces errors unchanged', async () => {
    const onStep = vi.fn();
    const { api, info } = setup({ override: (m, r) => (r.endsWith('/publish') ? json({ error: 'nope', code: 'invalid_document' }, 400) : undefined) }, 'server');
    await expect(publishSite(api, info, 's1', REQUEST, { onStep })).rejects.toMatchObject({ status: 400 });
    expect(onStep).not.toHaveBeenCalled();
  });

  it('a server that renders on the client surfaces render_on_client', async () => {
    const { api } = setup({}, 'client');
    const err = await publishSite(api, INFO_SERVER, 's1', REQUEST).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isCode(err, 'render_on_client', 409)).toBe(true);
  });
});

describe('publishSite on the client', () => {
  it('asks for the bundle, builds it and uploads the files with the stamp', async () => {
    const { api, info, calls, bundleOf } = setup();
    const expected = buildSite(bundleOf('s1', false));
    const version = await publishSite(api, info, 's1', REQUEST);
    expect(version.active).toBe(true);
    expect(calls.map(c => `${c.method} ${c.path.replace('/api/v1/qd/site', '')}`)).toEqual(['POST /sites/s1/bundle', 'POST /sites/s1/versions']);
    expect(calls[0].body).toEqual({ publish: ['p1', 'p2'], unpublish: ['p3'] });
    const upload = calls[1].body as Record<string, unknown>;
    expect(upload).toMatchObject({ stamp: 'stamp-1', publish: ['p1', 'p2'], unpublish: ['p3'], note: 'Spring launch' });
    expect(upload.files).toEqual(expected.files);
    expect(upload.routes).toEqual(expected.routes);
  });

  it('never sends the bundle itself to the upload', async () => {
    const { api, info, calls } = setup();
    await publishSite(api, info, 's1', REQUEST);
    const upload = calls[1].body as Record<string, unknown>;
    expect(Object.keys(upload).sort()).toEqual(['files', 'note', 'publish', 'routes', 'stamp', 'unpublish', 'warnings']);
    expect(JSON.stringify(upload)).not.toContain('"bundle"');
  });

  it('never asks for the draft bundle', async () => {
    const { api, info, calls } = setup();
    await publishSite(api, info, 's1', REQUEST);
    expect(JSON.stringify(calls.map(c => c.body))).not.toContain('"draft"');
  });

  it('reports the steps in order', async () => {
    const { api, info } = setup();
    const steps: string[] = [];
    await publishSite(api, info, 's1', REQUEST, { onStep: s => steps.push(s) });
    expect(steps).toEqual(['bundle', 'build', 'upload']);
  });

  it('works without a note', async () => {
    const { api, info, calls } = setup();
    await publishSite(api, info, 's1', { publish: [], unpublish: ['p3'] });
    expect((calls[1].body as Record<string, unknown>).publish).toEqual([]);
  });

  it('redoes the whole run once after a stale upload', async () => {
    let uploads = 0;
    const { api, info, calls } = setup({
      override: (method, route) => {
        if (route.endsWith('/versions') && method === 'POST' && ++uploads === 1) return json({ error: 'changed', code: 'stale' }, 409);
        return undefined;
      },
    });
    const steps: string[] = [];
    const version = await publishSite(api, info, 's1', REQUEST, { onStep: s => steps.push(s) });
    expect(version.active).toBe(true);
    expect(calls.map(c => c.path.split('/').pop())).toEqual(['bundle', 'versions', 'bundle', 'versions']);
    expect(steps).toEqual(['bundle', 'build', 'upload', 'bundle', 'build', 'upload']);
  });

  it('throws the second stale as it is', async () => {
    const { api, info, calls } = setup({ override: (method, route) => (route.endsWith('/versions') && method === 'POST' ? json({ error: 'changed', code: 'stale' }, 409) : undefined) });
    const err = await publishSite(api, info, 's1', REQUEST).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isCode(err, 'stale', 409)).toBe(true);
    expect(bodyOf(calls, '/versions')).toHaveLength(2);
    expect(bodyOf(calls, '/bundle')).toHaveLength(2);
  });

  it('retries a stale answer of the bundle call too (code and status must match)', async () => {
    let n = 0;
    const { api, info } = setup({ override: (m, route) => (route.endsWith('/bundle') && ++n === 1 ? json({ error: 'x', code: 'stale' }, 409) : undefined) });
    await expect(publishSite(api, info, 's1', REQUEST)).resolves.toMatchObject({ active: true });
  });

  it('does not retry other errors', async () => {
    for (const [status, code] of [[409, 'conflict'], [400, 'invalid_document'], [403, 'forbidden'], [500, 'server_error'], [400, 'stale']] as const) {
      const { api, info, calls } = setup({ override: (method, route) => (route.endsWith('/versions') && method === 'POST' ? json({ error: 'x', code }, status) : undefined) });
      const err = await publishSite(api, info, 's1', REQUEST).catch((e: unknown) => e);
      expect(err).toMatchObject({ status });
      expect(bodyOf(calls, '/bundle')).toHaveLength(1);
    }
  });

  it('throws a failing bundle call unchanged and does not build or upload', async () => {
    const { api, info, calls } = setup({ override: (m, route) => (route.endsWith('/bundle') ? json({ error: 'nope', code: 'invalid_document', errors: [] }, 400) : undefined) });
    const steps: string[] = [];
    const err = await publishSite(api, info, 's1', REQUEST, { onStep: s => steps.push(s) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isCode(err, 'invalid_document', 400)).toBe(true);
    expect(steps).toEqual(['bundle']);
    expect(calls).toHaveLength(1);
  });
});

describe('siteChangedSince', () => {
  const site = { revision: 5, updatedAt: '2026-12-29T00:00:00Z' };
  it('compares the site revision with the one the version recorded', () => {
    expect(siteChangedSince(site, { siteRevision: 4, createdAt: '2026-12-31T00:00:00Z' })).toBe(true);
    expect(siteChangedSince(site, { siteRevision: 5, createdAt: '2026-12-01T00:00:00Z' })).toBe(false);
    expect(siteChangedSince(site, { siteRevision: 0, createdAt: '2026-12-31T00:00:00Z' })).toBe(true);
  });
  it('falls back to the times for a version without a revision', () => {
    expect(siteChangedSince(site, { createdAt: '2026-12-01T00:00:00Z' })).toBe(true);
    expect(siteChangedSince(site, { createdAt: '2026-12-31T00:00:00Z' })).toBe(false);
  });
});
