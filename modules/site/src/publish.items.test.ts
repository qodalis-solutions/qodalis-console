import { describe, expect, it, vi } from 'vitest';
import { createApi } from '@qodalis/console-kit';
import * as engine from '@qodalis/site-engine';
import { publishSite } from './publish';
import { INFO_SERVER, page, siteServer, site } from './test/server';

vi.mock('@qodalis/site-engine', async orig => {
  const actual = await orig<typeof import('@qodalis/site-engine')>();
  return { ...actual, buildSite: vi.fn(actual.buildSite) };
});

const CLIENT = { ...INFO_SERVER, render: 'client' as const };

const setup = (collections = ['content/articles']) =>
  siteServer({
    info: { render: 'client' },
    sites: [site('s1', { homePageId: 'p1', dataCollections: collections })],
    pages: [
      page('p1', { slug: '', path: '/', title: 'Home', state: 'published' }),
      page('p2', { slug: 'blog', path: '/blog', title: 'Blog', childCount: 1, state: 'published' }),
      page('p3', { slug: 'post', path: '/blog/[key]', title: 'Post', parentId: 'p2', kind: 'item', itemCollection: 'content/articles', state: 'published' }),
    ],
  });

describe('publishSite with item pages on the client', () => {
  it('builds the bundle of the server unchanged and uploads a [key] file and route', async () => {
    const fake = setup();
    const api = createApi(fake.server);
    await publishSite(api, CLIENT, 's1', { publish: ['p1', 'p2', 'p3'], unpublish: [] });
    const bundle = vi.mocked(engine.buildSite).mock.calls.at(-1)![0];
    // what the server returned, with the collections and the page kind
    expect(bundle).toEqual(fake.bundleOf('s1', false));
    expect(Object.keys(bundle.collections ?? {})).toContain('content/articles');
    expect(bundle.pages.find(p => p.id === 'p3')).toMatchObject({ kind: 'item', itemCollection: 'content/articles', path: '/blog/post' });
    const upload = fake.calls.find(c => c.path.endsWith('/versions'))!.body as { files: Array<{ path: string }>; routes: Array<{ pageId: string; path: string }> };
    expect(upload.files.some(f => f.path.endsWith('/[key]'))).toBe(true);
    expect(upload.routes).toContainEqual({ pageId: 'p3', path: '/blog/[key]' });
  });

  it('shows what the engine refuses (a collection the site may not use) as an error', async () => {
    const fake = setup([]);
    const api = createApi(fake.server);
    vi.mocked(engine.buildSite).mockImplementationOnce(() => {
      throw new Error('the page Post shows a collection the site may not use');
    });
    await expect(publishSite(api, CLIENT, 's1', { publish: ['p3'], unpublish: [] })).rejects.toThrow(/collection the site may not use/);
    expect(fake.calls.some(c => c.path.endsWith('/versions'))).toBe(false);
  });
});
