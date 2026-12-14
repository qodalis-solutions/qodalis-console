import { describe, expect, it } from 'vitest';
import { createApi } from '@qodalis/console-kit';
import { articleQueryString, bulkArticles, bulkComments, fetchSource, getArticles, getComments, restoreRevision, updateArticle } from './api';

function recorder(answer: unknown = {}) {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createApi(async (path, init) => {
    calls.push({ path, init });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  return { api, calls };
}

describe('articleQueryString', () => {
  it('leaves out empty filters and trims the rest', () => {
    expect(articleQueryString({ status: '', q: ' rates ', tag: 'ecb', page: 2, size: 20 })).toBe('tag=ecb&q=rates&page=2&size=20');
    expect(articleQueryString({})).toBe('');
  });

  it('sends taxonomies as taxonomy.<key>=<value>, one per value', () => {
    expect(articleQueryString({ taxonomy: { countries: ['MD', 'RO'] } })).toBe('taxonomy.countries=MD&taxonomy.countries=RO');
  });
});

describe('content api', () => {
  it('lists articles with the filters in the query', async () => {
    const { api, calls } = recorder({ items: [], total: 0 });
    await getArticles(api, { status: 'draft', kind: 'link', sort: '-publishedAt', page: 1, size: 20 });
    expect(calls[0].path).toBe('/api/v1/qcli/content/articles?status=draft&kind=link&sort=-publishedAt&page=1&size=20');
  });

  it('saves with the revision in the body', async () => {
    const { api, calls } = recorder({});
    await updateArticle(api, 'a/1', { kind: 'article', title: 'T', revision: 4 });
    expect(calls[0].path).toBe('/api/v1/qcli/content/articles/a%2F1');
    expect(calls[0].init?.method).toBe('PUT');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ kind: 'article', title: 'T', revision: 4 });
  });

  it('posts the bulk actions with ids', async () => {
    const { api, calls } = recorder({ updated: 2 });
    await bulkArticles(api, ['a', 'b'], 'hide');
    await bulkComments(api, ['c'], 'spam');
    expect(calls.map(c => c.path)).toEqual(['/api/v1/qcli/content/articles/bulk', '/api/v1/qcli/content/comments/bulk']);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ids: ['a', 'b'], action: 'hide' });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ ids: ['c'], action: 'spam' });
  });

  it('restores a revision, fetches a source and filters comments', async () => {
    const { api, calls } = recorder({});
    await restoreRevision(api, 'a1', 2);
    await fetchSource(api, 'ecb');
    await getComments(api, { status: 'pending', articleId: 'a1', page: 1, size: 10 });
    expect(calls.map(c => [c.init?.method, c.path])).toEqual([
      ['POST', '/api/v1/qcli/content/articles/a1/revisions/2/restore'],
      ['POST', '/api/v1/qcli/content/sources/ecb/fetch'],
      ['GET', '/api/v1/qcli/content/comments?status=pending&articleId=a1&page=1&size=10'],
    ]);
  });
});
