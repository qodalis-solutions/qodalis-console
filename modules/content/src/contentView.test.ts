import { describe, expect, it } from 'vitest';
import { ApiError } from '@qodalis/console-kit';
import {
  abilities, bulkArticleActions, categoryTree, conflictKind, formFromArticle, fromLocalInput, inputFromForm, isDirty, moderationOrder, newForm, newSourceForm, parseList,
  rowsToTerms, settableStatuses, slugify, sourceInputFrom, toLocalInput, validateForm, validateSource,
} from './contentView';
import { article, comment, CATEGORIES } from './test/fixtures';

const can = (...permissions: string[]) => abilities(p => permissions.includes(p));

describe('permissions', () => {
  it('maps the plugin permissions', () => {
    expect(can('content:write', 'content:publish')).toEqual({ write: true, publish: true, sources: false, moderate: false, admin: false });
  });

  it('lets editors without content:publish set only the statuses that do not publish', () => {
    expect(settableStatuses(can('content:write'))).toEqual(['draft', 'hidden', 'archived']);
    expect(settableStatuses(can('content:write'), 'published')).toEqual(['draft', 'published', 'hidden', 'archived']);
    expect(settableStatuses(can('content:write', 'content:publish'))).toHaveLength(5);
  });

  it('offers the bulk actions the permissions allow', () => {
    expect(bulkArticleActions(can())).toEqual([]);
    expect(bulkArticleActions(can('content:write'))).toEqual(['hide', 'archive', 'draft']);
    expect(bulkArticleActions(can('content:write', 'content:publish', 'content:admin'))).toEqual(['publish', 'hide', 'archive', 'draft', 'delete']);
  });
});

describe('slugify', () => {
  it('folds to lowercase ASCII with hyphens', () => {
    expect(slugify('Ținta BNM: dobânda 5%!')).toBe('tinta-bnm-dobanda-5');
    expect(slugify('Größe  über Ärger')).toBe('grosse-uber-arger');
    expect(slugify('  --  ')).toBe('');
  });
});

describe('lists and taxonomies', () => {
  it('parses separated values without empties or repeats', () => {
    expect(parseList('a, b;c\n a ,, B')).toEqual(['a', 'b', 'c']);
    expect(parseList('Rates, ECB', true)).toEqual(['rates', 'ecb']);
  });

  it('turns rows into taxonomies, dropping empty rows and merging repeated keys', () => {
    expect(rowsToTerms([{ key: ' Countries ', values: 'MD, RO' }, { key: '', values: 'x' }, { key: 'empty', values: '' }, { key: 'countries', values: 'RO, UA' }])).toEqual({ countries: ['MD', 'RO', 'UA'] });
  });
});

describe('publish time', () => {
  it('round-trips the viewer-local datetime through ISO UTC', () => {
    const iso = '2026-12-14T09:30:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('nonsense')).toBeNull();
  });
});

describe('the article form', () => {
  it('builds a save from an article, with the revision and without a body for links', () => {
    const a = article('a1', { revision: 3, tags: ['ecb'], terms: { countries: ['MD'] }, categories: ['c1'], authors: ['Ana', 'Dan'] });
    const form = formFromArticle(a);
    expect(isDirty(form, formFromArticle(a))).toBe(false);
    const input = inputFromForm(form, a.revision);
    expect(input).toMatchObject({ kind: 'article', title: 'Title a1', slug: 'a1', revision: 3, tags: ['ecb'], terms: { countries: ['MD'] }, categories: ['c1'], authors: ['Ana', 'Dan'], publishAt: null });
    expect(input.body).toContain('Heading');
    expect(input).not.toHaveProperty('sourceUrl');
    const link = inputFromForm({ ...form, kind: 'link', sourceUrl: ' https://x.example/s ' });
    expect(link.sourceUrl).toBe('https://x.example/s');
    expect(link).not.toHaveProperty('body');
    expect(link).not.toHaveProperty('revision');
  });

  it('lets the server make the slug when empty, and sends publishAt only when scheduled', () => {
    const form = { ...newForm(), title: 'Hello', status: 'scheduled' as const, publishAt: '2026-12-20T10:00' };
    const input = inputFromForm(form);
    expect(input).not.toHaveProperty('slug');
    expect(input).not.toHaveProperty('commentsMode');
    expect(inputFromForm({ ...form, commentsMode: 'hidden' }).commentsMode).toBe('hidden');
    expect(input.publishAt).toBe(new Date('2026-12-20T10:00').toISOString());
    expect(inputFromForm({ ...form, status: 'draft' }).publishAt).toBeNull();
  });

  it('finds what stops a save', () => {
    expect(validateForm(newForm())).toEqual({ title: 'required' });
    expect(validateForm({ ...newForm(), title: 'T', slug: 'Bad Slug' })).toEqual({ slug: 'invalid' });
    expect(validateForm({ ...newForm(), title: 'T', kind: 'link', sourceUrl: 'ftp://x' })).toEqual({ sourceUrl: 'invalid' });
    expect(validateForm({ ...newForm(), title: 'T', status: 'scheduled' })).toEqual({ publishAt: 'required' });
    expect(validateForm({ ...newForm(), title: 'T', kind: 'link', sourceUrl: 'https://x.example' })).toEqual({});
  });
});

