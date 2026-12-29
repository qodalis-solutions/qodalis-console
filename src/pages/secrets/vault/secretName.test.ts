import { describe, expect, it } from 'vitest';
import { folderOf, joinPath, leafOf, routeWordOf, validateSecretPath } from './secretName';
import fixture from './fixtures/route-words.json';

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

/** The names the server refuses to create: a copy of the fixture of cli-server-node (2026-12-28), `reservedFirstSegments` and `secretPaths.reservedNames`. */
describe('the words of the routes of the API (the server refuses them as names)', () => {
  it.each(fixture.reservedFirstSegments.cases)('$name is refused: $refused, as a secret and as a folder', ({ name, refused }) => {
    expect(validateSecretPath(name) !== null).toBe(refused);
    if (refused && !name.startsWith('-')) expect(validateSecretPath(name)).toBe('routeWord');
    // a folder is refused for its first segment only (the single-segment names such as `status` are no folder's)
    expect(validateSecretPath(name, 'folder') !== null).toBe(fixture.reservedFirstSegments.words.includes(name.split('/')[0].toLowerCase()));
  });

  it.each(['Folders', 'FOLDERS/x', 'Environments/a/b', 'Overview', 'IMPORT/x', 'Export', 'restore/x', 'Generate/y'])('refuses %s, whatever its case', name => {
    expect(validateSecretPath(name)).toBe('routeWord');
    expect(validateSecretPath(name, 'folder')).toBe('routeWord');
  });

  it.each(fixture.reservedNames)('refuses the single-segment name %s (any case) as a secret, not as a folder, not under a folder', name => {
    expect(validateSecretPath(name)).toBe('routeWord');
    expect(validateSecretPath(name.toUpperCase())).toBe('routeWord');
    expect(validateSecretPath(`${name}/x`, 'secret')).toBe(['import', 'export', 'restore', 'generate', 'overview', 'folders'].includes(name) ? 'routeWord' : null);
    expect(validateSecretPath(`prod/${name}`)).toBeNull();
    // a folder may be called `status`; `folders` and the others are refused as folders too
    expect(validateSecretPath(name, 'folder') === 'routeWord').toBe(['import', 'export', 'restore', 'generate', 'overview', 'folders'].includes(name));
  });

  it('refuses "-", "." and ".." as a segment', () => {
    for (const path of ['-', 'a/-', '.', 'a/..', '..']) expect(validateSecretPath(path)).not.toBeNull();
  });

  it('does not refuse a name that merely starts with a word, or one deeper in the path', () => {
    for (const path of ['imports', 'Imports', 'prod/folders', 'prod/import/x', 'overviews/x']) expect(validateSecretPath(path)).toBeNull();
  });

  it('a stored name is never refused for being a word (`existing`: access checks, references)', () => {
    expect(validateSecretPath('status', 'existing')).toBeNull();
    expect(validateSecretPath('folders/x', 'existing')).toBeNull();
  });

  it('says which word it is', () => {
    expect(routeWordOf('Folders/x')).toBe('Folders');
    expect(routeWordOf('status', 'secret')).toBe('status');
    expect(routeWordOf('status', 'folder')).toBeUndefined();
    expect(routeWordOf('prod/folders')).toBeUndefined();
  });
});
