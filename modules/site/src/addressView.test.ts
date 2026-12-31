import { describe, expect, it } from 'vitest';
import { addressBody, asciiHost, cleanHosts, localProblems, pageHref, placementOf, publicBase, readableHost, sameAddress, siteAddresses, siteState, tidyAddress, valueOf, visitUrl } from './addressView';

const O = 'http://localhost:3000';

describe('the address of a site', () => {
  it('knows where a site is served from its values', () => {
    expect(placementOf({ pathPrefix: '', hosts: [] })).toBe('root');
    expect(placementOf({ pathPrefix: '/blog', hosts: [] })).toBe('path');
    expect(placementOf({ pathPrefix: '', hosts: ['a.com'] })).toBe('domain');
    expect(placementOf({ pathPrefix: '/x', hosts: ['a.com'] })).toBe('domain');
  });

  it('sends what the choice means: root has no path and no hosts, a path has no hosts', () => {
    expect(addressBody({ placement: 'root', pathPrefix: '/leftover', hosts: ['a.com'] })).toEqual({ pathPrefix: '', hosts: [] });
    expect(addressBody({ placement: 'path', pathPrefix: 'blog/', hosts: ['a.com'] })).toEqual({ pathPrefix: '/blog', hosts: [] });
    expect(addressBody({ placement: 'domain', pathPrefix: '', hosts: [' WWW.Example.com ', '', 'www.example.com', 'b.org:8080'] })).toEqual({ pathPrefix: '', hosts: ['www.example.com', 'b.org'] });
    expect(valueOf({ pathPrefix: '/blog', hosts: [] })).toEqual({ placement: 'path', pathPrefix: '/blog', hosts: [] });
    expect(sameAddress({ pathPrefix: '', hosts: ['a'] }, { pathPrefix: '', hosts: ['a'] })).toBe(true);
    expect(sameAddress({ pathPrefix: '/a', hosts: [] }, { pathPrefix: '', hosts: [] })).toBe(false);
  });

  it('shows internationalised host names readable and sends them as punycode', () => {
    expect(asciiHost('Bücher.example')).toBe('xn--bcher-kva.example');
    expect(readableHost('xn--bcher-kva.example')).toBe('bücher.example');
    expect(readableHost('plain.example')).toBe('plain.example');
    expect(asciiHost('https://Plain.Example/path?x')).toBe('plain.example');
    expect(cleanHosts(['bücher.example', 'xn--bcher-kva.example'])).toEqual(['xn--bcher-kva.example']);
  });

  it('finds the problems itself before it asks the server', () => {
    expect(localProblems({ placement: 'root', pathPrefix: '', hosts: [] }).any).toBe(false);
    expect(localProblems({ placement: 'path', pathPrefix: '', hosts: [] }).prefix).toBe('required');
    expect(localProblems({ placement: 'path', pathPrefix: '/Bad', hosts: [] }).prefix).toBe('format');
    expect(localProblems({ placement: 'path', pathPrefix: '/a/b/c/d', hosts: [] }).prefix).toBe('segments');
    expect(localProblems({ placement: 'path', pathPrefix: '/qd', hosts: [] }).prefix).toBe('reserved');
    expect(localProblems({ placement: 'path', pathPrefix: '/docs', hosts: [] }).any).toBe(false);
    expect(localProblems({ placement: 'domain', pathPrefix: '', hosts: [''] }).hostsList).toBe('required');
    expect(localProblems({ placement: 'domain', pathPrefix: '', hosts: ['ok.com', 'not a host'] }).hosts).toEqual([null, 'format']);
    expect(localProblems({ placement: 'domain', pathPrefix: '', hosts: Array.from({ length: 21 }, (_, i) => `h${i}.com`) }).hostsList).toBe('count');
    expect(localProblems({ placement: 'domain', pathPrefix: '', hosts: ['ok.com'] }).any).toBe(false);
  });

  it('lists the addresses: own domains with the scheme and port of this Console, else this server and the path', () => {
    expect(siteAddresses({ pathPrefix: '/blog', hosts: [] }, O)).toEqual([`${O}/blog`]);
    expect(siteAddresses({ pathPrefix: '', hosts: [] }, O)).toEqual([`${O}/`]);
    expect(siteAddresses({ pathPrefix: '/b', hosts: ['a.com', 'b.com'] }, O)).toEqual(['http://a.com:3000/b', 'http://b.com:3000/b']);
  });

  it('derives the public address unless one is set, and builds page addresses from it', () => {
    expect(publicBase({ pathPrefix: '/blog', hosts: [], baseUrl: '' }, O)).toBe(`${O}/blog`);
    expect(publicBase({ pathPrefix: '', hosts: ['a.com', 'b.com'], baseUrl: '' }, O)).toBe('http://a.com:3000');
    expect(publicBase({ pathPrefix: '/x', hosts: ['a.com'], baseUrl: 'https://www.a.com' }, O)).toBe('https://www.a.com');
    expect(visitUrl({ pathPrefix: '/blog', hosts: [], baseUrl: '' }, O)).toBe(`${O}/blog/`);
    expect(visitUrl({ pathPrefix: '', hosts: [], baseUrl: '' }, O)).toBe(`${O}/`);
    expect(pageHref({ pathPrefix: '/blog', hosts: [], baseUrl: '' }, '/', O)).toBe(`${O}/blog/`);
    expect(pageHref({ pathPrefix: '/blog', hosts: [], baseUrl: '' }, '/about', O)).toBe(`${O}/blog/about`);
  });

  it('is live, never published, or live with changes', () => {
    expect(siteState({ activeVersionId: null }, 3)).toBe('never');
    expect(siteState({ activeVersionId: 'v1' }, 0)).toBe('live');
    expect(siteState({ activeVersionId: 'v1' }, 2)).toBe('changes');
  });
});

describe('tidyAddress', () => {
  it('drops the trailing slash of a path and keeps the root', () => {
    expect(tidyAddress('http://localhost:18047/site/')).toBe('http://localhost:18047/site');
    expect(tidyAddress('http://localhost:18047/site')).toBe('http://localhost:18047/site');
    expect(tidyAddress('http://localhost:18047/')).toBe('http://localhost:18047/');
    expect(tidyAddress('https://shop.example.com/docs/v2/')).toBe('https://shop.example.com/docs/v2');
  });
});
