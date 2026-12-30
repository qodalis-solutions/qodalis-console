import type { Page, PageSummary, Site } from './api';

/** What the viewer may do (the plugin's permissions; `*` holders pass `hasPermission` for every one). */
export interface Abilities {
  read: boolean;
  edit: boolean;
  publish: boolean;
  design: boolean;
  forms: boolean;
  admin: boolean;
  /** Install, upload, download, remove and export themes (`site:themes`). */
  themes?: boolean;
  /** Add, change and remove the site's scripts (`site:scripts`): code that runs in every visitor's browser. */
  scripts?: boolean;
  /** The flows plugin is on the server and the viewer may read flows (set by the site page once it knows; absent: no). */
  flows?: boolean;
}

export function abilities(hasPermission: (permission: string) => boolean): Abilities {
  return {
    read: hasPermission('site:read'),
    edit: hasPermission('site:edit'),
    publish: hasPermission('site:publish'),
    design: hasPermission('site:design'),
    forms: hasPermission('site:forms'),
    admin: hasPermission('site:admin'),
    themes: hasPermission('site:themes'),
    scripts: hasPermission('site:scripts'),
  };
}

export const TABS = ['pages', 'menus', 'media', 'forms', 'data', 'theme', 'design', 'versions', 'redirects', 'settings'] as const;
export type TabId = (typeof TABS)[number];

/** The tabs the viewer sees: Forms (submissions) needs `site:forms` or `site:edit`; Theme and Settings are read-only without `site:design`. */
export function visibleTabs(can: Abilities): TabId[] {
  return TABS.filter(id => id !== 'forms' || can.forms || can.edit);
}

/** A route below the page: `[]` the sites, `[site]` one site (`?tab=`), `[site, 'pages', page]` the editor. */
export type Route =
  | { kind: 'sites' }
  | { kind: 'site'; siteId: string }
  | { kind: 'editor'; siteId: string; pageId: string }
  /** The part editor (`/<site>/parts/<part>`): the Design area opens a part here. */
  | { kind: 'part'; siteId: string; partId: string };

export function parseRoute(path: string): Route {
  const segments = path.split(/[?#]/)[0].split('/').filter(Boolean).map(decodeURIComponent);
  if (segments.length === 0) return { kind: 'sites' };
  if (segments.length >= 3 && segments[1] === 'pages') return { kind: 'editor', siteId: segments[0], pageId: segments[2] };
  if (segments.length >= 3 && segments[1] === 'parts') return { kind: 'part', siteId: segments[0], partId: segments[2] };
  return { kind: 'site', siteId: segments[0] };
}

export const sitePath = (siteId: string, tab?: TabId) => `/${encodeURIComponent(siteId)}${tab && tab !== 'pages' ? `?tab=${tab}` : ''}`;
export const editorPath = (siteId: string, pageId: string) => `/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}`;
/** The part editor of a part (header, footer, shared block, snippet or template). */
export const partEditorUrl = (siteId: string, partId: string, back?: string) =>
  `/${encodeURIComponent(siteId)}/parts/${encodeURIComponent(partId)}${back ? `?back=${encodeURIComponent(back)}` : ''}`;
/** The Design tab (`?tab=design`), optionally on one of its views (`header`, `footer`, `shared`, `snippet`, `template`). */
export const designPath = (siteId: string, view?: string) => `/${encodeURIComponent(siteId)}?tab=design${view ? `&view=${encodeURIComponent(view)}` : ''}`;

/** The address of a page on the site: the site's url + the page's path (`/about` -> `https://x.example/about`; the home page is the url itself). */
export function pageUrl(site: Pick<Site, 'url' | 'baseUrl' | 'pathPrefix'>, page: Pick<Page | PageSummary, 'path'>): string {
  const base = (site.baseUrl || site.pathPrefix || '').replace(/\/$/, '');
  return page.path === '/' ? base || '/' : `${base}${page.path}`;
}

/** Whether a site has been published: `activeVersionId` is set. */
export const isLive = (site: Pick<Site, 'activeVersionId'>) => site.activeVersionId !== null;
