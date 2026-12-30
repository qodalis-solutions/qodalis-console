import type { BlockNode, BundlePage, BundlePart, PageDocument, SiteBundle } from '@qodalis/site-engine';
import type { PartKind } from '../api';

/** The id of the page the part editor renders (never a real page: a real id is a ULID). */
export const SHELL_PAGE_ID = '__qs-part-shell';
/** The ids of the blocks of the neutral shell (they are not in the part's document: the canvas never selects them). */
export const SHELL_BODY_ID = 'qs-shell-body';
export const SHELL_SHARED_ID = 'qs-shell-shared';

/** A part as the editor holds it: what the preview needs of the draft. */
export interface PartDraft {
  id: string;
  kind: PartKind;
  name: string;
  document: PageDocument;
}

/** The preview of a part: the bundle, the page to render in it and, for a part the engine renders by id, that id (`renderPreviewBlock`'s `partId`). */
export interface PartPreview {
  bundle: SiteBundle;
  pageId: string;
  /** Set for header, footer and shared parts (rendered through `bundle.parts`); absent for a saved block or page template (rendered as a page). */
  partId?: string;
}

/** Whether the engine renders this kind through `bundle.parts` (header, footer, shared), else the document is rendered as a page. */
export const isRenderedPart = (kind: PartKind): kind is 'header' | 'footer' | 'shared' => kind === 'header' || kind === 'footer' || kind === 'shared';

/** The part's kind as the engine's validation context (`{ part }`): header, footer and shared only; a saved block and a page template are validated as a page. */
export const partContextOf = (kind: PartKind): { part: 'header' | 'footer' | 'shared' } | undefined => (isRenderedPart(kind) ? { part: kind } : undefined);

const body = (text: string): BlockNode => ({ id: SHELL_BODY_ID, type: 'richText', settings: { body: text } });

/**
 * The preview of a part in a neutral shell, from the site's draft bundle (its theme, menus, media and the other pages stay) and the
 * part's draft document:
 *
 * - `header`: a page with a short placeholder text whose `header` is the part (the draft is in `bundle.parts` under its id) and whose footer is `none`;
 * - `footer`: the same with the footer and no header;
 * - `shared`: a page that holds one `shared` block pointing at the part, no header and no footer;
 * - `snippet` and `template`: a page whose blocks are the document's, no header and no footer (rendered as a page, not as a part).
 *
 * `placeholder` is the text of the neutral body (translated by the caller).
 */
export function partPreviewBundle(site: SiteBundle, part: PartDraft, placeholder = ''): PartPreview {
  const rendered = isRenderedPart(part.kind);
  const blocks: BlockNode[] =
    part.kind === 'header' || part.kind === 'footer'
      ? [body(placeholder)]
      : part.kind === 'shared'
        ? [{ id: SHELL_SHARED_ID, type: 'shared', settings: { part: part.id } }]
        : part.document.blocks;
  const shell: BundlePage = {
    id: SHELL_PAGE_ID,
    path: '/__part-preview',
    title: part.name,
    layout: 'default',
    document: { version: 1, blocks },
    seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: true },
    inSitemap: false,
    updatedAt: new Date(0).toISOString(),
    header: part.kind === 'header' ? part.id : 'none',
    footer: part.kind === 'footer' ? part.id : 'none',
  };
  const draft: BundlePart[] = rendered ? [{ id: part.id, kind: part.kind as BundlePart['kind'], name: part.name, document: part.document }] : [];
  const bundle: SiteBundle = {
    ...site,
    pages: [...site.pages.filter(p => p.id !== SHELL_PAGE_ID), shell],
    parts: [...(site.parts ?? []).filter(p => p.id !== part.id), ...draft],
  };
  return { bundle, pageId: SHELL_PAGE_ID, ...(rendered ? { partId: part.id } : {}) };
}
