import { describe, expect, it } from 'vitest';
import { abilities, editorPath, isLive, pageUrl, parseRoute, sitePath, TABS, visibleTabs, type Abilities } from './siteView';

const NONE: Abilities = { read: false, edit: false, publish: false, design: false, forms: false, admin: false, themes: false, scripts: false };

describe('abilities', () => {
  it('maps each permission to its flag', () => {
    expect(abilities(() => false)).toEqual(NONE);
    expect(abilities(() => true)).toEqual({ read: true, edit: true, publish: true, design: true, forms: true, admin: true, themes: true, scripts: true });
    expect(abilities(p => p === 'site:publish')).toEqual({ ...NONE, publish: true });
    expect(abilities(p => p === 'site:forms')).toEqual({ ...NONE, forms: true });
    expect(abilities(p => p === 'site:admin')).toEqual({ ...NONE, admin: true });
    expect(abilities(p => p === 'site:themes')).toEqual({ ...NONE, themes: true });
    expect(abilities(p => p === 'site:scripts')).toEqual({ ...NONE, scripts: true });
  });
});

describe('visibleTabs', () => {
  it('shows every tab except Forms without forms or edit permission', () => {
    expect(visibleTabs({ ...NONE, read: true })).toEqual(TABS.filter(t => t !== 'forms'));
    expect(visibleTabs({ ...NONE, read: true, forms: true })).toEqual([...TABS]);
    expect(visibleTabs({ ...NONE, read: true, edit: true })).toEqual([...TABS]);
  });
  it('keeps the order of the tabs', () => {
    expect(TABS).toEqual(['pages', 'menus', 'media', 'forms', 'data', 'theme', 'design', 'versions', 'redirects', 'settings']);
  });
});

describe('routes', () => {
  it('parses the sites list', () => {
    expect(parseRoute('')).toEqual({ kind: 'sites' });
    expect(parseRoute('/')).toEqual({ kind: 'sites' });
    expect(parseRoute('?x=1')).toEqual({ kind: 'sites' });
  });
  it('parses a site, ignoring the query and hash', () => {
    expect(parseRoute('/s1')).toEqual({ kind: 'site', siteId: 's1' });
    expect(parseRoute('/s1?tab=media')).toEqual({ kind: 'site', siteId: 's1' });
    expect(parseRoute('/s1#x')).toEqual({ kind: 'site', siteId: 's1' });
    expect(parseRoute('/s1/other')).toEqual({ kind: 'site', siteId: 's1' });
  });
  it('parses the editor', () => {
    expect(parseRoute('/s1/pages/p1')).toEqual({ kind: 'editor', siteId: 's1', pageId: 'p1' });
    expect(parseRoute('/s1/pages/p1?x=1')).toEqual({ kind: 'editor', siteId: 's1', pageId: 'p1' });
    expect(parseRoute('/s%2F1/pages/p%201')).toEqual({ kind: 'editor', siteId: 's/1', pageId: 'p 1' });
    expect(parseRoute('/s1/pages')).toEqual({ kind: 'site', siteId: 's1' });
  });
  it('builds the paths and round-trips them', () => {
    expect(sitePath('s1')).toBe('/s1');
    expect(sitePath('s1', 'pages')).toBe('/s1');
    expect(sitePath('s1', 'media')).toBe('/s1?tab=media');
    expect(sitePath('a b/c')).toBe('/a%20b%2Fc');
    expect(editorPath('s1', 'p1')).toBe('/s1/pages/p1');
    expect(parseRoute(editorPath('a/b', 'c d'))).toEqual({ kind: 'editor', siteId: 'a/b', pageId: 'c d' });
    expect(parseRoute(sitePath('a/b', 'theme'))).toEqual({ kind: 'site', siteId: 'a/b' });
  });
});

describe('pageUrl', () => {
  const page = (path: string) => ({ path });
  it('joins the base url and the path', () => {
    const site = { url: 'https://x.example', baseUrl: 'https://x.example', pathPrefix: '' };
    expect(pageUrl(site, page('/about'))).toBe('https://x.example/about');
    expect(pageUrl(site, page('/'))).toBe('https://x.example');
    expect(pageUrl({ ...site, baseUrl: 'https://x.example/' }, page('/a/b'))).toBe('https://x.example/a/b');
  });
  it('falls back to the path prefix and then to the root', () => {
    expect(pageUrl({ url: '/docs', baseUrl: '', pathPrefix: '/docs' }, page('/a'))).toBe('/docs/a');
    expect(pageUrl({ url: '/docs', baseUrl: '', pathPrefix: '/docs' }, page('/'))).toBe('/docs');
    expect(pageUrl({ url: '/', baseUrl: '', pathPrefix: '' }, page('/'))).toBe('/');
    expect(pageUrl({ url: '/', baseUrl: '', pathPrefix: '' }, page('/a'))).toBe('/a');
  });
});

describe('isLive', () => {
  it('is true with an active version', () => {
    expect(isLive({ activeVersionId: 'v1' })).toBe(true);
    expect(isLive({ activeVersionId: null })).toBe(false);
  });
});
