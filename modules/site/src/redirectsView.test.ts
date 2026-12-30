import { describe, expect, it } from 'vitest';
import { validateFromPath, validateToPath } from './redirectsView';

describe('validateFromPath', () => {
  it('accepts a path', () => expect(validateFromPath('/old/page')).toBeNull());
  it('refuses blank, no slash, //, spaces, the root and a long path', () => {
    expect(validateFromPath('')).toBe('required');
    expect(validateFromPath('old')).toBe('start');
    expect(validateFromPath('/a//b')).toBe('double');
    expect(validateFromPath('/a b')).toBe('space');
    expect(validateFromPath('/')).toBe('root');
    expect(validateFromPath(`/${'a'.repeat(400)}`)).toBe('long');
    expect(validateFromPath(`/${'a'.repeat(399)}`)).toBeNull();
    expect(validateFromPath('/old/')).toBe('slash');
    expect(validateFromPath('/a/../b')).toBe('dots');
  });
});

describe('validateToPath', () => {
  it('accepts a path, the home page and an absolute http(s) address', () => {
    expect(validateToPath('/new')).toBeNull();
    expect(validateToPath('/')).toBeNull();
    expect(validateToPath('https://example.com/a?b=1')).toBeNull();
    expect(validateToPath('http://example.com')).toBeNull();
  });
  it('refuses the rest', () => {
    expect(validateToPath('')).toBe('required');
    expect(validateToPath('new')).toBe('start');
    expect(validateToPath('//evil.com')).toBe('double');
    expect(validateToPath('/a b')).toBe('space');
    expect(validateToPath('https://')).toBe('url');
    expect(validateToPath('https://exa mple.com')).toBe('space');
    expect(validateToPath('ftp://example.com')).toBe('start');
    expect(validateToPath('/a', '/a')).toBe('same');
    expect(validateToPath('https://x.com/a', 'https://x.com/a')).toBe('same');
    expect(validateToPath(`/${'a'.repeat(700)}`)).toBe('long');
    expect(validateToPath(`/${'a'.repeat(699)}`)).toBeNull();
  });
});
