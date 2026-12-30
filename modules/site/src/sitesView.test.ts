import { describe, expect, it } from 'vitest';
import { hostsProblem, normalizePrefix, parseHosts, prefixProblem, siteAddress, validLanguage } from './sitesView';

describe('prefix', () => {
  it('accepts the root and up to three segments', () => {
    for (const ok of ['', '  ', '/docs', 'docs', '/docs/', '/a/b/c', '/v2-beta']) expect(prefixProblem(ok)).toBeNull();
  });
  it('refuses bad segments, too many segments and the server names', () => {
    expect(prefixProblem('/Docs')).toBe('format');
    expect(prefixProblem('/-x')).toBe('format');
    expect(prefixProblem('/a b')).toBe('format');
    expect(prefixProblem('/a//b')).toBe('format');
    expect(prefixProblem(`/${'a'.repeat(64)}`)).toBe('format');
    expect(prefixProblem('/a/b/c/d')).toBe('segments');
    for (const name of ['api', 'ws', 'qd']) expect(prefixProblem(`/${name}`)).toBe('reserved');
    expect(prefixProblem('/docs/api')).toBeNull();
  });
  it('normalizes', () => {
    expect(normalizePrefix('docs/')).toBe('/docs');
    expect(normalizePrefix(' ')).toBe('');
  });
});

describe('hosts', () => {
  it('splits on commas, spaces and lines, lowercases and drops repeats', () => {
    expect(parseHosts('A.example.com, b.example.com\nA.example.com  c.io')).toEqual(['a.example.com', 'b.example.com', 'c.io']);
    expect(parseHosts('')).toEqual([]);
  });
  it('checks names and the count', () => {
    expect(hostsProblem('a.example.com\nlocalhost')).toBeNull();
    expect(hostsProblem('example.com:8080')).toBe('format');
    expect(hostsProblem('-bad.com')).toBe('format');
    expect(hostsProblem(Array.from({ length: 21 }, (_, i) => `h${i}.io`).join(','))).toBe('count');
  });
});

describe('language and address', () => {
  it('accepts BCP-47 tags', () => {
    for (const ok of ['en', 'pt-BR', 'zh-Hant', 'fil']) expect(validLanguage(ok)).toBe(true);
    for (const bad of ['', 'e', 'english', 'en_US']) expect(validLanguage(bad)).toBe(false);
  });
  it('shows the url, else the prefix, else nothing', () => {
    expect(siteAddress({ url: 'https://x.io', pathPrefix: '' })).toBe('https://x.io');
    expect(siteAddress({ url: '/docs', pathPrefix: '/docs' })).toBe('/docs');
    expect(siteAddress({ url: '/', pathPrefix: '' })).toBeNull();
  });
});