describe('conflicts', () => {
  it('tells a taken slug from a stale revision', () => {
    expect(conflictKind(new ApiError(409, 'slug taken', { error: 'slug taken', field: 'slug' }))).toBe('slug');
    expect(conflictKind(new ApiError(409, 'stale', { error: 'The article changed', field: 'revision' }))).toBe('stale');
    expect(conflictKind(new ApiError(409, 'stale'))).toBe('stale');
    expect(conflictKind(new ApiError(400, 'bad', { field: 'slug' }))).toBeNull();
    expect(conflictKind(new Error('x'))).toBeNull();
  });
});

describe('categories', () => {
  it('lists the tree depth first, by position', () => {
    const flat = [...CATEGORIES, { id: 'c3', parentId: null, slug: 'other', name: 'Other', position: 1, articleCount: 0 }, { id: 'c4', parentId: 'c1', slug: 'fed', name: 'Fed', position: 1, articleCount: 0 }];
    expect(categoryTree(flat).map(n => [n.category.id, n.depth])).toEqual([['c1', 0], ['c2', 1], ['c4', 1], ['c3', 0]]);
  });

  it('keeps orphans and cycles visible', () => {
    const tree = categoryTree([
      { id: 'x', parentId: 'gone', slug: 'x', name: 'X', position: 0, articleCount: 0 },
      { id: 'a', parentId: 'b', slug: 'a', name: 'A', position: 0, articleCount: 0 },
      { id: 'b', parentId: 'a', slug: 'b', name: 'B', position: 0, articleCount: 0 },
    ]);
    expect(tree.map(n => n.category.id).sort()).toEqual(['a', 'b', 'x']);
  });
});

describe('moderation order', () => {
  it('puts reported comments first, then the oldest', () => {
    const ordered = moderationOrder([
      comment('new', { createdAt: '2026-12-13T00:00:00Z' }),
      comment('old', { createdAt: '2026-12-10T00:00:00Z' }),
      comment('reported', { createdAt: '2026-12-12T00:00:00Z', reportCount: 2 }),
    ]);
    expect(ordered.map(c => c.id)).toEqual(['reported', 'old', 'new']);
  });
});

describe('sources', () => {
  it('validates and builds the request, the id only when creating and given', () => {
    expect(validateSource(newSourceForm())).toEqual({ name: 'required', feedUrl: 'invalid' });
    const form = { ...newSourceForm(), id: ' ecb ', name: ' ECB ', feedUrl: 'https://ecb.example/rss', intervalMinutes: '30', terms: [{ key: 'currencies', values: 'EUR' }] };
    expect(validateSource(form)).toEqual({});
    expect(sourceInputFrom(form, true)).toMatchObject({ id: 'ecb', name: 'ECB', intervalMinutes: 30, summaryLength: 300, language: null, terms: { currencies: ['EUR'] } });
    expect(sourceInputFrom(form, false)).not.toHaveProperty('id');
    expect(validateSource({ ...form, intervalMinutes: '0', summaryLength: 'x' })).toEqual({ summaryLength: 'invalid', intervalMinutes: 'invalid' });
  });
});
