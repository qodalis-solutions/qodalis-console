import { describe, expect, it } from 'vitest';
import { catalog, type Refs } from '@qodalis/site-engine';
import type { Page } from '../api';
import { page } from '../test/server';
import { draftErrors, draftOf, hasDraftErrors, isSameDraft, slugFromTitle, toInput, type PageDraft } from './draft';
import { deepFreeze, docOf, leaf } from './testing';

const draft = (extra: Partial<PageDraft> = {}): PageDraft => ({
  title: 'About',
  slug: 'about',
  layout: 'default',
  seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false },
  inSitemap: true,
  document: docOf(leaf('a', 'richText', { body: 'Hello' })),
  ...extra,
});

describe('draftOf / toInput', () => {
  it('takes only the editable fields of a page', () => {
    const p: Page = page('p9', { title: 'T', slug: 's', layout: 'narrow', inSitemap: false });
    expect(Object.keys(draftOf(p)).sort()).toEqual(['document', 'footer', 'header', 'inSitemap', 'layout', 'seo', 'slug', 'title']);
    expect(draftOf(p)).toMatchObject({ title: 'T', slug: 's', layout: 'narrow', inSitemap: false, document: p.document });
  });

  it('builds the input with the revision and trims canonicalUrl and description', () => {
    const d = draft({ seo: { title: ' T ', description: '  desc ', ogImageMediaId: 'm1', canonicalUrl: ' https://x.example/a ', noindex: true } });
    const input = toInput(d, 7);
    expect(input).toEqual({
      title: 'About',
      slug: 'about',
      layout: 'default',
      document: d.document,
      seo: { title: ' T ', description: 'desc', ogImageMediaId: 'm1', canonicalUrl: 'https://x.example/a', noindex: true },
      inSitemap: true,
      revision: 7,
    });
  });
});

describe('isSameDraft', () => {
  it('compares by value', () => {
    expect(isSameDraft(draft(), draft())).toBe(true);
    expect(isSameDraft(draft(), draft({ title: 'Other' }))).toBe(false);
    expect(isSameDraft(draft(), draft({ document: docOf(leaf('a', 'richText', { body: 'Hello!' })) }))).toBe(false);
  });
});

describe('draftErrors', () => {
  it('is clean for a good draft', () => {
    const errors = draftErrors(draft(), catalog);
    expect(errors).toEqual({ title: null, slug: null, document: [] });
    expect(hasDraftErrors(errors)).toBe(false);
  });

  it('requires a title of 1 to 200 characters (code points)', () => {
    expect(draftErrors(draft({ title: '' }), catalog).title).toBe('required');
    expect(draftErrors(draft({ title: '   ' }), catalog).title).toBe('required');
    expect(draftErrors(draft({ title: 'a'.repeat(200) }), catalog).title).toBeNull();
    expect(draftErrors(draft({ title: 'a'.repeat(201) }), catalog).title).toBe('too_long');
    expect(draftErrors(draft({ title: '😀'.repeat(200) }), catalog).title).toBeNull();
  });

  it('checks the slug', () => {
    expect(draftErrors(draft({ slug: '' }), catalog).slug).toBeNull();
    expect(draftErrors(draft({ slug: '' }), catalog, undefined, { home: false }).slug).toBe('required');
    expect(draftErrors(draft({ slug: '' }), catalog, undefined, { home: true }).slug).toBeNull();
    for (const slug of ['About', 'a b', 'a/b', 'ä', 'a_b', 'x'.repeat(101)]) expect(draftErrors(draft({ slug }), catalog).slug).toBe('invalid_slug');
    for (const slug of ['a', 'a-b-2', '0', 'x'.repeat(100)]) expect(draftErrors(draft({ slug }), catalog).slug).toBeNull();
  });

  it('reports document errors with block ids, after normalizing', () => {
    const d = draft({ document: docOf(leaf('h', 'hero', { title: '', bogusKey: 1 })) });
    const errors = draftErrors(d, catalog);
    expect(errors.document.length).toBeGreaterThan(0);
    expect(errors.document[0].blockId).toBe('h');
    expect(hasDraftErrors(errors)).toBe(true);
  });

  it('checks references against the given ids', () => {
    const refs = (mediaIds: string[]): Refs => ({ mediaIds, formIds: [], pageIds: [] });
    const d = draft({ document: docOf(leaf('i', 'image', { image: 'm1', alt: 'x' })) });
    expect(draftErrors(d, catalog, refs(['m1'])).document).toEqual([]);
    expect(draftErrors(d, catalog, refs([])).document.length).toBeGreaterThan(0);
  });

  it('does not mutate the draft', () => {
    const d = deepFreeze(draft({ document: docOf(leaf('h', 'hero', { title: 'x', bogusKey: 1 })) }));
    expect(() => draftErrors(d, catalog)).not.toThrow();
  });
});

describe('slugFromTitle', () => {
  it.each([
    ['About us', 'about-us'],
    ['  Hello,   World!  ', 'hello-world'],
    ['Café crème', 'cafe-creme'],
    ['Größe & Maße', 'grosse-masse'],
    ['Ștefan cel Mare', 'stefan-cel-mare'],
    ['---a---b---', 'a-b'],
    ['Привет', ''],
    ['', ''],
    ['2026 plans', '2026-plans'],
  ])('%s -> %s', (title, slug) => {
    expect(slugFromTitle(title)).toBe(slug);
  });

  it('is at most 100 characters and never ends with a dash', () => {
    const slug = slugFromTitle(`${'a'.repeat(99)} b`);
    expect(slug).toBe('a'.repeat(99));
    expect(slugFromTitle('word '.repeat(40)).length).toBeLessThanOrEqual(100);
    expect(slugFromTitle('word '.repeat(40))).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});
