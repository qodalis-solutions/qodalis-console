import { renderPreviewDocument, type BundlePage, type DataRow, type SiteBundle, type ThemeTokens } from '@qodalis/site-engine';
import type { PageDraft } from './draft';
import { canvasDocument, scriptsSandbox } from './previewSafe';

/**
 * The draft bundle with the page `page.id` replaced by the editor's draft (its path is kept; a page that is not in the bundle,
 * e.g. a new draft, is added at `pagePath`, default `/<slug>`); every other page is untouched.
 */
export function previewBundle(draftBundle: SiteBundle, page: { id: string; kind?: 'page' | 'item'; itemCollection?: string | null } & PageDraft, pagePath?: string): SiteBundle {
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
    // The page's header and footer choice (the draft's, else the bundle's): `default`, `none` or a part id; the bundle's `parts` pass through untouched
    ...((page.header ?? existing?.header) !== undefined ? { header: page.header ?? existing?.header } : {}),
    ...((page.footer ?? existing?.footer) !== undefined ? { footer: page.footer ?? existing?.footer } : {}),
    // An item page keeps its kind (the bundle may predate it, e.g. a page that was just added)
    ...((page.kind ?? existing?.kind) === 'item' ? { kind: 'item' as const, itemCollection: page.itemCollection ?? existing?.itemCollection ?? null } : {}),
  };
  const pages = existing ? draftBundle.pages.map(p => (p.id === page.id ? next : p)) : [...draftBundle.pages, next];
  return { ...draftBundle, pages };
}

/**
 * The page's preview document, or the reason it cannot be rendered. `data` is the sample rows by collection id: the page's lists
 * are filled with them and an item page shows the first row of its collection (the engine says "not available" for a collection
 * without rows here). `html` is the canvas's document (no script can run in it: see previewSafe.ts); `scripts` is the page as it is
 * published, for the frame that runs scripts with an opaque origin, with the `sandbox` to give it.
 */
export function previewHtml(bundle: SiteBundle, pageId: string, data?: Record<string, DataRow[]>): { html: string; scripts: { html: string; sandbox: string } } | { error: string } {
  try {
    const doc = (data ? renderPreviewDocument(bundle, pageId, { data }) : renderPreviewDocument(bundle, pageId)) as { html: string; csp?: string; sandbox?: string };
    return { html: canvasDocument(doc.html, doc.csp), scripts: { html: doc.html, sandbox: scriptsSandbox(doc.sandbox) } };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** The bundle with another theme (the Theme tab's live preview). */
export function themePreviewBundle(bundle: SiteBundle, theme: ThemeTokens): SiteBundle {
  return { ...bundle, site: { ...bundle.site, theme } };
}
