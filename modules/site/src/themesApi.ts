import { ApiError, responseErrorText, type ExtensionApi } from '@qodalis/console-kit';
import type { ThemeManifest, ThemeTokens } from '@qodalis/site-engine';
import { API, enc, qs, type Fetch, type Paged, type Site } from './api';

/** Where a theme came from: shipped with the server, the Plugin store, a file somebody uploaded, or made from a site. */
export type ThemeSource = 'bundled' | 'store' | 'upload' | 'export';

/** A theme as the list shows it (`GET /themes`). */
export interface ThemeItem {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  source: ThemeSource;
  /** Bundled with the server: it cannot be removed. */
  builtin: boolean;
  hasScripts: boolean;
  /** Whether the server's `themeScripts` setting lets this theme's scripts run. */
  scriptsActive: boolean;
  /** The address of the cover picture (needs sign-in: read it through `fetchThemeImage`), or null. */
  cover: string | null;
  /** The colour schemes with the two colours a card shows as dots. Absent on an older server. */
  schemes?: Array<{ id: string; name: string; primary: string | null; background: string | null }>;
  usedBy: number;
  size: number;
  installedAt: string;
  /** A newer version in the Plugin store (store themes only; filled in the background, so it may be absent for a while). */
  update?: { version: string } | null;
  /** Whether the theme's scripts are trusted (run without the sandbox): always for a bundled theme. */
  trusted?: boolean;
  /** The integrity of the installed package (`sha512-…`), sent back with a trust decision; absent on an older server. */
  integrity?: string;
  /** The Plugin store package of a store theme. */
  package?: string;
  /** Who vouches for the scripts: all fields may be missing on an older server. `givenBy` says who decided (`store` or `admin`). */
  trust?: { publisher?: string | null; verified?: boolean | null; storeReviewed?: boolean | null; withdrawnAt?: string | null; by?: string | null; at?: string | null; givenBy?: 'store' | 'admin' | null; trusted?: boolean | null; unconfirmedSince?: string | null };
}

/** What `GET /themes/{id}` adds. */
export interface ThemeDetail extends ThemeItem {
  license: string | null;
  homepage: string | null;
  demo: string | null;
  engine: string;
  contents: { pages: number; sections: number; parts: number; blocks: number; schemes: Array<{ id: string; name: string }> };
  screenshots: string[];
  /** The ready pages and sections with their titles (absent on an older server: the ids of `manifest.pages` and `manifest.sections` are all there is). */
  pagesList?: Array<{ id: string; title: string; slug?: string }>;
  sectionsList?: Array<{ id: string; title: string; description?: string }>;
  manifest: ThemeManifest;
  files: Array<{ path: string; contentType: string; size: number }>;
  sites: Array<{ id: string; name: string }>;
}

/** One finding of a package check: where (`path`, a file of the package) and what. */
export interface ThemeIssue {
  path: string;
  code: string;
  message: string;
  field?: string;
}

export interface ThemeCheck {
  ok: boolean;
  manifest: ThemeManifest | null;
  errors: ThemeIssue[];
  warnings: ThemeIssue[];
  /** The installed theme this package would replace. */
  replaces?: { id: string; version: string; source: ThemeSource; usedBy: number };
}

export const getThemes = (api: ExtensionApi, p: { q?: string; page?: number; size?: number } = {}) => api.get<Paged<ThemeItem>>(`${API}/themes${qs({ q: p.q, page: p.page, size: p.size })}`);
export const getAllThemes = async (api: ExtensionApi): Promise<ThemeItem[]> => {
  const out: ThemeItem[] = [];
  for (let page = 1; page <= 10; page++) {
    const got = await getThemes(api, { page, size: 100 });
    out.push(...got.items);
    if (out.length >= got.total || got.items.length === 0) break;
  }
  return out;
};
export const getTheme = (api: ExtensionApi, id: string) => api.get<ThemeDetail>(`${API}/themes/${enc(id)}`);
export const deleteTheme = (api: ExtensionApi, id: string) => api.del<void>(`${API}/themes/${enc(id)}`);

async function failure(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // not JSON
  }
  return new ApiError(res.status, responseErrorText(res.status, res.statusText, text), body);
}

