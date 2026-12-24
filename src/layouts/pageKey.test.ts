import { describe, expect, it } from 'vitest';
import { pageKey } from './pageKey';

describe('pageKey', () => {
  it('a plugin page is one page whatever it navigates to below its own path', () => {
    for (const path of ['/x/account', '/x/account/', '/x/account/sub', '/x/account/a/b']) expect(pageKey(path)).toBe('/x/account');
    expect(pageKey('/x/users')).not.toBe(pageKey('/x/account'));
  });

  it('other pages are told apart by their path, with or without a trailing slash', () => {
    expect(pageKey('/')).toBe('/');
    expect(pageKey('/plugins/')).toBe('/plugins');
    expect(pageKey('/plugins/abc')).not.toBe(pageKey('/plugins/def'));
  });
});
