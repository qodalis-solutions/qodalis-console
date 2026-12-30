import { describe, expect, it } from 'vitest';
import { addressChanges, addressFormFrom, formatHosts, parseHosts, siteChanges, siteFormFrom, tooLong, validateBaseUrl, validateHosts, validateLanguage, validatePrefix } from './settingsView';
import { site } from './test/server';

describe('validatePrefix', () => {
  it('accepts empty and up to three segments', () => {
    for (const ok of ['', '/blog', '/a-b/c1/d', '/0']) expect(validatePrefix(ok), ok).toBeNull();
  });
  it('refuses the rest', () => {
    expect(validatePrefix('blog')).toBe('prefixSlash');
    expect(validatePrefix('/')).toBe('prefixShape');
    expect(validatePrefix('/Blog')).toBe('prefixShape');
    expect(validatePrefix('/a/b/c/d')).toBe('prefixShape');
    expect(validatePrefix('/blog/')).toBe('prefixShape');
    expect(validatePrefix('/-a')).toBe('prefixShape');
    expect(validatePrefix(`/${'a'.repeat(64)}`)).toBe('prefixShape');
    for (const word of ['api', 'ws', 'qd']) expect(validatePrefix(`/${word}`)).toBe('prefixReserved');
    expect(validatePrefix('/blog/api')).toBeNull();
  });
});

describe('hosts', () => {
  it('parses lines and commas, lowercases, trims and removes repeats', () => {
    expect(parseHosts(' WWW.Example.com \n\nexample.com,www.example.com\n')).toEqual(['www.example.com', 'example.com']);
    expect(formatHosts(['a.com', 'b.com'])).toBe('a.com\nb.com');
    expect(parseHosts('')).toEqual([]);
  });
  it('validates names, ports and the count', () => {
    expect(validateHosts('a.com\nb-1.example.org')).toBeNull();
    expect(validateHosts('')).toBeNull();
    expect(validateHosts('a.com:8080')).toBe('hostInvalid');
    expect(validateHosts('https://a.com')).toBe('hostInvalid');
    expect(validateHosts('a b.com')).toBe('hostInvalid');
    expect(validateHosts('a..com')).toBe('hostInvalid');
    expect(validateHosts(Array.from({ length: 21 }, (_, i) => `h${i}.com`).join('\n'))).toBe('hostsTooMany');
    expect(validateHosts(Array.from({ length: 20 }, (_, i) => `h${i}.com`).join('\n'))).toBeNull();
  });
});

describe('validateBaseUrl and validateLanguage', () => {
  it('base url: empty or absolute http(s) without a trailing slash', () => {
    expect(validateBaseUrl('')).toBeNull();
    expect(validateBaseUrl('https://example.com')).toBeNull();
    expect(validateBaseUrl('http://example.com/blog')).toBeNull();
    expect(validateBaseUrl('example.com')).toBe('baseUrlInvalid');
    expect(validateBaseUrl('ftp://example.com')).toBe('baseUrlInvalid');
    expect(validateBaseUrl('https://example.com/')).toBe('baseUrlSlash');
  });
  it('language: BCP-47 shape', () => {
    for (const ok of ['en', 'pt-BR', 'zh-Hant-TW', 'fil']) expect(validateLanguage(ok), ok).toBeNull();
    for (const bad of ['', 'e', 'EN', 'english', 'en_US', 'en-']) expect(validateLanguage(bad), bad).toBe('languageInvalid');
  });
  it('counts code points', () => {
    expect(tooLong(2)('😀😀')).toBeNull();
    expect(tooLong(2)('😀😀😀')).toEqual({ key: 'formTooLong', params: { max: 2 } });
  });
});

describe('changes', () => {
  const s = site('s1', { hosts: ['a.com'], headerMenuId: 'mn1' });
  it('sends nothing when nothing changed', () => {
    expect(siteChanges(s, siteFormFrom(s))).toEqual({});
    expect(addressChanges(s, addressFormFrom(s))).toEqual({});
  });
  it('sends only the changed fields of the site section', () => {
    const values = { ...siteFormFrom(s), title: ' New ', headerMenuId: '', logoMediaId: 'm1' };
    expect(siteChanges(s, values)).toEqual({ title: 'New', headerMenuId: null, logoMediaId: 'm1' });
  });
  it('sends only the changed fields of the address section, hosts as a list', () => {
    const values = { ...addressFormFrom(s), hosts: 'A.com\nb.com', indexable: false };
    expect(addressChanges(s, values)).toEqual({ hosts: ['a.com', 'b.com'], indexable: false });
    expect(addressChanges(s, { ...addressFormFrom(s), pathPrefix: '/blog', baseUrl: 'https://x.io' })).toEqual({ pathPrefix: '/blog', baseUrl: 'https://x.io' });
  });
});
