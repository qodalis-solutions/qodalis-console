// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { catalog } from '@qodalis/site-engine';
import { siteServer } from '../test/server';
import { draftErrors, type PageDraft } from './draft';
import { collectionOf, isRequiredIn, needsEnv, rowFieldHidden, takesTokens, type FieldEnv } from './fieldEnv';
import type { AnyField } from './fieldValue';
import { localErrors } from './fieldValue';
import { insertToken, tokenOf } from './insertToken';
import { blockIssues, issueText, pageIssues } from './issues';
import { addTarget } from './outlineModel';
import { previewBundle, previewHtml } from './preview';
import { collectionsUsed, previewData, rowFirst, type SampleEntry } from './sampleRows';
import { docOf, leaf } from './testing';

const def = (type: string) => catalog.blocks.find(b => b.type === type)!;
const field = (type: string, name: string) => def(type).fields.find(f => f.name === name) as AnyField;
const env = (settings: Record<string, unknown>, page: FieldEnv['page'] = { kind: 'page', itemCollection: null }): FieldEnv => ({ blockType: 'data-list', settings, fields: def('data-list').fields as AnyField[], page });

describe('field environment', () => {
  it('requiredWhen counts the sibling select, its default included', () => {
    const title = field('data-list', 'titleField');
    expect(isRequiredIn(title, env({}))).toBe(true); // layout defaults to cards
    expect(isRequiredIn(title, env({ layout: 'list' }))).toBe(true);
    expect(isRequiredIn(title, env({ layout: 'table' }))).toBe(false);
    expect(isRequiredIn(field('data-list', 'itemPage'), env({ linkTo: 'item' }))).toBe(true);
    expect(isRequiredIn(field('data-list', 'itemPage'), env({}))).toBe(false);
    expect(isRequiredIn(title, undefined)).toBe(false);
    expect(localErrors(title, undefined, true)).toEqual({ key: 'form.error.required' });
    expect(localErrors(title, undefined, false)).toBeNull();
  });

  it('reads the collection from the sibling, else from the item page', () => {
    const f = field('data-list', 'titleField');
    expect(collectionOf(f, env({ collection: 'content/articles' }))).toBe('content/articles');
    expect(collectionOf(f, env({}))).toBeNull();
    expect(collectionOf(field('data-text', 'field'), { ...env({}), page: { kind: 'item', itemCollection: 'content/articles' } })).toBe('content/articles');
    expect(collectionOf(field('data-text', 'field'), env({}))).toBeNull();
  });

  it('knows which fields read the settings, which hold tokens and which row fields hide', () => {
    expect(needsEnv(field('data-list', 'filters'), 'data-list')).toBe(true);
    expect(needsEnv(field('data-list', 'itemPage'), 'data-list')).toBe(true);
    expect(needsEnv(field('hero', 'title'), 'hero')).toBe(false);
    expect(takesTokens(field('hero', 'title'))).toBe(true);
    expect(takesTokens(field('data-list', 'heading'))).toBe(false);
    expect(takesTokens(field('section', 'anchor'))).toBe(false);
    expect(takesTokens(field('hero', 'layout'))).toBe(false);
    expect(rowFieldHidden('data-list', 'filters', 'value', { op: 'empty' })).toBe(true);
    expect(rowFieldHidden('data-list', 'filters', 'value', { op: 'notEmpty' })).toBe(true);
    expect(rowFieldHidden('data-list', 'filters', 'value', { op: 'eq' })).toBe(false);
    expect(rowFieldHidden('data-list', 'filters', 'field', { op: 'empty' })).toBe(false);
  });
});

describe('insertToken', () => {
  it('replaces the selection, clamps the positions and appends without one', () => {
    expect(insertToken('abcd', 1, 3, '{{x}}')).toEqual({ value: 'a{{x}}d', caret: 6 });
    expect(insertToken('ab', null, null, '{{x}}')).toEqual({ value: 'ab{{x}}', caret: 7 });
    expect(insertToken('ab', 9, 20, '{{x}}').value).toBe('ab{{x}}');
    expect(tokenOf('date', 'date')).toBe('{{date|date}}');
  });
});

describe('issues', () => {
  const err = (code: string, path: string, blockId?: string) => ({ code, path, blockId, message: `engine ${code}` });
  const text = issueText(key => ({ 'site.issue.unknown_field': 'Friendly field', 'site.issue.not_an_item_collection.page': 'Friendly page' } as Record<string, string>)[key] ?? key);
  it('words the data codes and leaves the others to the engine', () => {
    expect(text(err('unknown_field', 'x'))).toBe('Friendly field');
    expect(text(err('not_an_item_collection', 'itemCollection'))).toBe('Friendly page');
    expect(text(err('unknown_collection', 'x'))).toBe('engine unknown_collection'); // no text: the engine's
    expect(text(err('required', 'x'))).toBe('engine required');
  });
  it('separates the issues of the block and of the page from those of the settings', () => {
    const errors = [err('item_block_outside_item_page', 'blocks[0].type', 'a'), err('unknown_field', 'blocks[0].settings.field', 'a'), err('not_an_item_collection', 'itemCollection')];
    expect(blockIssues(errors, 'a')).toEqual(['engine item_block_outside_item_page']);
    expect(pageIssues(errors)).toEqual(['engine not_an_item_collection']);
  });
});

