import { describe, expect, it } from 'vitest';
import { createApi } from '@qodalis/console-kit';
import * as A from './api';
import { errorBody } from './api';
import { dataset, form, page, siteServer, type Options } from './test/server';

const setup = (options: Options = {}) => {
  const fake = siteServer(options);
  return { ...fake, api: createApi(fake.server) };
};
const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (err) {
    return errorBody(err);
  }
  throw new Error('expected a refusal');
};
const home = { id: 'p1', slug: '', path: '/', title: 'Home' } as const;
const withHome = (...rest: ReturnType<typeof page>[]) => [page('p1', home), ...rest];

describe('site dataCollections', () => {
  it('saves a de-duplicated list and refuses a bad name on the field', async () => {
    const { api, state } = setup();
    expect(state.sites[0].dataCollections).toEqual([]);
    const saved = await A.updateSite(api, 's1', { dataCollections: ['content/articles', 'content/articles', 'datasets/people'] });
    expect(saved.dataCollections).toEqual(['content/articles', 'datasets/people']);
    const bad = await refusal(A.updateSite(api, 's1', { dataCollections: ['Bad Name'] }));
    expect([bad?.status, bad?.field]).toEqual([400, 'dataCollections']);
  });

  it('needs site:admin when the fake says the caller lacks it', async () => {
    const { api } = setup({ adminOnlyDataCollections: true });
    const denied = await refusal(A.updateSite(api, 's1', { dataCollections: ['content/articles'] }));
    expect([denied?.status, denied?.code]).toEqual([403, 'forbidden']);
    expect((await A.updateSite(api, 's1', { title: 'New' })).title).toBe('New');
  });
});

describe('collections and rows', () => {
  it('lists the offered collections sorted, with allowed from the site, and loops the pages', async () => {
    const { api } = setup({ sites: [{ ...setupSite(), dataCollections: ['content/articles'] }] });
    const first = await A.getDataCollections(api, 's1', { page: 1, size: 1 });
    expect([first.total, first.items.map(c => c.id)]).toEqual([2, ['content/articles']]);
    const all = await A.getAllDataCollections(api, 's1');
    expect(all.map(c => [c.id, c.allowed])).toEqual([['content/articles', true], ['datasets/people', false]]);
    expect(all[0]).toMatchObject({ source: 'content', collection: 'articles', keyField: 'slug' });
    expect(all[0].fields.map(f => f.name)).toEqual(['title', 'slug', 'excerpt', 'body', 'coverUrl', 'publishedAt', 'tags']);
    expect(all[1].keyField).toBeNull();
  });

  it('offers a form with public fields and the data sets, and allows the forms of the site itself', async () => {
    const { api } = setup({ forms: [form('F1', { fields: [{ name: 'name', label: 'Name', type: 'text', required: true }], publicFields: ['name'] })], datasets: [dataset('sales', { keyField: 'id' })] });
    const all = await A.getAllDataCollections(api, 's1');
    expect(all.map(c => c.id)).toEqual(['content/articles', 'datasets/people', 'datasets/sales', 'forms/f1']);
    expect(all.find(c => c.id === 'forms/f1')).toMatchObject({ allowed: true, keyField: 'id' });
    expect(all.find(c => c.id === 'datasets/sales')?.allowed).toBe(false);
  });

  it('answers sample rows with a limit, for allowed collections only', async () => {
    const { api, calls } = setup({ sites: [{ ...setupSite(), dataCollections: ['content/articles'] }] });
    const some = await A.getSampleRows(api, 's1', 'content/articles', 2);
    expect(some).toMatchObject({ collection: 'content/articles', keyField: 'slug' });
    expect(some.rows.map(r => r.slug)).toEqual(['hello', 'second']);
    expect(calls[0].body).toEqual({ collection: 'content/articles', limit: 2 });
    expect((await A.getSampleRows(api, 's1', 'content/articles')).rows).toHaveLength(3);
    const denied = await refusal(A.getSampleRows(api, 's1', 'datasets/people'));
    expect([denied?.status, denied?.code, denied?.field]).toEqual([400, 'collection_not_allowed', 'collection']);
    const limit = await refusal(A.getSampleRows(api, 's1', 'content/articles', 51));
    expect([limit?.status, limit?.field]).toEqual([400, 'limit']);
  });

  it('answers 503 source_unavailable when the source is down', async () => {
    const { api } = setup({ sites: [{ ...setupSite(), dataCollections: ['content/articles'] }], dataDown: ['content/articles'] });
    const down = await refusal(A.getSampleRows(api, 's1', 'content/articles'));
    expect([down?.status, down?.code]).toEqual([503, 'source_unavailable']);
  });

  it('puts the allowed collections and the page kinds into the bundle', async () => {
    const { api } = setup({
      sites: [{ ...setupSite(), dataCollections: ['content/articles'] }],
      pages: withHome(page('p2', { kind: 'item', itemCollection: 'content/articles', path: '/[key]', slug: 'article' })),
    });
    const { bundle } = await A.getDraftBundle(api, 's1');
    expect(Object.keys(bundle.collections ?? {})).toEqual(['content/articles']);
    expect(bundle.collections?.['content/articles']).toMatchObject({ label: 'Articles', keyField: 'slug' });
    expect(bundle.pages.map(p => [p.id, p.kind, p.itemCollection])).toEqual([['p1', 'page', null], ['p2', 'item', 'content/articles']]);
  });
});

