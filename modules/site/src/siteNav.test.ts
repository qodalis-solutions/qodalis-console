import { describe, expect, it } from 'vitest';
import { DESIGN_KINDS, NAV_GROUPS, designKind, navAllowed, navFromParams, navPatch, navPath, navReadOnlyReason, type NavId } from './siteNav';
import { abilities } from './siteView';

const all = { ...abilities(() => true), flows: true };
const readOnly = abilities(p => p === 'site:read');
const params = (q: string) => new URLSearchParams(q);

describe('the site navigation', () => {
  it('has the groups and items of the design', () => {
    expect(NAV_GROUPS.map(g => [g.id, g.items])).toEqual([
      ['overview', ['overview']],
      ['content', ['pages', 'menus', 'media', 'forms', 'texts', 'data']],
      ['design', ['theme', 'chrome', 'shared', 'templates']],
      ['automation', ['flows']],
      ['publishing', ['versions', 'redirects']],
      ['settings', ['general', 'address', 'search', 'scripts', 'packs', 'danger']],
    ]);
  });

  it('every item has its own address that names it again (deep links), and the old tab addresses are the same', () => {
    for (const group of NAV_GROUPS) for (const id of group.items) {
      expect(navFromParams(params(navPath('s1', id).split('?')[1] ?? ''), all), id).toBe(id);
    }
    expect(navPath('s1', 'overview')).toBe('/s1');
    expect(navPath('a b', 'pages')).toBe('/a%20b?tab=pages');
    expect(navPath('s1', 'chrome')).toBe('/s1?tab=design&view=header');
    expect(navPath('s1', 'address')).toBe('/s1?tab=settings&section=address');
  });

  it('old and unknown addresses land on the new items', () => {
    expect(navFromParams(params(''), all)).toBe('overview');
    expect(navFromParams(params('tab=nope'), all)).toBe('overview');
    expect(navFromParams(params('tab=design'), all)).toBe('chrome');
    expect(navFromParams(params('tab=design&view=footer'), all)).toBe('chrome');
    expect(navFromParams(params('tab=design&view=snippet'), all)).toBe('shared');
    expect(navFromParams(params('tab=design&view=template'), all)).toBe('templates');
    expect(navFromParams(params('tab=settings'), all)).toBe('general');
    expect(navFromParams(params('tab=settings&section=bogus'), all)).toBe('general');
    expect(navFromParams(params('tab=pages&page=3&size=10&q=x'), all)).toBe('pages');
  });

  it('leaves out what the viewer may not use and falls back to the Overview', () => {
    expect(navAllowed('danger', readOnly)).toBe(false);
    expect(navAllowed('forms', readOnly)).toBe(false);
    expect(navAllowed('forms', abilities(p => p === 'site:read' || p === 'site:forms'))).toBe(true);
    expect(navAllowed('pages', readOnly)).toBe(true);
    expect(navFromParams(params('tab=settings&section=danger'), readOnly)).toBe('overview');
    expect(navFromParams(params('tab=forms'), readOnly)).toBe('overview');
    // Flows exist only with the flows plugin on the server (and the permission to read them)
    expect(navAllowed('flows', readOnly)).toBe(false);
    expect(navAllowed('flows', { ...readOnly, flows: true })).toBe(true);
    expect(navFromParams(params('tab=flows'), readOnly)).toBe('overview');
  });

  it('says why an item is read-only', () => {
    expect(navReadOnlyReason('theme', readOnly)).toBe('design');
    expect(navReadOnlyReason('address', readOnly)).toBe('admin');
    expect(navReadOnlyReason('pages', readOnly)).toBeNull();
    expect(navReadOnlyReason('theme', all)).toBeNull();
  });

  it('opening an item clears the keys of the other one', () => {
    const patch = navPatch('pages');
    expect(patch).toMatchObject({ tab: 'pages', view: undefined, section: undefined, page: undefined, q: undefined });
    expect(navPatch('overview').tab).toBeUndefined();
  });

  it('the Design items list their part kinds, the one in the query first selected', () => {
    expect(DESIGN_KINDS.chrome).toEqual(['header', 'footer']);
    expect(designKind('chrome', 'footer')).toBe('footer');
    expect(designKind('chrome', 'snippet')).toBe('header');
    expect(designKind('shared', 'snippet')).toBe('snippet');
    expect(designKind('shared', null)).toBe('shared');
    expect(designKind('templates', 'header')).toBe('template');
  });

  it('every item has a name in the order of the groups', () => {
    const ids: NavId[] = NAV_GROUPS.flatMap(g => [...g.items]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
