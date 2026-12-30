import { describe, expect, it } from 'vitest';
import { consoleBase, embedUrl, readEmbedded } from './embed';

const win = (search: string, same = true, framed = true) => {
  const parent = same ? { location: { origin: 'https://h' } } : { get location(): never { throw new Error('cross-origin'); } };
  const self: Record<string, unknown> = { location: { origin: 'https://h', search } };
  self.parent = framed ? parent : self;
  return self as unknown as Window;
};

describe('readEmbedded', () => {
  it('is true only in a same-origin frame opened with ?embed=1', () => {
    expect(readEmbedded(win('?embed=1'))).toBe(true);
    expect(readEmbedded(win('?embed=1&x=2'))).toBe(true);
  });
  it('is false for a page opened alone, without the flag, or framed from another origin', () => {
    expect(readEmbedded(win('?embed=1', true, false))).toBe(false);
    expect(readEmbedded(win(''))).toBe(false);
    expect(readEmbedded(win('?embed=0'))).toBe(false);
    expect(readEmbedded(win('?embed=1', false))).toBe(false);
  });
});

describe('embedUrl', () => {
  it('adds the flag and the base of the Console', () => {
    expect(embedUrl('/x/flows/new?site=s1', '/qd/admin')).toBe('/qd/admin/x/flows/new?site=s1&embed=1');
    expect(embedUrl('/x/flows/n1/edit', '')).toBe('/x/flows/n1/edit?embed=1');
  });
  it('finds the base from the address of a module page', () => {
    expect(consoleBase('/qd/admin/x/site/s1')).toBe('/qd/admin');
    expect(consoleBase('/x/site')).toBe('');
  });
});