describe('data sets', () => {
  it('lists, creates, reads, updates and deletes', async () => {
    const { api } = setup();
    expect((await A.getDatasets(api)).total).toBe(0);
    const created = await A.createDataset(api, { id: 'people', name: 'People', source: 'main', query: ' SELECT 1 ', fields: [{ name: 'id', type: 'number' }, { name: 'name', label: 'Name', type: 'text' }], keyField: 'id' });
    expect(created).toMatchObject({ id: 'people', query: 'SELECT 1', keyField: 'id', collection: 'datasets/people' });
    expect(created.fields).toEqual([{ name: 'id', label: 'id', type: 'number' }, { name: 'name', label: 'Name', type: 'text' }]);
    expect((await A.getDatasets(api, { page: 1, size: 10 })).items.map(d => d.id)).toEqual(['people']);
    expect((await A.getDataset(api, 'people')).name).toBe('People');
    const updated = await A.updateDataset(api, 'people', { name: 'Everyone' });
    expect([updated.name, updated.query, updated.keyField]).toEqual(['Everyone', 'SELECT 1', 'id']);
    await A.deleteDataset(api, 'people');
    expect((await refusal(A.getDataset(api, 'people')))?.status).toBe(404);
  });

  it('refuses a duplicate id (409 conflict), an unknown source and a bad key field', async () => {
    const { api } = setup({ datasets: [dataset('a')] });
    const input = { id: 'a', name: 'A', source: 'main', query: 'SELECT 1', fields: [{ name: 'x', type: 'text' as const }] };
    const dup = await refusal(A.createDataset(api, input));
    expect([dup?.status, dup?.code]).toEqual([409, 'conflict']);
    const source = await refusal(A.createDataset(api, { ...input, id: 'b', source: 'nope' }));
    expect([source?.status, source?.code, source?.field]).toEqual([400, 'unknown_source', 'source']);
    const key = await refusal(A.createDataset(api, { ...input, id: 'b', keyField: 'zzz' }));
    expect([key?.status, key?.field]).toEqual([400, 'keyField']);
  });

  it('tests a query for columns and rows, and refuses a failing one and an unknown source', async () => {
    const { api } = setup();
    const ok = await A.testDataset(api, { source: 'main', query: 'SELECT id, name FROM people' });
    expect(ok.columns).toEqual(['id', 'name']);
    expect(ok.rows[0]).toEqual({ id: 1, name: 'Ann' });
    const failed = await refusal(A.testDataset(api, { source: 'main', query: 'FAIL' }));
    expect([failed?.status, failed?.code, failed?.field]).toEqual([400, 'query_failed', 'query']);
    expect((await refusal(A.testDataset(api, { source: 'x', query: 'q' })))?.code).toBe('unknown_source');
  });

  it('answers 409 no_data_explorer for every route without the explorer', async () => {
    const { api } = setup({ explorer: false });
    const codes = [
      await refusal(A.getDatasets(api)),
      await refusal(A.getDataset(api, 'a')),
      await refusal(A.createDataset(api, { id: 'a', name: 'A', source: 'main', query: 'q', fields: [{ name: 'x', type: 'text' }] })),
      await refusal(A.updateDataset(api, 'a', { name: 'B' })),
      await refusal(A.deleteDataset(api, 'a')),
      await refusal(A.testDataset(api, { source: 'main', query: 'q' })),
    ].map(e => [e?.status, e?.code]);
    expect(codes).toEqual(Array(6).fill([409, 'no_data_explorer']));
    expect((await A.getAllDataCollections(api, 's1')).map(c => c.id)).toEqual(['content/articles', 'datasets/people']);
  });

  it('lists the data explorer sources for the picker', async () => {
    const { api } = setup({ explorerSources: [{ name: 'a', kind: 'sql', readOnly: false, description: 'A' }] });
    expect(await A.getDataExplorerSources(api)).toEqual([{ name: 'a', kind: 'sql', readOnly: false, description: 'A' }]);
  });
});

