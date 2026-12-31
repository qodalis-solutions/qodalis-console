import { describe, expect, it } from 'vitest';
import { addressGuessed, hostOrigin, publicBase, siteAddresses, suggestedPublic, visitUrl } from './addressView';

const site = (extra: Record<string, unknown> = {}) => ({ pathPrefix: '', hosts: ['localhost'], baseUrl: '', ...extra }) as Parameters<typeof publicBase>[0];

describe('the address of a site with a domain and no public address', () => {
  it('takes the scheme and the port of the Console: http with a port', () => {
    expect(hostOrigin('localhost', 'http://localhost:18047')).toBe('http://localhost:18047');
    expect(publicBase(site(), 'http://localhost:18047')).toBe('http://localhost:18047');
    expect(visitUrl(site(), 'http://localhost:18047')).toBe('http://localhost:18047/');
    expect(siteAddresses(site({ pathPrefix: '/blog' }), 'http://127.0.0.1:18047')).toEqual(['http://localhost:18047/blog']);
  });

  it('takes https and no port when the Console is reached so', () => {
    expect(publicBase(site({ hosts: ['www.example.com'] }), 'https://console.example.com')).toBe('https://www.example.com');
    expect(visitUrl(site({ hosts: ['www.example.com'], pathPrefix: '/shop' }), 'https://console.example.com')).toBe('https://www.example.com/shop/');
  });

  it('never invents a scheme without an origin', () => {
    expect(hostOrigin('www.example.com', '')).toBe('//www.example.com');
  });

  it('uses the public address as it is when one is set, and says it is guessed only without one', () => {
    expect(publicBase(site({ baseUrl: 'https://www.example.com' }), 'http://localhost:18047')).toBe('https://www.example.com');
    expect(addressGuessed(site())).toBe(true);
    expect(addressGuessed(site({ baseUrl: 'https://www.example.com' }))).toBe(false);
    expect(addressGuessed(site({ hosts: [] }))).toBe(false);
  });

  it('offers the same guess as the public address to use: the Console’s scheme and port, with the path', () => {
    expect(suggestedPublic(['localhost'], '', 'http://localhost:18047')).toBe('http://localhost:18047');
    expect(suggestedPublic(['www.example.com'], '/shop/', 'https://console.example.com')).toBe('https://www.example.com/shop');
  });
});
