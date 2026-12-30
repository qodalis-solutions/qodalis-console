// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { defaultTheme, type SiteBundle } from '@qodalis/site-engine';
import { siteServer } from '../test/server';
import { previewBundle, previewHtml, themePreviewBundle } from './preview';
import type { PageDraft } from './draft';
import { deepFreeze, docOf, leaf } from './testing';

const base = () => deepFreeze(siteServer().bundleOf('s1', true));
const draft = (extra: Partial<PageDraft> = {}): PageDraft => ({
  title: 'Edited title',
  slug: 'edited',
  layout: 'narrow',
  seo: { title: 'S', description: 'D', ogImageMediaId: null, canonicalUrl: '', noindex: true },
  inSitemap: false,
  document: docOf(leaf('n1', 'hero', { title: 'Edited hero' })),
  ...extra,
});

describe('previewBundle', () => {
  it('replaces the page content and keeps its path and the other pages', () => {
    const bundle: SiteBundle = base();
    const target = bundle.pages[1];
    const next = previewBundle(bundle, { id: target.id, ...draft() });
    const page = next.pages.find(p => p.id === target.id)!;
    expect(page).toMatchObject({ path: target.path, title: 'Edited title', layout: 'narrow', inSitemap: false, updatedAt: target.updatedAt });
    expect(page.document).toEqual(draft().document);
    expect(page.seo.noindex).toBe(true);
    expect(next.pages.map(p => p.id)).toEqual(bundle.pages.map(p => p.id));
    for (const other of bundle.pages) if (other.id !== target.id) expect(next.pages.find(p => p.id === other.id)).toBe(other);
    expect(next.site).toBe(bundle.site);
    expect(next.menus).toBe(bundle.menus);
  });

  it('adds a page that is not in the bundle at the given path (or its slug)', () => {
    const bundle: SiteBundle = base();
    const added = previewBundle(bundle, { id: 'new', ...draft() }, '/blog/edited');
    expect(added.pages).toHaveLength(bundle.pages.length + 1);
    expect(added.pages[added.pages.length - 1]).toMatchObject({ id: 'new', path: '/blog/edited' });
    expect(previewBundle(bundle, { id: 'new', ...draft() }).pages.at(-1)!.path).toBe('/edited');
  });
});

describe('previewHtml', () => {
  it('gives the canvas a document with our policy first in head and no script, and the page as published for the frame that runs scripts', () => {
    const bundle: SiteBundle = base();
    const id = bundle.pages[0].id;
    const result = previewHtml(previewBundle(bundle, { id, ...draft() }), id);
    if (!('html' in result)) throw new Error('not rendered');
    const doc = new DOMParser().parseFromString(result.html, 'text/html');
    expect(doc.head.firstElementChild!.getAttribute('content')).toBe("script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
    expect(doc.querySelector('script')).toBeNull();
    expect(result.scripts.sandbox).toBe('allow-scripts');
    expect(result.scripts.html).toContain('Edited hero');
  });

  it('renders the draft', () => {
    const bundle: SiteBundle = base();
    const id = bundle.pages[0].id;
    const result = previewHtml(previewBundle(bundle, { id, ...draft() }), id);
    expect('html' in result && result.html).toContain('Edited hero');
    expect('html' in result && result.html).toContain('data-block-id="n1"');
  });

  it('returns the error instead of throwing', () => {
    const result = previewHtml(base(), 'no-such-page');
    expect(result).toHaveProperty('error');
    expect((result as { error: string }).error.length).toBeGreaterThan(0);
  });
});

describe('themePreviewBundle', () => {
  it('replaces only the theme', () => {
    const bundle: SiteBundle = base();
    const theme = { ...defaultTheme, radius: 24 };
    const next = themePreviewBundle(bundle, theme);
    expect(next.site.theme.radius).toBe(24);
    expect(next.site.name).toBe(bundle.site.name);
    expect(next.pages).toBe(bundle.pages);
    expect(bundle.site.theme).toBe(bundle.site.theme);
    expect(bundle.site.theme.radius).toBe(defaultTheme.radius);
  });
});