describe('item pages', () => {
  const allowed = { ...setupSite(), dataCollections: ['content/articles', 'datasets/people'] };
  const start = (...pages: ReturnType<typeof page>[]) => setup({ sites: [allowed], pages: withHome(...pages) });

  it('creates an item page at <parent path>/[key] and shows kind and itemCollection in the list', async () => {
    const { api } = start(page('p2', { slug: 'blog', path: '/blog' }));
    const root = await A.createPage(api, 's1', { title: 'Article', slug: 'article', kind: 'item', itemCollection: 'content/articles' });
    expect([root.kind, root.itemCollection, root.path]).toEqual(['item', 'content/articles', '/[key]']);
    const nested = await A.createPage(api, 's1', { title: 'Post', slug: 'post', parentId: 'p2', kind: 'item', itemCollection: 'content/articles' });
    expect(nested.path).toBe('/blog/[key]');
    const list = await A.getAllPages(api, 's1');
    expect(list.find(p => p.id === nested.id)).toMatchObject({ kind: 'item', itemCollection: 'content/articles' });
    expect(list.find(p => p.id === 'p2')).toMatchObject({ kind: 'page', itemCollection: null });
  });

  it('allows one item page per parent (item_page_exists on create, kind change and move)', async () => {
    const { api } = start(page('p2', { slug: 'blog', path: '/blog' }), page('p3', { slug: 'a', path: '/a', parentId: 'p2' }), page('p4', { slug: 'item', path: '/blog/[key]', parentId: 'p2', kind: 'item', itemCollection: 'content/articles' }));
    const created = await refusal(A.createPage(api, 's1', { title: 'Second', parentId: 'p2', kind: 'item', itemCollection: 'content/articles' }));
    expect([created?.status, created?.code, created?.field]).toEqual([409, 'item_page_exists', 'kind']);
    const changed = await refusal(A.updatePage(api, 'p3', { revision: 1, kind: 'item', itemCollection: 'content/articles' }));
    expect([changed?.status, changed?.code, changed?.field]).toEqual([409, 'item_page_exists', 'kind']);
    const root = await A.createPage(api, 's1', { title: 'Root item', slug: 'root-item', kind: 'item', itemCollection: 'content/articles' });
    const moved = await refusal(A.movePage(api, root.id, 'p2', 0));
    expect([moved?.status, moved?.code, moved?.field]).toEqual([409, 'item_page_exists', 'parentId']);
  });

  it('refuses the home page, a page with children, and children under an item page', async () => {
    const { api } = start(page('p2', { slug: 'blog', path: '/blog' }), page('p3', { slug: 'a', path: '/blog/a', parentId: 'p2' }), page('p4', { slug: 'item', path: '/[key]', kind: 'item', itemCollection: 'content/articles' }));
    const homeItem = await refusal(A.updatePage(api, 'p1', { revision: 1, kind: 'item', itemCollection: 'content/articles' }));
    expect([homeItem?.status, homeItem?.code]).toEqual([400, 'home_page']);
    const parent = await refusal(A.updatePage(api, 'p2', { revision: 1, kind: 'item', itemCollection: 'content/articles' }));
    expect([parent?.status, parent?.code]).toEqual([409, 'has_children']);
    const under = await refusal(A.createPage(api, 's1', { title: 'Under', parentId: 'p4' }));
    expect([under?.status, under?.code, under?.field]).toEqual([400, 'invalid_parent', 'parentId']);
    const moved = await refusal(A.movePage(api, 'p3', 'p4', 0));
    expect([moved?.status, moved?.code]).toEqual([400, 'invalid_parent']);
    const underHome = await refusal(A.createPage(api, 's1', { title: 'Under home', parentId: 'p1' }));
    expect([underHome?.status, underHome?.code]).toEqual([400, 'home_page']);
  });

  it('checks the collection: required, unknown, not allowed, no key field', async () => {
    const { api } = start();
    const codeOf = async (input: Partial<A.PageCreate>) => {
      const e = await refusal(A.createPage(api, 's1', { title: 'X', kind: 'item', ...input }));
      return [e?.status, e?.code, e?.errors?.map(x => [x.path, x.code])];
    };
    expect(await codeOf({})).toEqual([400, 'invalid_document', [['itemCollection', 'required']]]);
    expect(await codeOf({ itemCollection: 'content/nope' })).toEqual([400, 'invalid_document', [['itemCollection', 'unknown_collection']]]);
    expect(await codeOf({ itemCollection: 'datasets/people' })).toEqual([400, 'invalid_document', [['itemCollection', 'not_an_item_collection']]]);
    expect((await refusal(A.createPage(api, 's1', { title: 'X', kind: 'nope' as never })))?.field).toBe('kind');
    const notAllowed = setup({ pages: withHome() });
    expect((await refusal(A.createPage(notAllowed.api, 's1', { title: 'X', kind: 'item', itemCollection: 'content/articles' })))?.errors?.[0].code).toBe('unknown_collection');
  });

  it('turns a page into an item page and back, resetting the collection', async () => {
    const { api } = start(page('p2', { slug: 'blog', path: '/blog' }));
    const item = await A.updatePage(api, 'p2', { revision: 1, kind: 'item', itemCollection: 'content/articles' });
    expect([item.kind, item.itemCollection, item.path]).toEqual(['item', 'content/articles', '/[key]']);
    const back = await A.updatePage(api, 'p2', { revision: 2, kind: 'page' });
    expect([back.kind, back.itemCollection, back.path]).toEqual(['page', null, '/blog']);
  });
});

