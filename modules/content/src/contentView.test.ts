import { describe, expect, it } from 'vitest';
import { ApiError, type FormRules } from '@qodalis/console-kit';
import {
  abilities, bulkArticleActions, categoryTree, conflictKind, formFromArticle, fromLocalInput, inputFromForm, isDirty, newForm, newSourceForm, parseList,
  rowsToTerms, settableStatuses, slugify, sourceFormFrom, sourceInputFrom, toLocalInput, articleRules, sourceRules,
} from './contentView';
import { article, CATEGORIES, SOURCE } from './test/fixtures';

/** The field -> problem map the rules give a form (what `useForm` computes). */
function problemsOf<F extends Record<string, unknown>>(rules: FormRules<F>, values: F): Partial<Record<keyof F, unknown>> {
  const out: Partial<Record<keyof F, unknown>> = {};
  for (const name of Object.keys(values) as (keyof F)[]) {
    const list = [rules[name]].flat().filter(Boolean) as ((v: unknown, all: F) => unknown)[];
    for (const rule of list) {
      const problem = rule(values[name], values);
      if (problem) {
        out[name] = problem;
        break;
      }
    }
  }
  return out;
}
const msgs = { slug: 'slug!', publishAt: 'time!', terms: 'terms!' };
const REQUIRED = { key: 'formRequired' };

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
    const rules = articleRules(msgs);
    expect(problemsOf(rules, newForm())).toEqual({ title: REQUIRED });
    expect(problemsOf(rules, { ...newForm(), title: 'T', slug: 'Bad Slug' })).toEqual({ slug: 'slug!' });
    expect(problemsOf(rules, { ...newForm(), title: 'T', slug: 'good-1' })).toEqual({});
    expect(problemsOf(rules, { ...newForm(), title: 'T', kind: 'link', sourceUrl: 'ftp://x' })).toEqual({ sourceUrl: { key: 'formUrl' } });
    expect(problemsOf(rules, { ...newForm(), title: 'T', kind: 'link' })).toEqual({ sourceUrl: REQUIRED });
    expect(problemsOf(rules, { ...newForm(), title: 'T', sourceUrl: 'ftp://x' })).toEqual({});
    expect(problemsOf(rules, { ...newForm(), title: 'T', status: 'scheduled' })).toEqual({ publishAt: REQUIRED });
    expect(problemsOf(rules, { ...newForm(), title: 'T', kind: 'link', sourceUrl: 'https://x.example' })).toEqual({});
    expect(problemsOf(rules, { ...newForm(), title: 'T', terms: [{ key: ' ', values: 'MD' }] })).toEqual({ terms: 'terms!' });
    expect(problemsOf(rules, { ...newForm(), title: 'T', terms: [{ key: '', values: '' }, { key: 'k', values: '' }] })).toEqual({});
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

describe('sources', () => {
  it('validates and builds the request, the id only when creating and given', () => {
    const rules = sourceRules({ terms: 'terms!', patterns: 'patterns!', color: 'color!', group: 'group!' });
    expect(problemsOf(rules, newSourceForm())).toEqual({ name: REQUIRED, feedUrl: REQUIRED });
    const form = { ...newSourceForm(), id: ' ecb ', name: ' ECB ', feedUrl: 'https://ecb.example/rss', intervalMinutes: '30', terms: [{ key: 'currencies', values: 'EUR' }] };
    expect(problemsOf(rules, form)).toEqual({});
    expect(sourceInputFrom(form, true)).toMatchObject({ id: 'ecb', name: 'ECB', intervalMinutes: 30, summaryLength: 300, language: null, terms: { currencies: ['EUR'] } });
    expect(sourceInputFrom(form, false)).not.toHaveProperty('id');
    expect(sourceInputFrom(form, false)).toMatchObject({ excludeUrlPatterns: [], maxAgeDays: null, shortName: null, color: null, website: null, group: null });
    expect(problemsOf(rules, { ...form, intervalMinutes: '0', summaryLength: 'x' })).toEqual({ summaryLength: { key: 'formInteger' }, intervalMinutes: { key: 'formMin', params: { min: 1 } } });
  });
});

