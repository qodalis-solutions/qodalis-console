import type { Catalog } from '@qodalis/site-engine';
import type { Page, Part, PartKind } from '../api';

/**
 * The catalogue a part is edited with: every block but `shared` (a shared block cannot hold another one: the engine says `shared_in_part`).
 * A header or footer also gets `menu` and `logo` (the blocks its built-in version is made of); the catalogue has them for every kind, so
 * this keeps them whatever a later catalogue does for the other kinds.
 */
export function partCatalog(catalog: Catalog, kind: PartKind): Catalog {
  const keep = (type: string) => type !== 'shared';
  const chrome = kind === 'header' || kind === 'footer';
  const blocks = catalog.blocks.filter(b => keep(b.type) || (chrome && (b.type === 'menu' || b.type === 'logo')));
  return { ...catalog, blocks };
}

/**
 * A part as the page editor's state holds a page (the editor is one: the draft's `title` is the part's name, its address is empty and the
 * document is the part's). The page-only fields have the values of a draft page that never was published.
 */
export function partAsPage(part: Part): Page {
  return {
    id: part.id,
    siteId: part.siteId,
    parentId: null,
    slug: '',
    path: '',
    title: part.name,
    position: 0,
    layout: 'default',
    state: 'draft',
    kind: 'page',
    itemCollection: null,
    header: 'default',
    footer: 'default',
    publishedAt: null,
    updatedAt: part.updatedAt,
    updatedBy: part.updatedBy,
    childCount: 0,
    document: part.document,
    seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: true },
    inSitemap: false,
    revision: part.revision,
    publishedRevision: null,
    createdAt: part.createdAt,
    createdBy: part.createdBy,
  };
}

/** Where "Back" goes from the part editor: the page it was opened from (`?back=`, an address of this site's Console only), else the Design area of its kind. */
export function backTarget(raw: string | null, fallback: string): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : fallback;
}