describe('form public fields and approved submissions', () => {
  it('saves publicFields, drops removed fields, refuses unknown names and more than 30', async () => {
    const { api } = setup();
    const fields = [{ name: 'name', label: 'Name', type: 'text' as const, required: false }, { name: 'email', label: 'Email', type: 'email' as const, required: true }];
    const base = { name: 'F', fields, submitLabel: 'Send', successMessage: 'ok', errorMessage: 'no', consentLabel: null, notify: false, retentionDays: 0 };
    const created = await A.createForm(api, 's1', { ...base, publicFields: ['name'] });
    expect(created.publicFields).toEqual(['name']);
    expect((await A.createForm(api, 's1', base)).publicFields).toEqual([]);
    const kept = await A.updateForm(api, created.id, { ...base, fields: [fields[1]] });
    expect(kept.publicFields).toEqual([]);
    const unknown = await refusal(A.updateForm(api, created.id, { ...base, publicFields: ['zzz'] }));
    expect([unknown?.status, unknown?.field]).toEqual([400, 'publicFields']);
    const many = await refusal(A.createForm(api, 's1', { ...base, publicFields: Array(31).fill('name') }));
    expect([many?.status, many?.field]).toEqual([400, 'publicFields']);
  });

  it('sets a submission to approved', async () => {
    expect(A.SUBMISSION_STATUSES).toEqual(['new', 'read', 'approved', 'rejected', 'spam', 'done']);
    const { api, state } = setup();
    expect((await A.setSubmissionStatus(api, 'x1', 'approved')).status).toBe('approved');
    expect(state.submissions[0].status).toBe('approved');
    expect((await refusal(A.setSubmissionStatus(api, 'x1', 'nope' as never)))?.field).toBe('status');
  });
});

function setupSite() {
  return setup().state.sites[0];
}
