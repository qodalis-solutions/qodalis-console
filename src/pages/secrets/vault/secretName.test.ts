import { describe, expect, it } from 'vitest';
import { folderOf, joinPath, leafOf, validateSecretPath } from './secretName';

describe('secret paths (spec 1b.1)', () => {
  it.each(['db', 'prod/db/password', 'a.b_c-d/e', 'x'.repeat(64), 'a/b/c/d/e/f/g/h'])('accepts %s', path => {
    expect(validateSecretPath(path)).toBeNull();
  });

  it.each([
    ['', 'empty'],
    ['/prod', 'emptySegment'],
    ['prod/', 'emptySegment'],
    ['prod//db', 'emptySegment'],
    ['x'.repeat(65), 'segmentLength'],
    ['prod/db password', 'chars'],
    ['prod/ä', 'chars'],
    ['prod:db', 'chars'],
    ['a/b/c/d/e/f/g/h/i', 'segments'],
    [`${'a'.repeat(25)}/`.repeat(7) + 'a'.repeat(25), 'length'],
    ['config:smtp', 'reserved'],
    ['connection:main', 'reserved'],
  ])('refuses %s as %s', (path, why) => {
    expect(validateSecretPath(path)).toBe(why);
  });

  it('splits a path into its folder and its last segment, and joins them back', () => {
    expect(folderOf('prod/db/password')).toBe('prod/db');
    expect(leafOf('prod/db/password')).toBe('password');
    expect(folderOf('password')).toBe('');
    expect(leafOf('password')).toBe('password');
    expect(joinPath('prod/db', 'password')).toBe('prod/db/password');
    expect(joinPath('', 'password')).toBe('password');
    expect(joinPath('/prod/db/', ' password ')).toBe('prod/db/password');
  });
});
