import type { PageState, PageSummary } from './api';

/** Pages nest at most this deep (a top-level page is level 1). */
export const MAX_LEVEL = 4;
/** Names no top-level page may have (the server's own paths). */
export const RESERVED_SLUGS = ['api', 'ws', 'qd', 'assets', '404'];
const SLUG = /^[a-z0-9-]{1,100}$/;

export const validSlug = (slug: string) => SLUG.test(slug);
export const reservedSlug = (slug: string) => RESERVED_SLUGS.includes(slug);

export interface PageNode {
  page: PageSummary;
  children: PageNode[];
}

const bySiblings = (a: PageSummary, b: PageSummary) => a.position - b.position || a.title.localeCompare(b.title);

/**
 * The page hierarchy from `parentId` and `position`: the home page first, then the other top-level pages. A page whose
 * parent is not in the list (a stale list) is shown at the top level instead of being lost.
 */
export function buildPageTree(pages: readonly PageSummary[], homeId: string): PageNode[] {
  const ids = new Set(pages.map(p => p.id));
  const children = new Map<string, PageSummary[]>();
  for (const page of pages) {
    const parent = page.parentId && ids.has(page.parentId) && page.parentId !== page.id ? page.parentId : '';
    const list = children.get(parent) ?? [];
    list.push(page);
    children.set(parent, list);
  }
  const seen = new Set<string>();
  const nodeOf = (page: PageSummary): PageNode => {
    seen.add(page.id);
    return { page, children: (children.get(page.id) ?? []).filter(c => !seen.has(c.id)).sort(bySiblings).map(nodeOf) };
  };
  const top = (children.get('') ?? []).sort((a, b) => Number(b.id === homeId) - Number(a.id === homeId) || bySiblings(a, b));
  return top.map(nodeOf);
}

/** Every node of the forest, parents before children. */
export function flattenTree(nodes: readonly PageNode[], level = 1): Array<{ page: PageSummary; level: number }> {
  return nodes.flatMap(node => [{ page: node.page, level }, ...flattenTree(node.children, level + 1)]);
}

/** The ids of the pages that have subpages (the nodes that can open). */
export const parentIds = (pages: readonly PageSummary[]) => new Set(pages.filter(p => p.childCount > 0).map(p => p.id));

/** The page and everything below it. */
export function descendantIds(pages: readonly PageSummary[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const page of pages) {
      if (!out.has(page.id) && out.has(page.parentId ?? '')) {
        out.add(page.id);
        grew = true;
      }
    }
  }
  return out;
}

/** How many levels lie below the page (0 for a page without subpages). */
export function subtreeHeight(pages: readonly PageSummary[], id: string): number {
  const below = pages.filter(p => p.parentId === id && p.id !== id);
  return below.length === 0 ? 0 : 1 + Math.max(...below.map(p => subtreeHeight(pages, p.id)));
}

export const isItemPage = (page: Pick<PageSummary, 'kind'>) => page.kind === 'item';

/** The suffix of an item page's key in its path and in the address pattern shown to people. */
const KEY_SEGMENT = /\/\[key\]$/;
export const KEY_PATTERN = '<key>';

/**
 * What a visitor sees for a page: its path, or for an item page the address pattern `<parent path>/<key>`
 * (the server's path is `<parent path>/[key]`).
 */
export const displayPath = (page: Pick<PageSummary, 'kind' | 'path'>) =>
  isItemPage(page) ? `${page.path.replace(KEY_SEGMENT, '')}/${KEY_PATTERN}` : page.path;

/** The address pattern of an item page under `parentId` (null: the top level). */
export const itemPattern = (pages: readonly PageSummary[], parentId: string | null) => {
  const parent = parentId ? pages.find(p => p.id === parentId) : undefined;
  return `${parent && parent.path !== '/' ? parent.path : ''}/${KEY_PATTERN}`;
};

/** The item page under `parentId` (null: the top level), other than `exceptId`: a parent holds at most one. */
export const itemPageUnder = (pages: readonly PageSummary[], parentId: string | null, exceptId?: string) =>
  pages.find(p => isItemPage(p) && (p.parentId || null) === (parentId || null) && p.id !== exceptId);

