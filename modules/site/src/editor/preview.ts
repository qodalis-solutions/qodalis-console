import { renderPreview, type BundlePage, type SiteBundle, type ThemeTokens } from '@qodalis/site-engine';
import type { PageDraft } from './draft';

/**
 * The draft bundle with the page `page.id` replaced by the editor's draft (its path is kept; a page that is not in the bundle,
 * e.g. a new draft, is added at `pagePath`, default `/<slug>`); every other page is untouched.
 */
export function previewBundle(draftBundle: SiteBundle, page: { id: string } & PageDraft, pagePath?: string): SiteBundle {
  const existing = draftBundle.pages.find(p => p.id === page.id);
  const next: BundlePage = {
    id: page.id,
    path: existing?.path ?? pagePath ?? `/${page.slug}`,
    title: page.title,
    layout: page.layout,
    document: page.document,
    seo: { ...page.seo },
    inSitemap: page.inSitemap,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  };
  const pages = existing ? draftBundle.pages.map(p => (p.id === page.id ? next : p)) : [...draftBundle.pages, next];
  return { ...draftBundle, pages };
}

/** The page's preview document, or the reason it cannot be rendered. */
export function previewHtml(bundle: SiteBundle, pageId: string): { html: string } | { error: string } {
  try {
    return { html: renderPreview(bundle, pageId) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** The bundle with another theme (the Theme tab's live preview). */
export function themePreviewBundle(bundle: SiteBundle, theme: ThemeTokens): SiteBundle {
  return { ...bundle, site: { ...bundle.site, theme } };
}
