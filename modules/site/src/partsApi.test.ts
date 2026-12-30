import { describe, expect, it } from 'vitest';
import { createApi } from '@qodalis/console-kit';
import * as A from './api';
import { errorBody } from './api';
import { page, part, site, siteServer, type Options } from './test/server';

const setup = (options: Options = {}) => {
  const fake = siteServer(options);
  return { ...fake, api: createApi(fake.server) };
};
type Setup = ReturnType<typeof setup>;
const fails = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (err) {
    return errorBody(err)!;
  }
  throw new Error('the call did not fail');
};
const names = (s: Setup, kind?: A.PartKind) => s.state.parts.filter(p => !kind || p.kind === kind).map(p => p.name);
const doc = (...parts: string[]) => ({ version: 1 as const, blocks: parts.map((id, i) => ({ id: `b${i}`, type: 'shared', settings: { part: id } })) });

describe('part routes of the fake (parity with the server)', () => {
  it('lists the parts of a site without their document: name in code unit order, then id; kind and q filters; paging', async () => {
    const s = setup({ parts: [
      part('c', { name: 'beta', kind: 'shared' }), part('b', { name: 'Zed', kind: 'header' }), part('a', { name: 'alpha', kind: 'header' }),
      part('d', { name: 'Alpha', kind: 'header' }), part('e', { name: 'other', siteId: 's2', kind: 'header' }), part('f', { name: 'alpha', kind: 'footer' }),
    ] });
    const all = await A.getParts(s.api, 's1');
    expect(all.total).toBe(5);
    // code unit order: upper case before lower case; the same name by id
    expect(all.items.map(p => p.id)).toEqual(['d', 'b', 'a', 'f', 'c']);
    expect(all.items[0]).not.toHaveProperty('document');
    expect((await A.getParts(s.api, 's1', { kind: 'header' })).items.map(p => p.id)).toEqual(['d', 'b', 'a']);
    expect((await A.getParts(s.api, 's1', { q: ' ALPHA ' })).items.map(p => p.id)).toEqual(['d', 'a', 'f']);
    const second = await A.getParts(s.api, 's1', { kind: 'header', page: 2, size: 2 });
    expect(second).toMatchObject({ total: 3 });
    expect(second.items.map(p => p.id)).toEqual(['a']);
    expect(await fails(s.api.get(`${A.API}/sites/s1/parts?kind=banner`))).toMatchObject({ status: 400, code: 'invalid_kind', field: 'kind' });
    expect(await fails(s.api.get(`${A.API}/sites/nope/parts`))).toMatchObject({ status: 404 });
  });

  it('getAllParts reads the pages of one kind', async () => {
    const parts = Array.from({ length: 120 }, (_, i) => part(`p${String(i).padStart(3, '0')}`, { name: `N${String(i).padStart(3, '0')}`, kind: i < 110 ? 'snippet' : 'header' }));
    const s = setup({ parts });
    expect(await A.getAllParts(s.api, 's1', 'snippet')).toHaveLength(110);
    expect(await A.getAllParts(s.api, 's1', 'header')).toHaveLength(10);
  });

  it('creates a part: trimmed NFC name, an empty document by default, 201, and the same name may exist in another kind', async () => {
    const s = setup();
    const created = await A.createPart(s.api, 's1', { kind: 'snippet', name: '  Cafe\u0301  ' });
    expect(created).toMatchObject({ kind: 'snippet', name: 'Caf\u00e9', revision: 1, document: { version: 1, blocks: [] } });
    expect(s.calls.at(-1)).toMatchObject({ method: 'POST', path: `${A.API}/sites/s1/parts` });
    await A.createPart(s.api, 's1', { kind: 'template', name: 'Caf\u00e9' });
    expect(names(s)).toEqual(['Caf\u00e9', 'Caf\u00e9']);
    expect(await A.getPart(s.api, created.id)).toMatchObject({ id: created.id });
  });

  it('refuses a name that is taken in the kind (lower case, NFC, trimmed), with the field name', async () => {
    const s = setup({ parts: [part('p1', { name: 'Caf\u00e9', kind: 'snippet' })] });
    for (const name of ['café', 'CAFE\u0301', ' CAFÉ ']) expect(await fails(A.createPart(s.api, 's1', { kind: 'snippet', name }))).toMatchObject({ status: 409, code: 'name_taken', field: 'name' });
    // no case folding: `Straße` and `STRASSE` are two names
    await A.createPart(s.api, 's1', { kind: 'snippet', name: 'Straße' });
    await A.createPart(s.api, 's1', { kind: 'snippet', name: 'STRASSE' });
    expect(names(s)).toHaveLength(3);
  });

  it('checks the body of a create', async () => {
    const s = setup();
    expect(await fails(A.createPart(s.api, 's1', { kind: 'banner' as A.PartKind, name: 'x' }))).toMatchObject({ status: 400, code: 'invalid_kind', field: 'kind' });
    for (const name of ['', '   ', null as unknown as string, undefined as unknown as string]) expect(await fails(A.createPart(s.api, 's1', { kind: 'shared', name }))).toMatchObject({ status: 400, field: 'name' });
    expect(await fails(A.createPart(s.api, 's1', { kind: 'shared', name: 'x'.repeat(101) }))).toMatchObject({ status: 400, field: 'name' });
    // 100 code points are fine even when they are astral (200 UTF-16 units)
    await A.createPart(s.api, 's1', { kind: 'shared', name: '😀'.repeat(100) });
    expect(await fails(A.createPart(s.api, 's1', { kind: 'shared', name: 'a', document: null as never }))).toMatchObject({ status: 400, code: 'invalid_document', field: 'document' });
    expect(await fails(A.createPart(s.api, 's1', { kind: 'shared', name: 'a', document: { blocks: 3 } as never }))).toMatchObject({ status: 400, code: 'invalid_document' });
    expect(await fails(A.createPart(s.api, 'nope', { kind: 'shared', name: 'a' }))).toMatchObject({ status: 404 });
  });

  it('allows 100 parts a site and refuses the 101st (create and duplicate)', async () => {
    const s = setup({ parts: Array.from({ length: 100 }, (_, i) => part(`p${i}`, { name: `P${i}`, kind: 'snippet' })) });
    expect(await fails(A.createPart(s.api, 's1', { kind: 'shared', name: 'one more' }))).toMatchObject({ status: 409, code: 'too_many_parts' });
    expect(await fails(A.duplicatePart(s.api, 'p1'))).toMatchObject({ status: 409, code: 'too_many_parts' });
    // another site has its own 100
    s.state.sites.push(site('s2'));
    expect(await A.createPart(s.api, 's2', { kind: 'shared', name: 'ok' })).toMatchObject({ siteId: 's2' });
  });

  it('updates with the revision: renames, replaces the document, bumps the revision, keeps what is not sent', async () => {
    const s = setup({ parts: [part('p1', { name: 'Old', kind: 'shared' })] });
    const renamed = await A.updatePart(s.api, 'p1', { name: '  New ', revision: 1 });
    expect(renamed).toMatchObject({ name: 'New', revision: 2, document: { blocks: [] } });
    const doc2 = { version: 1 as const, blocks: [{ id: 'x', type: 'richText', settings: { body: 'Hi' } }] };
    expect(await A.updatePart(s.api, 'p1', { document: doc2, revision: 2 })).toMatchObject({ name: 'New', revision: 3, document: doc2 });
    expect(s.calls.at(-1)).toMatchObject({ method: 'PUT', path: `${A.API}/parts/p1` });
  });

  it('refuses a missing, malformed or stale revision, a kind change, a taken or empty name and a null document', async () => {
    const s = setup({ parts: [part('p1', { name: 'A', kind: 'shared' }), part('p2', { name: 'B', kind: 'shared' })] });
    expect(await fails(s.api.put(`${A.API}/parts/p1`, { name: 'x' }))).toMatchObject({ status: 400, code: 'revision_required', field: 'revision' });
    expect(await fails(s.api.put(`${A.API}/parts/p1`, { name: 'x', revision: 'one' }))).toMatchObject({ status: 400, code: 'invalid', field: 'revision' });
    expect(await fails(s.api.put(`${A.API}/parts/p1`, { kind: 'snippet', revision: 1 }))).toMatchObject({ status: 400, code: 'immutable', field: 'kind' });
    expect(await fails(s.api.put(`${A.API}/parts/p1`, { kind: null, revision: 1 }))).toMatchObject({ status: 400, code: 'immutable' });
    // the same kind is no change
    expect(await s.api.put<A.Part>(`${A.API}/parts/p1`, { kind: 'shared', revision: 1 })).toMatchObject({ revision: 2 });
    for (const name of [null, '', '  ']) expect(await fails(s.api.put(`${A.API}/parts/p2`, { name, revision: 1 }))).toMatchObject({ status: 400, field: 'name' });
    expect(await fails(A.updatePart(s.api, 'p2', { name: ' a ', revision: 1 }))).toMatchObject({ status: 409, code: 'name_taken', field: 'name' });
    expect(await fails(s.api.put(`${A.API}/parts/p2`, { document: null, revision: 1 }))).toMatchObject({ status: 400, code: 'invalid_document' });
    expect(await fails(A.updatePart(s.api, 'p1', { name: 'Z', revision: 1 }))).toMatchObject({ status: 409, code: 'conflict', field: 'revision' });
    expect(await fails(A.updatePart(s.api, 'nope', { name: 'Z', revision: 1 }))).toMatchObject({ status: 404 });
    // a part may keep its own name in another case
    expect(await A.updatePart(s.api, 'p2', { name: 'b', revision: 1 })).toMatchObject({ name: 'b' });
  });

  it('duplicates as <name> (copy), (copy 2), ... in the same kind with revision 1, and cuts a long base by code points', async () => {
    const s = setup({ parts: [part('p1', { name: 'Menu', kind: 'header', revision: 7, document: { version: 1, blocks: [{ id: 'x', type: 'richText', settings: {} }] } })] });
    const first = await A.duplicatePart(s.api, 'p1');
    const second = await A.duplicatePart(s.api, 'p1');
    const third = await A.duplicatePart(s.api, first.id);
    expect([first.name, second.name, third.name]).toEqual(['Menu (copy)', 'Menu (copy 2)', 'Menu (copy) (copy)']);
    expect(first).toMatchObject({ kind: 'header', revision: 1, document: { blocks: [{ id: 'x' }] } });
    expect(first.id).not.toBe('p1');
    expect(s.calls.find(c => c.method === 'POST' && c.path.endsWith('/parts/p1/duplicate'))).toBeTruthy();
    const long = '😀'.repeat(100);
    s.state.parts.push(part('long', { name: long, kind: 'footer' }));
    const copy = await A.duplicatePart(s.api, 'long');
    expect(copy.name).toBe(`${'😀'.repeat(93)} (copy)`);
    expect([...copy.name]).toHaveLength(100);
    expect(copy.name).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('computes the usage from pages (header, footer, shared block), other parts and the site fields; getPartUsage and the delete agree', async () => {
    const s = setup({
      sites: [site('s1', { homePageId: 'p1', header: 'h1' })],
      pages: [
        page('p1', { slug: '', path: '/', title: 'Home', header: 'h1' }),
        page('p2', { path: '/about', title: 'About', footer: 'f1', document: doc('sh1') }),
        page('p3', { path: '/blog', title: 'Blog', header: 'none' }),
      ],
      parts: [part('h1', { name: 'Main header', kind: 'header' }), part('f1', { name: 'Main footer', kind: 'footer' }), part('sh1', { name: 'Promo', kind: 'shared' }), part('sh2', { name: 'Wrapper', kind: 'shared', document: doc('sh1') }), part('unused', { name: 'Free', kind: 'snippet' })],
    });
    expect(await A.getPartUsage(s.api, 'h1')).toEqual({ pages: [{ id: 'p1', title: 'Home', path: '/', uses: ['header'] }], parts: [], siteFields: ['header'] });
    expect(await A.getPartUsage(s.api, 'f1')).toEqual({ pages: [{ id: 'p2', title: 'About', path: '/about', uses: ['footer'] }], parts: [], siteFields: [] });
    expect(await A.getPartUsage(s.api, 'sh1')).toEqual({ pages: [{ id: 'p2', title: 'About', path: '/about', uses: ['block'] }], parts: [{ id: 'sh2', name: 'Wrapper', kind: 'shared' }], siteFields: [] });
    expect(await A.getPartUsage(s.api, 'unused')).toEqual({ pages: [], parts: [], siteFields: [] });
    const refused = await fails(A.deletePart(s.api, 'sh1'));
    expect(refused).toMatchObject({ status: 409, code: 'in_use', usage: await A.getPartUsage(s.api, 'sh1') });
    expect(s.state.parts.some(p => p.id === 'sh1')).toBe(true);
    await A.deletePart(s.api, 'unused');
    expect(s.state.parts.some(p => p.id === 'unused')).toBe(false);
    expect(await fails(A.getPartUsage(s.api, 'nope'))).toMatchObject({ status: 404 });
  });

  it('follows the permission table per kind', async () => {
    const parts = [part('h1', { kind: 'header', name: 'H' }), part('s1', { kind: 'shared', name: 'S' })];
    const read = setup({ parts, permissions: ['site:read'] });
    expect((await A.getParts(read.api, 's1')).total).toBe(2);
    expect(await A.getPart(read.api, 'h1')).toMatchObject({ id: 'h1' });
    expect(await A.getPartUsage(read.api, 'h1')).toBeTruthy();
    expect(await fails(A.createPart(read.api, 's1', { kind: 'shared', name: 'x' }))).toMatchObject({ status: 403 });
    expect(await fails(A.updatePart(read.api, 's1', { name: 'x', revision: 1 }))).toMatchObject({ status: 403 });
    expect(await fails(A.deletePart(read.api, 's1'))).toMatchObject({ status: 403 });
    expect(await fails(A.duplicatePart(read.api, 's1'))).toMatchObject({ status: 403 });

    const edit = setup({ parts, permissions: ['site:read', 'site:edit'] });
    await A.createPart(edit.api, 's1', { kind: 'snippet', name: 'ok' });
    await A.updatePart(edit.api, 's1', { name: 'S2', revision: 1 });
    await A.duplicatePart(edit.api, 's1');
    for (const kind of ['header', 'footer'] as const) expect(await fails(A.createPart(edit.api, 's1', { kind, name: 'x' }))).toMatchObject({ status: 403, code: 'forbidden' });
    expect(await fails(A.updatePart(edit.api, 'h1', { name: 'x', revision: 1 }))).toMatchObject({ status: 403 });
    expect(await fails(A.duplicatePart(edit.api, 'h1'))).toMatchObject({ status: 403 });
    expect(await fails(A.deletePart(edit.api, 'h1'))).toMatchObject({ status: 403 });

    const design = setup({ parts, permissions: ['site:read', 'site:edit', 'site:design'] });
    expect(await A.createPart(design.api, 's1', { kind: 'header', name: 'x' })).toMatchObject({ kind: 'header' });
    // site:design alone does not allow writing a part (site:edit is needed too)
    const onlyDesign = setup({ parts, permissions: ['site:read', 'site:design'] });
    expect(await fails(A.createPart(onlyDesign.api, 's1', { kind: 'header', name: 'x' }))).toMatchObject({ status: 403 });
  });
});

describe('header and footer on the site and pages (fake parity)', () => {
  const parts = () => [part('h1', { kind: 'header', name: 'H' }), part('f1', { kind: 'footer', name: 'F' }), part('sn', { kind: 'snippet', name: 'Snip' })];

  it('sets the site header and footer to a part of that kind or null; "" is null; checks the revision', async () => {
    const s = setup({ parts: parts() });
    expect(await A.updateSite(s.api, 's1', { header: 'h1', footer: 'f1', revision: 1 })).toMatchObject({ header: 'h1', footer: 'f1', revision: 2 });
    expect(await A.updateSite(s.api, 's1', { header: '' as unknown as null, revision: 2 })).toMatchObject({ header: null, footer: 'f1' });
    expect(await fails(A.updateSite(s.api, 's1', { header: 'h1', revision: 1 }))).toMatchObject({ status: 409, code: 'conflict', field: 'revision' });
    // without a revision the call works as before
    expect(await A.updateSite(s.api, 's1', { header: null })).toMatchObject({ header: null });
  });

  it('refuses an unknown part, a part of another kind, a snippet, `default`/`none` and a non-text value on the site', async () => {
    const s = setup({ parts: parts() });
    expect(await fails(A.updateSite(s.api, 's1', { header: 'zzz' }))).toMatchObject({ status: 400, code: 'unknown_part', field: 'header' });
    expect(await fails(A.updateSite(s.api, 's1', { header: 'f1' }))).toMatchObject({ status: 400, code: 'wrong_part_kind', field: 'header' });
    expect(await fails(A.updateSite(s.api, 's1', { footer: 'h1' }))).toMatchObject({ status: 400, code: 'wrong_part_kind', field: 'footer' });
    expect(await fails(A.updateSite(s.api, 's1', { footer: 'sn' }))).toMatchObject({ status: 400, code: 'unknown_part', field: 'footer' });
    for (const value of ['default', 'none']) expect(await fails(A.updateSite(s.api, 's1', { header: value }))).toMatchObject({ status: 400, code: 'unknown_part' });
    expect(await fails(s.api.put(`${A.API}/sites/s1`, { header: 5 }))).toMatchObject({ status: 400, code: 'invalid_type', field: 'header' });
    expect(s.state.sites[0].header).toBeNull();
  });

  it('needs site:design to change the site header or footer', async () => {
    const s = setup({ parts: parts(), permissions: ['site:read', 'site:edit'] });
    expect(await fails(A.updateSite(s.api, 's1', { header: 'h1' }))).toMatchObject({ status: 403 });
    expect(await A.updateSite(s.api, 's1', { title: 'T' })).toMatchObject({ title: 'T' });
  });

  it('stores default, none or a part on a page; null and "" are default; checks the kind', async () => {
    const s = setup({ parts: parts() });
    expect((await A.getPage(s.api, 'p2'))).toMatchObject({ header: 'default', footer: 'default' });
    expect(await A.updatePage(s.api, 'p2', { header: 'h1', footer: 'none', revision: 1 })).toMatchObject({ header: 'h1', footer: 'none' });
    expect(await A.updatePage(s.api, 'p2', { header: '' as never, footer: null as never, revision: 2 })).toMatchObject({ header: 'default', footer: 'default' });
    expect(await fails(A.updatePage(s.api, 'p2', { header: 'f1', revision: 3 }))).toMatchObject({ status: 400, code: 'wrong_part_kind', field: 'header' });
    expect(await fails(A.updatePage(s.api, 'p2', { footer: 'gone', revision: 3 }))).toMatchObject({ status: 400, code: 'unknown_part', field: 'footer' });
    // a save without them keeps what is there
    await A.updatePage(s.api, 'p2', { header: 'h1', revision: 3 });
    expect(await A.updatePage(s.api, 'p2', { title: 'T', revision: 4 })).toMatchObject({ header: 'h1' });
    expect((await A.getPages(s.api, 's1')).items.find(p => p.id === 'p2')).toMatchObject({ header: 'h1', footer: 'default' });
  });

  it('puts the parts, the site choice and the page choices in the draft bundle (header, footer and shared parts only, sorted by id)', async () => {
    const s = setup({ parts: [part('z', { kind: 'shared', name: 'Z' }), ...parts(), part('a', { kind: 'footer', name: 'A' }), part('other', { siteId: 's2', kind: 'header', name: 'Other' })] });
    await A.updateSite(s.api, 's1', { header: 'h1' });
    await A.updatePage(s.api, 'p2', { footer: 'f1', revision: 1 });
    const { bundle } = await A.getDraftBundle(s.api, 's1');
    expect(bundle.parts?.map(p => [p.id, p.kind, p.name])).toEqual([['a', 'footer', 'A'], ['f1', 'footer', 'F'], ['h1', 'header', 'H'], ['z', 'shared', 'Z']]);
    expect(bundle.site.header).toBe('h1');
    expect(bundle.site.footer).toBeNull();
    expect(bundle.pages.find(p => p.id === 'p2')).toMatchObject({ header: 'default', footer: 'f1' });
  });
});

describe('warnings (fake parity)', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `warning ${i + 1}`);

  it('answers the warnings of a server render and the version keeps them', async () => {
    const s = setup({ publishWarnings: ['Page /a: skipped\u0000 the video\nsecond line'] });
    const v = await A.publishOnServer(s.api, 's1', { publish: ['p1'], unpublish: [] });
    expect(v.warnings).toEqual(['Page /a: skipped the videosecond line']);
    expect((await A.getVersion(s.api, v.id)).warnings).toEqual(v.warnings);
    expect((await A.getVersions(s.api, 's1')).items[0].warnings).toEqual(v.warnings);
    expect((await A.getVersions(s.api, 's1')).items.at(-1)?.warnings).toEqual([]);
  });

  it('takes the warnings of a client build, cleans them (500 code points, at most 100 lines) and refuses a bad list', async () => {
    const s = setup();
    const send = (warnings: unknown) => s.api.post<A.SiteVersion>(`${A.API}/sites/s1/versions`, { stamp: 's', publish: [], unpublish: [], files: [], routes: [], warnings });
    expect((await send(undefined)).warnings).toEqual([]);
    expect((await send(null)).warnings).toEqual([]);
    expect((await send(['x'.repeat(600)])).warnings[0]).toHaveLength(500);
    const many = (await send(lines(150))).warnings;
    expect(many).toHaveLength(100);
    expect(many.slice(0, 99)).toEqual(lines(99));
    expect(many[99]).toBe('… and 51 more');
    expect((await send(lines(100))).warnings).toEqual(lines(100));
    expect(await fails(send('nope'))).toMatchObject({ status: 400, code: 'invalid_warnings', field: 'warnings' });
    expect(await fails(send([1]))).toMatchObject({ status: 400, code: 'invalid_warnings' });
  });
});
