import { normalizeDocument, validateDocument, type Catalog, type PageContext, type PageDocument, type Refs, type ValidationError } from '@qodalis/site-engine';
import type { Page, PageInput, PageLayout, PageSeo } from '../api';

/** What the editor changes of a page. */
export interface PageDraft {
  title: string;
  slug: string;
  layout: PageLayout;
  seo: PageSeo;
  inSitemap: boolean;
  document: PageDocument;
  /** `default` (the site's), `none` or a header part id (absent: left as it is on the server). */
  header?: string;
  /** `default`, `none` or a footer part id. */
  footer?: string;
}

export function draftOf(page: Page): PageDraft {
  return { title: page.title, slug: page.slug, layout: page.layout, seo: { ...page.seo }, inSitemap: page.inSitemap, document: page.document, header: page.header ?? 'default', footer: page.footer ?? 'default' };
}

/** The body of PUT /pages/{id}: the draft's fields and the revision it was loaded at; the SEO texts are trimmed. */
export function toInput(draft: PageDraft, revision: number): PageInput {
  return {
    title: draft.title,
    slug: draft.slug,
    layout: draft.layout,
    document: draft.document,
    seo: { ...draft.seo, canonicalUrl: draft.seo.canonicalUrl.trim(), description: draft.seo.description.trim() },
    inSitemap: draft.inSitemap,
    ...(draft.header !== undefined ? { header: draft.header } : {}),
    ...(draft.footer !== undefined ? { footer: draft.footer } : {}),
    revision,
  };
}

export const isSameDraft = (a: PageDraft, b: PageDraft): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export const TITLE_MAX = 200;
export const SLUG_MAX = 100;
const SLUG = /^[a-z0-9-]{1,100}$/;

export interface DraftErrors {
  /** `required` | `too_long` | null. */
  title: string | null;
  /** `required` | `invalid_slug` | null. */
  slug: string | null;
  document: ValidationError[];
}

/**
 * What stops a save. The title and slug errors are codes (the UI words them); `home: false` makes an empty slug an error
 * (only the home page has one).
 */
export function draftErrors(draft: PageDraft, catalog: Catalog, refs?: Refs, options: { home?: boolean; /** The page's kind and collection (the engine's 4th argument): absent, an ordinary page. */ page?: PageContext } = {}): DraftErrors {
  let title: string | null = null;
  if (!draft.title.trim()) title = 'required';
  else if ([...draft.title].length > TITLE_MAX) title = 'too_long';
  let slug: string | null = null;
  if (draft.slug === '') {
    if (options.home === false) slug = 'required';
  } else if (!SLUG.test(draft.slug)) slug = 'invalid_slug';
  return { title, slug, document: validateDocument(normalizeDocument(draft.document, catalog), catalog, refs, options.page) };
}

export const hasDraftErrors = (errors: DraftErrors): boolean => !!errors.title || !!errors.slug || errors.document.length > 0;

const FOLD: Record<string, string> = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ł': 'l', 'ı': 'i' };

/** A slug for a title: ASCII-folded, lowercase, `[a-z0-9-]`, dashes collapsed and trimmed, at most 100 characters. */
export function slugFromTitle(title: string): string {
  const folded = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ßæœøđðþłı]/g, ch => FOLD[ch]);
  return folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, SLUG_MAX).replace(/-+$/g, '');
}