const withFile = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return form;
};

/** Checks a package without installing it (a bad package is an answer, not an error). */
export async function checkTheme(fetch: Fetch, file: File): Promise<ThemeCheck> {
  const res = await fetch(`${API}/themes/check`, { method: 'POST', body: withFile(file) });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ThemeCheck;
}

/** Installs a package; `replace` over an installed id, `downgrade` over a newer version. */
export async function uploadTheme(fetch: Fetch, file: File, flags: { replace?: boolean; downgrade?: boolean } = {}): Promise<ThemeItem> {
  const res = await fetch(`${API}/themes/upload${qs({ replace: flags.replace ? 1 : undefined, downgrade: flags.downgrade ? 1 : undefined })}`, { method: 'POST', body: withFile(file) });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ThemeItem;
}

export async function downloadTheme(fetch: Fetch, id: string): Promise<Blob> {
  const res = await fetch(`${API}/themes/${enc(id)}/download`, { headers: { Accept: '*/*' } });
  if (!res.ok) throw await failure(res);
  return res.blob();
}

/** A picture of a theme (the cover, a screenshot) as a data URL: the route needs sign-in and the Console refuses `blob:` for images. Null when it cannot be read. */
export async function fetchThemeImage(fetch: Fetch, address: string): Promise<string | null> {
  try {
    const res = await fetch(address, { headers: { Accept: 'image/*' } });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** The preview of one page of a site with a theme (`POST /sites/{id}/preview`), for an opaque-origin `srcdoc` frame. */
export interface ThemePreview {
  html: string;
  csp: string;
  /** The frame's `sandbox`, used as it is (`allow-scripts`, or empty). */
  sandbox: string;
  /** `run`: the page loads the theme's script; `off`: the theme has one the server does not run; `none`: no script. */
  scripts: 'run' | 'off' | 'none';
  notes: string[];
  /** The menus of the site the server proposes for the theme's header and footer. */
  suggested?: { headerMenuId?: string | null; footerMenuId?: string | null };
}
export type PreviewMode = 'light' | 'dark';
export const previewSite = (api: ExtensionApi, siteId: string, body: { pageId: string; themeId?: string; scheme?: string; mode?: PreviewMode }) => api.post<ThemePreview>(`${API}/sites/${enc(siteId)}/preview`, body);
/** A ready page of an installed theme as the theme itself shows it (its own demo content, no site). */
export const previewTheme = (api: ExtensionApi, themeId: string, body: { page: string; scheme?: string; mode?: PreviewMode }) => api.post<ThemePreview>(`${API}/themes/${enc(themeId)}/preview`, body);

export interface ThemeApplyInput {
  themeId: string;
  scheme?: string;
  tokens: 'theme' | 'keep';
  chrome: 'theme' | 'keep';
  /** The site's menus the theme's header and footer show (with `chrome: 'theme'`). */
  headerMenuId?: string | null;
  footerMenuId?: string | null;
  revision?: number;
}
/** What `apply` sends back to undo it (the previous look); the client holds it and posts it as `restore`. */
export type ThemeUndo = Record<string, unknown>;
export interface ThemeApplied {
  site: Site;
  changes: { theme: boolean; tokens: boolean; chrome: boolean };
  addedParts: Array<{ id: string; kind: string; name: string }>;
  /** Notices: `<code>: <sentence>` strings or `{ code, params }` (see `parseNotice`). */
  warnings: ThemeNotice[];
  unpublished: true;
  undo: ThemeUndo;
}
export const applyTheme = (api: ExtensionApi, siteId: string, body: ThemeApplyInput | { restore: ThemeUndo; revision?: number }) => api.post<ThemeApplied>(`${API}/sites/${enc(siteId)}/theme`, body);

export interface ThemeAdded {
  pages: Array<{ id: string; title: string; slug: string }>;
  parts: Array<{ id: string; kind: string; name: string }>;
  warnings: ThemeNotice[];
}
export const addFromTheme = (api: ExtensionApi, siteId: string, body: { themeId?: string; pages?: string[]; sections?: string[] }) => api.post<ThemeAdded>(`${API}/sites/${enc(siteId)}/theme/add`, body);

export interface ThemeExportInput {
  id: string;
  name: string;
  version: string;
  author: string;
  description?: string;
  licence?: string;
  pages: string[];
  sections: string[];
  replace?: boolean;
}
export type ThemeExported = ThemeItem & { warnings?: ThemeNotice[] };
export const exportAsTheme = (api: ExtensionApi, siteId: string, body: ThemeExportInput) => api.post<ThemeExported>(`${API}/sites/${enc(siteId)}/theme/export`, body);

export type { ThemeTokens };

/** A notice of the server: the old `<code>: <sentence>` text, or `{ code, params, message? }`. */
export type ThemeNotice = string | { code: string; params?: Record<string, unknown>; message?: string };

/** A notice as its code, its parameters and the server's own sentence (the whole text when it has no code). */
export function parseNotice(notice: ThemeNotice): { code: string; message: string; params: Record<string, unknown> } {
  if (typeof notice !== 'string') return { code: notice.code, message: notice.message ?? notice.code, params: notice.params ?? {} };
  const m = /^([a-z][a-z0-9_]*): ([\s\S]*)$/.exec(notice);
  return m ? { code: m[1], message: m[2], params: {} } : { code: '', message: notice, params: {} };
}

/** A theme of the Plugin store as `GET /themes/store` passes it through, with what this server has of it. */
export interface StoreTheme {
  /** The npm package name. */
  name: string;
  /** The theme id. */
  shortName?: string;
  title?: string;
  description?: string;
  tags?: string[];
  publisher?: { id?: string; name?: string; verified?: boolean };
  official?: boolean;
  featured?: boolean;
  downloads?: { weekly?: number };
  latest?: string;
  version?: string;
  /** What THIS server would do with the scripts at install: true when it would trust them (the store reviewed them and it reaches the store over https). Absent on an older server. */
  willTrustScripts?: boolean;
  /** False: this server cannot install it, `reason` says why. */
  compatible?: boolean;
  reason?: string;
  theme?: {
    id?: string;
    name?: string;
    description?: string;
    hasScripts?: boolean;
    schemes?: Array<string | { id?: string; name?: string; primary?: string | null; background?: string | null }>;
    colors?: { primary?: string; background?: string };
    /** The address of the cover picture. */
    cover?: string | null;
    counts?: { pages?: number; sections?: number; blocks?: number };
    /** True when the Plugin store reviewed the theme's scripts (they then run unsandboxed). */
    scriptsReviewed?: boolean;
    /** The script files of the theme (path, hash, size in bytes). */
    scripts?: Array<{ path: string; sha256?: string; size?: number }>;
  };
  /** The theme of this server that came from this package. */
  installed: { version: string; id?: string } | null;
  update: boolean;
}

/** `GET /themes/store`: the store's themes, paged and searched. 503 `store_unavailable` with `reason` `not_configured` or `unreachable`. */
export const getStoreThemes = (api: ExtensionApi, p: { q?: string; page?: number; size?: number } = {}) => api.get<Paged<StoreTheme>>(`${API}/themes/store${qs({ q: p.q, page: p.page, size: p.size })}`);
/** `POST /themes/store/install`: installs a store theme (the newest compatible version unless one is named). */
export const installStoreTheme = (api: ExtensionApi, input: { name: string; version?: string }) => api.post<ThemeItem>(`${API}/themes/store/install`, input);
/** `POST /themes/{id}/update`: `{ updated: false, version }` when nothing is newer, else the updated theme. */
export const updateStoreTheme = (api: ExtensionApi, id: string) => api.post<ThemeItem | { updated: false; version: string }>(`${API}/themes/${enc(id)}/update`, {});
/** `POST /themes/{id}/trust` (`site:admin`): the administrator vouches for the scripts of an installed theme, or takes it back. `version` is the version looked at (409 `theme_changed` when it moved on; 409 `theme_builtin` for a bundled theme). */
export const setThemeTrust = (api: ExtensionApi, id: string, input: { trusted: boolean; version: string; integrity?: string }) => api.post<ThemeItem>(`${API}/themes/${enc(id)}/trust`, input);
