import type { Abilities } from './siteView';

/** The items of the site's secondary navigation, in their groups. Every item has its own address in the page's query (`?tab=…&view=…&section=…`). */
export const NAV_GROUPS = [
  { id: 'overview', items: ['overview'] },
  { id: 'content', items: ['pages', 'menus', 'media', 'forms', 'texts', 'data'] },
  { id: 'design', items: ['theme', 'chrome', 'shared', 'templates'] },
  { id: 'automation', items: ['flows'] },
  { id: 'publishing', items: ['versions', 'redirects'] },
  { id: 'settings', items: ['general', 'address', 'search', 'scripts', 'packs', 'danger'] },
] as const;

export type NavGroupId = (typeof NAV_GROUPS)[number]['id'];
export type NavId = (typeof NAV_GROUPS)[number]['items'][number];

/** The address of each item inside the site: the keys of the query that name it (the old tab addresses are the same ones). */
const QUERY: Record<NavId, Record<string, string>> = {
  overview: {},
  pages: { tab: 'pages' },
  menus: { tab: 'menus' },
  media: { tab: 'media' },
  forms: { tab: 'forms' },
  texts: { tab: 'texts' },
  data: { tab: 'data' },
  theme: { tab: 'theme' },
  chrome: { tab: 'design', view: 'header' },
  shared: { tab: 'design', view: 'shared' },
  templates: { tab: 'design', view: 'template' },
  versions: { tab: 'versions' },
  redirects: { tab: 'redirects' },
  flows: { tab: 'flows' },
  general: { tab: 'settings' },
  address: { tab: 'settings', section: 'address' },
  search: { tab: 'settings', section: 'search' },
  scripts: { tab: 'settings', section: 'scripts' },
  packs: { tab: 'settings', section: 'packs' },
  danger: { tab: 'settings', section: 'danger' },
};

/** The part kinds each Design item lists (Header & footer: two lists; Reusable blocks: shared and saved ones; Page templates: one). */
export const DESIGN_KINDS = { chrome: ['header', 'footer'], shared: ['shared', 'snippet'], templates: ['template'] } as const;

/** Whether the viewer may use an item: Forms needs `site:forms` or `site:edit`, the danger zone `site:admin`; the others are open (read-only without the permission to change). */
export function navAllowed(id: NavId, can: Abilities): boolean {
  if (id === 'forms') return can.forms || can.edit;
  if (id === 'danger') return can.admin;
  if (id === 'flows') return can.flows === true;
  return true;
}

/** Why an item that opens is read-only for the viewer (`design`: needs `site:design`, `admin`: needs `site:admin`), or null. */
export function navReadOnlyReason(id: NavId, can: Abilities): 'design' | 'admin' | 'scripts' | null {
  if (id === 'scripts' && !can.scripts) return 'scripts';
  if ((id === 'theme' || id === 'chrome' || id === 'shared' || id === 'templates' || id === 'general') && !can.design) return 'design';
  if ((id === 'address' || id === 'search') && !can.admin) return 'admin';
  return null;
}

/** The query of an item (merged into the page's query by the caller: the other keys are dropped by `navQuery`). */
export function navQuery(id: NavId): Record<string, string> {
  return QUERY[id];
}

/** The item a query names; an unknown or old address, or one the viewer may not use, is the Overview. */
export function navFromParams(params: URLSearchParams, can: Abilities): NavId {
  const tab = params.get('tab');
  const view = params.get('view');
  const section = params.get('section');
  let id: NavId = 'overview';
  if (tab === 'design') id = view === 'shared' || view === 'snippet' ? 'shared' : view === 'template' ? 'templates' : 'chrome';
  else if (tab === 'settings') id = section === 'address' ? 'address' : section === 'search' ? 'search' : section === 'scripts' ? 'scripts' : section === 'packs' ? 'packs' : section === 'danger' ? 'danger' : 'general';
  else if (tab) id = (['pages', 'menus', 'media', 'forms', 'texts', 'data', 'theme', 'versions', 'redirects', 'flows'] as const).find(x => x === tab) ?? 'overview';
  return navAllowed(id, can) ? id : 'overview';
}

/** The group an item is in. */
export const groupOf = (id: NavId): NavGroupId => NAV_GROUPS.find(g => (g.items as readonly string[]).includes(id))!.id;

/** The part kind lists of a Design item with the one the query names (`view`) first selected, else the first. */
export function designKind(id: keyof typeof DESIGN_KINDS, view: string | null): (typeof DESIGN_KINDS)[typeof id][number] {
  const kinds = DESIGN_KINDS[id] as readonly string[];
  return (kinds.includes(view ?? '') ? view : kinds[0]) as never;
}

/** The keys of the query that belong to one item's list (paging, search, filters): dropped when another item opens. */
export const ITEM_KEYS = ['tab', 'view', 'section', 'page', 'size', 'colpage', 'colsize', 'dspage', 'dssize', 'q', 'state', 'form', 'status'] as const;

/** The patch for `go` that opens an item: its own keys set, every other item's key removed. */
export function navPatch(id: NavId): Record<string, string | undefined> {
  const patch: Record<string, string | undefined> = {};
  for (const key of ITEM_KEYS) patch[key] = undefined;
  Object.assign(patch, QUERY[id]);
  return patch;
}

/** The address of an item inside the site (`/<site>?tab=…`). */
export function navPath(siteId: string, id: NavId): string {
  const q = new URLSearchParams(QUERY[id]).toString();
  return `/${encodeURIComponent(siteId)}${q ? `?${q}` : ''}`;
}