describe('validation with the page and the collections', () => {
  const draft = (document: PageDraft['document']): PageDraft => ({ title: 'T', slug: 't', layout: 'default', seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, inSitemap: true, document });
  const refs = { mediaIds: [], formIds: [], pageIds: ['pi'], collections: { 'content/articles': { keyField: 'slug', fields: [{ name: 'title', type: 'text' as const }] } }, itemPages: { pi: 'content/articles' } };
  const codes = (d: PageDraft, page?: { kind: 'page' | 'item'; itemCollection: string | null }) => draftErrors(d, catalog, refs, { page }).document.map(e => e.code);
  it('refuses item blocks on an ordinary page only', () => {
    const d = draft(docOf(leaf('a', 'data-text', { field: 'title' })));
    // the data-text field takes long texts: `title` is a text, so also unknown_field
    expect(codes(d, { kind: 'page', itemCollection: null })).toContain('item_block_outside_item_page');
    expect(codes(d, { kind: 'item', itemCollection: 'content/articles' })).not.toContain('item_block_outside_item_page');
  });
  it('checks collections, fields, paged lists and the item page of a list', () => {
    const d = draft(docOf(
      leaf('a', 'data-list', { collection: 'content/gone', paged: true }),
      leaf('b', 'data-list', { collection: 'content/articles', titleField: 'nope', paged: true }),
    ));
    expect(codes(d)).toEqual(expect.arrayContaining(['unknown_collection', 'unknown_field', 'multiple_paged_lists']));
    const wrong = draft(docOf(leaf('c', 'data-list', { collection: 'content/articles', titleField: 'title', linkTo: 'item', itemPage: { type: 'page', pageId: 'p2' } })));
    expect(draftErrors(wrong, catalog, { ...refs, pageIds: ['pi', 'p2'] }, {}).document.map(e => e.code)).toContain('not_an_item_collection');
    expect(codes(draft(docOf(leaf('c', 'data-list', { collection: 'content/articles', titleField: 'title', linkTo: 'item', itemPage: { type: 'page', pageId: 'pi' } }))))).toEqual([]);
  });
  it('checks the page collection of an item page', () => {
    expect(codes(draft(docOf()), { kind: 'item', itemCollection: 'content/gone' })).toContain('unknown_collection');
  });
});

describe('block library rule', () => {
  it('adds an item-only block on an item page only', () => {
    const doc = docOf();
    expect(addTarget(doc, catalog, null, 'data-text')).toEqual({ problem: 'item_only' });
    expect('problem' in addTarget(doc, catalog, null, 'data-text', 'item')).toBe(false);
    expect('problem' in addTarget(doc, catalog, null, 'data-list')).toBe(false);
  });
});

describe('sample rows helpers', () => {
  const rows = [{ k: 'a' }, { k: 'b' }, { k: 'c' }];
  it('finds the collections of the lists (nested too) and of an item page, once each', () => {
    const doc = docOf(
      { id: 's', type: 'section', settings: {}, children: [leaf('l1', 'data-list', { collection: 'content/articles' })] },
      leaf('l2', 'data-list', { collection: 'content/articles' }),
      leaf('l3', 'data-list', { collection: 'datasets/people' }),
      leaf('l4', 'data-list', {}),
    );
    expect(collectionsUsed(doc, { kind: 'page', itemCollection: null })).toEqual(['content/articles', 'datasets/people']);
    expect(collectionsUsed(doc, { kind: 'item', itemCollection: 'forms/x' })).toEqual(['forms/x', 'content/articles', 'datasets/people']);
  });
  it('puts the chosen row first and passes only what is loaded', () => {
    expect(rowFirst(rows, 2)).toEqual([{ k: 'c' }, { k: 'a' }, { k: 'b' }]);
    expect(rowFirst(rows, 0)).toEqual(rows);
    const ready: SampleEntry = { status: 'ready', rows, keyField: 'k', loaded: true };
    const entries = { a: ready, b: { status: 'failed', rows: [], keyField: null, loaded: false } as SampleEntry, c: { status: 'loading', rows: [], keyField: null, loaded: false } as SampleEntry };
    expect(previewData(entries, ['a', 'b', 'c', 'd'], 'a', 1)).toEqual({ a: [{ k: 'b' }, { k: 'a' }, { k: 'c' }] });
    expect(previewData({ a: { ...ready, status: 'loading' } }, ['a'], null, 0)).toEqual({ a: rows });
  });
});

describe('previewHtml with data', () => {
  it('fills an item page with the first row and keeps its kind in the bundle', () => {
    const server = siteServer();
    const bundle = server.bundleOf('s1', true);
    const next = previewBundle({ ...bundle, collections: { 'content/articles': { keyField: 'slug', fields: [{ name: 'title', type: 'text' }] } } }, {
      id: 'item', title: 'Post', slug: 'post', layout: 'default', seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, inSitemap: true,
      document: docOf(leaf('h', 'heading', { text: '{{title}}!' })), kind: 'item', itemCollection: 'content/articles',
    }, '/blog/[key]');
    expect(next.pages.at(-1)).toMatchObject({ kind: 'item', itemCollection: 'content/articles' });
    const out = previewHtml(next, 'item', { 'content/articles': [{ title: 'Hello', slug: 'hello' }] });
    expect('html' in out && out.html).toContain('Hello!');
  });
});