describe('source import options', () => {
  const rules = sourceRules({ terms: 'terms!', patterns: 'patterns!', color: 'color!', group: 'group!' });
  const base = { ...newSourceForm(), name: 'N', feedUrl: 'https://a.example/rss' };

  it('builds the new fields', () => {
    const form = { ...base, excludeUrlPatterns: ' /video/ \n\n/Live\r\n', maxAgeDays: '30', shortName: ' BNM ', color: '#1A73e8', website: ' https://bnm.example ', group: 'bnm' };
    expect(problemsOf(rules, form)).toEqual({});
    expect(sourceInputFrom(form, false)).toMatchObject({ excludeUrlPatterns: ['/video/', '/Live'], maxAgeDays: 30, shortName: 'BNM', color: '#1A73e8', website: 'https://bnm.example', group: 'bnm' });
  });

  it('reads them back from a source', () => {
    const f = sourceFormFrom({ ...SOURCE, excludeUrlPatterns: ['a', 'b'], maxAgeDays: 7, shortName: 'E', color: '#000000', website: 'https://e.example', group: 'g' });
    expect(f).toMatchObject({ excludeUrlPatterns: 'a\nb', maxAgeDays: '7', shortName: 'E', color: '#000000', website: 'https://e.example', group: 'g' });
    expect(sourceFormFrom(SOURCE)).toMatchObject({ excludeUrlPatterns: '', maxAgeDays: '', shortName: '', color: '', website: '', group: '' });
  });

  it('rejects out-of-range and malformed values', () => {
    expect(problemsOf(rules, { ...base, maxAgeDays: '0' })).toEqual({ maxAgeDays: { key: 'formMin', params: { min: 1 } } });
    expect(problemsOf(rules, { ...base, maxAgeDays: '3651' })).toEqual({ maxAgeDays: { key: 'formMax', params: { max: 3650 } } });
    expect(problemsOf(rules, { ...base, maxAgeDays: '1.5' })).toEqual({ maxAgeDays: { key: 'formInteger' } });
    expect(problemsOf(rules, { ...base, shortName: 'x'.repeat(33) })).toEqual({ shortName: { key: 'formTooLong', params: { max: 32 } } });
    expect(problemsOf(rules, { ...base, color: 'red' })).toEqual({ color: 'color!' });
    expect(problemsOf(rules, { ...base, color: '#abc' })).toEqual({ color: 'color!' });
    expect(problemsOf(rules, { ...base, website: 'ftp://x' })).toEqual({ website: { key: 'formUrl' } });
    expect(problemsOf(rules, { ...base, website: 'https://x.example/' + 'a'.repeat(300) })).toEqual({ website: { key: 'formTooLong', params: { max: 300 } } });
    expect(problemsOf(rules, { ...base, group: 'a b' })).toEqual({ group: 'group!' });
    expect(problemsOf(rules, { ...base, group: 'a/b' })).toEqual({ group: 'group!' });
    expect(problemsOf(rules, { ...base, group: 'a.b_c-1' })).toEqual({});
    expect(problemsOf(rules, { ...base, group: 'a'.repeat(65) })).toEqual({ group: 'group!' });
    expect(problemsOf(rules, { ...base, excludeUrlPatterns: Array(21).fill('x').join('\n') })).toEqual({ excludeUrlPatterns: 'patterns!' });
    expect(problemsOf(rules, { ...base, excludeUrlPatterns: 'x'.repeat(201) })).toEqual({ excludeUrlPatterns: 'patterns!' });
    expect(problemsOf(rules, { ...base, excludeUrlPatterns: Array(20).fill('x'.repeat(200)).join('\n') })).toEqual({});
  });
});
