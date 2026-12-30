import { describe, expect, it } from 'vitest';
import { renderPreview } from '@qodalis/site-engine';
import { chromeOf, copyName, isMissingPart, isSiteDefault, nameKey, nameProblem, partDenied, siteFieldOf, usageTotal, viewOf } from './partsView';
import { designPath, parseRoute, partEditorUrl } from './siteView';
import { draftOf, toInput } from './editor/draft';
import { previewBundle } from './editor/preview';
import { siteChanges, siteFormFrom } from './settingsView';
import { page, site, siteServer } from './test/server';

describe('part names', () => {
  it('trims, requires and counts code points', () => {
    expect(nameProblem('  ')).toBe('required');
    expect(nameProblem(' a ')).toBeNull();
    expect(nameProblem('😀'.repeat(100))).toBeNull();
    expect(nameProblem('😀'.repeat(101))).toBe('too_long');
    expect(nameKey(' Cafe\u0301 ')).toBe('caf\u00e9');
  });
  it('names a copy (copy), (copy 2) and cuts the base by code points', () => {
    expect(copyName('Menu', [])).toBe('Menu (copy)');
    expect(copyName('Menu', ['menu (copy)', 'Menu (Copy 2)'])).toBe('Menu (copy 3)');
    expect([...copyName('😀'.repeat(100), [])]).toHaveLength(100);
  });
});

describe('permissions and defaults', () => {
  const can = (edit: boolean, design: boolean) => ({ edit, design });
  it('is by kind only: header and footer need design and edit, the others edit', () => {
    expect(partDenied(can(false, true), 'header')).toBe('edit');
    expect(partDenied(can(true, false), 'footer')).toBe('design');
    expect(partDenied(can(true, false), 'shared')).toBeNull();
    expect(partDenied(can(true, true), 'header')).toBeNull();
  });
  it('knows the site default and the view', () => {
    expect(siteFieldOf('header')).toBe('header');
    expect(siteFieldOf('snippet')).toBeNull();
    expect(isSiteDefault({ header: 'h', footer: null }, { id: 'h', kind: 'header' })).toBe(true);
    expect(isSiteDefault({ header: 'h', footer: null }, { id: 'h', kind: 'footer' })).toBe(false);
    expect(viewOf('footer')).toBe('footer');
    expect(viewOf('x')).toBe('header');
  });
  it('reads a page choice and finds a missing part', () => {
    expect(chromeOf({}, 'header')).toBe('default');
    expect(chromeOf({ footer: 'f' }, 'footer')).toBe('f');
    expect(isMissingPart('none', [])).toBe(false);
    expect(isMissingPart('x', [{ id: 'y' }])).toBe(true);
    expect(isMissingPart('y', [{ id: 'y' }])).toBe(false);
    expect(usageTotal({ pages: [1], parts: [1, 2], siteFields: ['header'] })).toBe(4);
  });
});

describe('routes and the part editor seam', () => {
  it('parses /<site>/parts/<part> and builds the URLs', () => {
    expect(parseRoute('/s1/parts/p%201?x=1')).toEqual({ kind: 'part', siteId: 's1', partId: 'p 1' });
    expect(partEditorUrl('s1', 'p 1')).toBe('/s1/parts/p%201');
    expect(parseRoute(partEditorUrl('a/b', 'c'))).toEqual({ kind: 'part', siteId: 'a/b', partId: 'c' });
    expect(designPath('s1', 'footer')).toBe('/s1?tab=design&view=footer');
    expect(parseRoute('/s1/pages/p1').kind).toBe('editor');
  });
});

describe('the page draft and the site form', () => {
  it('carries header and footer into the PUT body', () => {
    const p = page('p2', { header: 'h1', footer: 'none' });
    expect(draftOf(p)).toMatchObject({ header: 'h1', footer: 'none' });
    expect(toInput(draftOf(p), 3)).toMatchObject({ header: 'h1', footer: 'none', revision: 3 });
    const { header: _h, ...bare } = draftOf(p);
    void _h;
    expect(toInput(bare, 1)).not.toHaveProperty('header');
  });
  it('sends the site header and footer as ids or null, with the revision, and nothing for other changes', () => {
    const s = site('s1', { header: 'h1', revision: 4 });
    const form = siteFormFrom(s);
    expect(form).toMatchObject({ header: 'h1', footer: '' });
    expect(siteChanges(s, { ...form, header: '', footer: 'f1' })).toEqual({ header: null, footer: 'f1', revision: 4 });
    expect(siteChanges(s, { ...form, title: 'T' })).toEqual({ title: 'T' });
  });
  it('keeps the bundle parts untouched in the preview and uses the draft choice', () => {
    const fake = siteServer({ parts: [{ id: 'h1', siteId: 's1', kind: 'header', name: 'H', document: { version: 1, blocks: [{ id: 'x', type: 'richText', settings: { body: 'PART HEADER' } }] }, revision: 1, createdAt: '', updatedAt: '', createdBy: null, updatedBy: null }] });
    const bundle = fake.bundleOf('s1', true);
    const p = fake.state.pages[1];
    const next = previewBundle(bundle, { ...draftOf(p), id: p.id, header: 'h1' });
    expect(next.parts).toBe(bundle.parts);
    expect(next.pages.find(x => x.id === p.id)?.header).toBe('h1');
    expect(renderPreview(next, p.id)).toContain('PART HEADER');
  });
});
