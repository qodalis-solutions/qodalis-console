import { describe, expect, it } from 'vitest';
import { capabilitiesOf, editorLanguageOf, kindOf, NO_CAPABILITIES, termsOf } from './capabilities';
import type { DataExplorerCapabilities } from './api';

describe('capabilitiesOf', () => {
  it('is everything off, cancel by request, for a source of an older server', () => {
    const c = capabilitiesOf({ language: 'sql' });
    expect(c).toEqual(NO_CAPABILITIES);
    expect(c.cancel).toBe('request');
    expect(Object.entries(c).filter(([k, v]) => k !== 'cancel' && v !== false)).toEqual([]);
    expect(capabilitiesOf(undefined)).toEqual(NO_CAPABILITIES);
  });
  it('is the source\'s own when it has them', () => {
    const own: DataExplorerCapabilities = { ...NO_CAPABILITIES, objects: true, browse: 'cursor', cancel: 'database' };
    expect(capabilitiesOf({ language: 'redis', capabilities: own })).toBe(own);
  });
});

describe('kindOf and termsOf', () => {
  it.each([
    ['sql', 'relational', { object: 'table', field: 'column' }],
    ['json', 'document', { object: 'collection', field: 'field' }],
    ['redis', 'keyvalue', { object: 'key', field: 'field' }],
    ['elasticsearch', 'search', { object: 'index', field: 'field' }],
    ['graphql', 'other', { object: 'object', field: 'field' }],
  ])('falls back by language %s', (language, kind, terms) => {
    expect(kindOf({ language })).toBe(kind);
    expect(termsOf({ language })).toEqual(terms);
  });
  it('prefers what the server says', () => {
    const terms = { object: 'table', field: 'column', namespace: 'schema' } as const;
    expect(kindOf({ language: 'sql', kind: 'other' })).toBe('other');
    expect(termsOf({ language: 'sql', terms })).toBe(terms);
  });
});

describe('editorLanguageOf', () => {
  it.each([['sql', 'sql'], ['json', 'mongo'], ['redis', 'redis'], ['elasticsearch', 'http'], ['shell', 'text'], ['', 'text']])('%s -> %s', (language, expected) => {
    expect(editorLanguageOf({ language })).toBe(expected);
  });
});
