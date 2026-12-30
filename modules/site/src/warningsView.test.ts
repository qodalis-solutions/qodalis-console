import { describe, expect, it } from 'vitest';
import { knownWarning } from './warningsView';

describe('knownWarning', () => {
  it('knows the warnings about the public address', () => {
    expect(knownWarning('The site has no baseUrl: sitemap.xml is left out')?.action.target).toBe('address');
    expect(knownWarning("The site's baseUrl is not an absolute http(s) address and is ignored")?.key).toBe('site.overview.warn.badBaseUrl');
  });

  it('knows a link to a page that is not in the site, on a page or in a menu', () => {
    expect(knownWarning('Page /about, block hero: a button links to a page that is not in the site')?.action.target).toBe('pages');
    expect(knownWarning('Menu m1: "Blog" is left out (its page is not in the site)')?.key).toBe('site.overview.warn.brokenLink');
  });

  it('leaves the others as they are', () => {
    expect(knownWarning('Page /x, block b: unknown block type "foo"')).toBeNull();
    expect(knownWarning('')).toBeNull();
  });
});