export interface ParentChoice {
  page: PageSummary;
  /** The page's own level (top level = 1). */
  level: number;
}

/**
 * The pages a page can go under: not the home page (it is never a parent), not the moved page or anything below it,
 * not an item page (it has no subpages), and not a page so deep that the moved page and its subpages would pass level 4.
 * `moving` is absent when adding.
 */
export function parentChoices(pages: readonly PageSummary[], homeId: string, moving?: PageSummary): ParentChoice[] {
  const blocked = moving ? descendantIds(pages, moving.id) : new Set<string>();
  const height = moving ? subtreeHeight(pages, moving.id) : 0;
  return flattenTree(buildPageTree(pages, homeId)).filter(({ page, level }) => page.id !== homeId && !isItemPage(page) && !blocked.has(page.id) && level + 1 + height <= MAX_LEVEL);
}

/** The number of siblings a page would have under `parentId` (the page itself not counted). */
export const siblingCount = (pages: readonly PageSummary[], parentId: string, exceptId?: string) =>
  pages.filter(p => (p.parentId ?? '') === parentId && p.id !== exceptId && p.slug !== '').length;

export interface PageFilter {
  q?: string;
  state?: PageState | '';
}

export const isFiltering = (filter: PageFilter) => !!(filter.q?.trim() || filter.state);

/** The pages matching a search (title or path) and a state, by path. */
export function filterPages(pages: readonly PageSummary[], filter: PageFilter): PageSummary[] {
  const q = filter.q?.trim().toLowerCase() ?? '';
  return pages
    .filter(p => (!filter.state || p.state === filter.state) && (!q || p.title.toLowerCase().includes(q) || p.path.toLowerCase().includes(q) || displayPath(p).toLowerCase().includes(q)))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export const stateTone = (state: PageState) => (state === 'published' ? 'success' : state === 'changed' ? 'warning' : 'neutral') as 'success' | 'warning' | 'neutral';

export interface PublishPlan {
  /** Draft and changed pages: what publishing would put (back) on the site. */
  publish: PageSummary[];
  /** Pages that are live (published and changed): what could be taken down. */
  live: PageSummary[];
  /** Live pages without unpublished changes. */
  unchanged: number;
}

const byPath = (a: PageSummary, b: PageSummary) => a.path.localeCompare(b.path);

export function publishPlan(pages: readonly PageSummary[]): PublishPlan {
  return {
    publish: pages.filter(p => p.state === 'draft' || p.state === 'changed').sort(byPath),
    live: pages.filter(p => p.state === 'published' || p.state === 'changed').sort(byPath),
    unchanged: pages.filter(p => p.state === 'published').length,
  };
}

export interface Selection {
  publish: Set<string>;
  unpublish: Set<string>;
}

/** What is ticked when the dialog opens: every page to publish, or only `initialPageId`. */
export function initialSelection(plan: PublishPlan, initialPageId?: string): Selection {
  const publish = new Set(plan.publish.filter(p => !initialPageId || p.id === initialPageId).map(p => p.id));
  return { publish, unpublish: new Set() };
}

/** Ticks or unticks a page in one list; a page cannot be published and taken down at once. */
export function toggleSelection(selection: Selection, list: keyof Selection, id: string, on: boolean): Selection {
  const other: keyof Selection = list === 'publish' ? 'unpublish' : 'publish';
  const mine = new Set(selection[list]);
  const theirs = new Set(selection[other]);
  if (on) {
    mine.add(id);
    theirs.delete(id);
  } else {
    mine.delete(id);
  }
  return { [list]: mine, [other]: theirs } as unknown as Selection;
}

/** The request's lists, in page order. */
export function requestOf(plan: PublishPlan, selection: Selection): { publish: string[]; unpublish: string[] } {
  return {
    publish: plan.publish.filter(p => selection.publish.has(p.id)).map(p => p.id),
    unpublish: plan.live.filter(p => selection.unpublish.has(p.id)).map(p => p.id),
  };
}
