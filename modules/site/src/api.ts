import { fetchAllPages, ApiError, responseErrorText, type ConsoleExtensionContext, type ExtensionApi } from '@qodalis/console-kit';
import type { BlockNode, CollectionFieldType, DataRow, FormField, LinkValue, MenuItem, PageDocument, SiteBundle, SiteFile, ThemeTokens } from '@qodalis/site-engine';

/**
 * The site plugin's admin API (`/api/v1/qd/site`, contract: web-cli docs/superpowers/specs/2026-12-30-site-builder-design.md,
 * sections "Who renders", "Publishing" and "Admin API"). Times are ISO 8601 UTC; JSON is camelCase on the three servers.
 */
export const API = '/api/v1/qd/site';
export const enc = encodeURIComponent;
export type Fetch = ConsoleExtensionContext['fetch'];

export type { BlockNode, LinkValue, MenuItem, PageDocument, ThemeTokens, FormField, CollectionFieldType, DataRow };

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface SiteInfo {
  engine: 1;
  engineVersion: string;
  /** `server`: the server renders (`POST /sites/{id}/publish`); `client`: the Console builds and uploads. */
  render: 'server' | 'client';
  maxUploadBytes: number;
  mediaTypes: string[];
}

export interface SiteStats {
  sites: number;
  pages: number;
  newSubmissions: number;
}

/** A warning about a block pack on a site: the code says what it is, the params name the block, its pack and the theme. */
export interface PackWarning { code: string; params?: { block?: string; pack?: string; theme?: string } }

export interface Site {
  id: string;
  name: string;
  pathPrefix: string;
  hosts: string[];
  baseUrl: string;
  language: string;
  title: string;
  description: string;
  /** The folder of Files where uploads made from the site go; '' is the default (`<first writable root>/site-media/<site>`). Changed with `site:admin`. */
  mediaFolder: string;
  /** Read-only: the folder uploads go to now (the default when `mediaFolder` is ''); null: Files has no writable folder. Absent on an older server. */
  mediaFolderResolved?: string | null;
  logoMediaId: string | null;
  faviconMediaId: string | null;
  headerMenuId: string | null;
  footerMenuId: string | null;
  footerText: string;
  indexable: boolean;
  theme: ThemeTokens;
  /** The theme the site is on (`base`: the built-in look), its version and colour scheme (null: the theme's default). Absent on a server without themes. */
  /** The scripts the owner added (at most 20) and the texts of the consent banner they need; absent on an older server. */
  scripts?: import('@qodalis/site-engine').SiteScript[];
  consent?: import('@qodalis/site-engine').SiteConsentTexts;
  /** Whether the theme's own script runs on the site and, when not, why: `policy` (the server's `themeScripts` setting), `site_scripts` (the site has its own scripts and the theme is not trusted), `none` (the theme has no script). Absent on an older server. */
  themeScripts?: { runs: boolean; reason: 'none' | 'policy' | 'site_scripts' | null };
  /** Blocks of a pack that cannot load their data on the live page while the theme's script is sandboxed (`code` `pack_needs_origin`); absent or empty when none. */
  packWarnings?: PackWarning[];
  themeId?: string;
  themeVersion?: string | null;
  themeScheme?: string | null;
  /** The id of the part pages use as their header by default; null: the built-in header. */
  header: string | null;
  /** The id of the part pages use as their footer by default; null: the built-in footer. */
  footer: string | null;
  homePageId: string;
  /** Set while the site is in maintenance: every address of it answers 503 with this message (`site:admin` changes it). Absent: not in maintenance (or an older server). */
  maintenance?: { message: string } | null;
  /** The collections (`<source>/<collection>`) the site may show; changed with `site:admin`. */
  dataCollections: string[];
  activeVersionId: string | null;
  revision: number;
  /** The server says the live pages are out of date though no page changed (a text, setting, script, menu or shared part changed after the live version was built). Absent on a server that does not say. */
  rebuildNeeded?: boolean;
  /** Keep the Console off the site's own addresses: they answer only the site (needs a host of its own). Absent on a server without it. */
  isolateHost?: boolean;
  /** Live pages run scripts without the sandbox on an address that also serves the Console: a script there acts as the signed-in administrator who visits. Absent: the server does not say. */
  scriptsShareConsole?: boolean;
  /** The site can be reached on a host that also serves the Console (scripts or not): where scripts are decided on, say it before the first one goes live. Absent: the server does not say. */
  sharesConsoleAddress?: boolean;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  /** `baseUrl`, else the prefix. */
  url: string;
}

/** The body of PUT /sites/{id} (`pathPrefix`, `hosts`, `baseUrl`, `indexable`, `dataCollections`, `mediaFolder` need `site:admin`; the rest, `header` and `footer` included, `site:design`). `revision` is optional: a stale one is 409 `conflict`. */
export type SiteInput = Partial<Omit<Site, 'id' | 'homePageId' | 'activeVersionId' | 'revision' | 'createdAt' | 'updatedAt' | 'pageCount' | 'url'>> & { revision?: number };
/** The body of POST /sites. */
export interface SiteCreate {
  /** A new site from an installed theme: the theme, its colour scheme and the ready pages (ids of the theme's pages) to start with. */
  themeId?: string;
  scheme?: string;
  pages?: string[];
  name: string;
  pathPrefix?: string;
  hosts?: string[];
  baseUrl?: string;
  language?: string;
  title?: string;
}

export type PageState = 'draft' | 'published' | 'changed';
export type PageLayout = 'default' | 'narrow' | 'landing';
export const PAGE_LAYOUTS: PageLayout[] = ['default', 'narrow', 'landing'];
export const PAGE_STATES: PageState[] = ['draft', 'published', 'changed'];
/** `item`: served once per row of `itemCollection`, at `<parent path>/<key>` (its `path` is `<parent path>/[key]`). */
export type PageKind = 'page' | 'item';

export interface PageSummary {
  id: string;
  siteId: string;
  /** `null` at the root (`''` is accepted when sending). */
  parentId: string | null;
  /** '' only for the home page. */
  slug: string;
  path: string;
  title: string;
  position: number;
  layout: PageLayout;
  state: PageState;
  kind: PageKind;
  /** `<source>/<collection>` of an item page, else null. */
  itemCollection: string | null;
  /** `default` (the site's header), `none` or the id of a part of kind `header`. */
  header: string;
  /** `default`, `none` or the id of a part of kind `footer`. */
  footer: string;
  publishedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
  childCount: number;
}

export interface PageSeo {
  title: string;
  description: string;
  ogImageMediaId: string | null;
  canonicalUrl: string;
  noindex: boolean;
}

export interface Page extends PageSummary {
  document: PageDocument;
  seo: PageSeo;
  inSitemap: boolean;
  revision: number;
  publishedRevision: number | null;
  createdAt: string;
  createdBy: string | null;
}

/** The body of PUT /pages/{id}: everything but `revision` is optional (a missing field is left as it is); 409 `conflict` when `revision` is stale. */
export interface PageInput {
  title?: string;
  slug?: string;
  layout?: PageLayout;
  document?: PageDocument;
  seo?: PageSeo;
  inSitemap?: boolean;
  kind?: PageKind;
  itemCollection?: string | null;
  header?: string;
  footer?: string;
  revision: number;
}
/** The body of POST /sites/{id}/pages. */
export interface PageCreate {
  title: string;
  slug?: string;
  parentId?: string | null;
  layout?: PageLayout;
  kind?: PageKind;
  itemCollection?: string | null;
  document?: PageDocument;
  /** A template id (`blank`, `landing`, ...) when no `document` is sent. */
  template?: string;
}

export interface RevisionInfo {
  revision: number;
  createdAt: string;
  createdBy: string | null;
}
export interface RevisionSnapshot extends RevisionInfo {
  snapshot: { title: string; slug: string; layout: PageLayout; document: PageDocument; seo: PageSeo; inSitemap: boolean; header?: string; footer?: string };
}

export interface SiteVersion {
  id: string;
  siteId: string;
  number: number;
  createdAt: string;
  createdBy: string | null;
  engineVersion: string;
  fileCount: number;
  note: string;
  active: boolean;
  /** The site's `revision` when the version was created (absent on versions of an older server). */
  siteRevision?: number;
  routes: Array<{ pageId: string; path: string }>;
  /** What the build skipped or replaced: plain text (never markup), at most 100 lines of 500 characters; `[]` for a version of before parts. */
  warnings: string[];
}

export interface Menu {
  id: string;
  siteId: string;
  name: string;
  items: MenuItem[];
  updatedAt: string;
}

/** A form field; one with `setByFlow` is not on the public form: only a flow (or a person in the Console) writes it. */
export type FormFieldRecord = FormField & { setByFlow?: boolean };

export interface Form {
  id: string;
  siteId: string;
  name: string;
  fields: FormFieldRecord[];
  submitLabel: string;
  successMessage: string;
  errorMessage: string;
  consentLabel: string | null;
  notify: boolean;
  /** Entries are reviewed before a public list shows them (default true; absent on an older server: true). */
  moderation?: boolean;
  /** 0 = keep. */
  retentionDays: number;
  /** Names of fields shown publicly (the form is then the collection `forms/<id in lower case>` of approved submissions); at most 30. */
  publicFields: string[];
  updatedAt: string;
  submissionCount: number;
  newCount: number;
}
export type FormInput = Omit<Form, 'id' | 'siteId' | 'updatedAt' | 'submissionCount' | 'newCount' | 'publicFields'> & { publicFields?: string[] };

export type SubmissionStatus = 'new' | 'read' | 'approved' | 'rejected' | 'spam' | 'done';
export const SUBMISSION_STATUSES: SubmissionStatus[] = ['new', 'read', 'approved', 'rejected', 'spam', 'done'];
export interface Submission {
  id: string;
  formId: string;
  createdAt: string;
  data: Record<string, string | boolean>;
  pagePath: string;
  status: SubmissionStatus;
}

/** `ok`; `changed`: the file was replaced in Files (the item is refreshed); `missing`: gone, moved outside the roots or no longer acceptable. */
export type MediaStatus = 'ok' | 'changed' | 'missing';

/** A media item: a link from the site to a file of Files (removing it never deletes the file). */
export interface Media {
  id: string;
  siteId: string;
  /** The file's path in Files. */
  path: string;
  name: string;
  mime: string;
  etag: string;
  status: MediaStatus;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  /** A picture that only decorates: it has no alt text (`alt` is '') and screen readers skip it. Absent on an older server. */
  decorative?: boolean;
  /** `/api/qd/site/public/media/<id>/<name>` */
  url: string;
  createdAt: string;
  createdBy: string | null;
}

/** Where a media file or form is used (the 409 `in_use` answer and GET /media/{id}/usage). */
export interface Usage {
  /** `uses` (parts only): `header`, `footer` and `block` (a `shared` block). */
  pages: Array<{ id: string; title: string; path: string; uses?: string[] }>;
  /** The site's own fields that point at it: `logoMediaId`, `faviconMediaId`, `headerMenuId`, `footerMenuId`; of a part `header`, `footer`. */
  siteFields: string[];
  /** Parts whose document uses it (parts and menus only). */
  parts?: Array<{ id: string; name: string; kind: PartKind }>;
}

/** The five kinds of part: `header` and `footer` are the site's chrome, `shared` is rendered by a block, `snippet` (a saved block) and `template` (a saved page) are library items. */
export type PartKind = 'header' | 'footer' | 'shared' | 'snippet' | 'template';
export const PART_KINDS: PartKind[] = ['header', 'footer', 'shared', 'snippet', 'template'];
/** Header and footer parts are the site's design: they need `site:design` on top of `site:edit`. */
export const isChromeKind = (kind: PartKind): kind is 'header' | 'footer' => kind === 'header' || kind === 'footer';
export const PART_NAME_MAX = 100;
export const MAX_PARTS = 100;

/** A part as the list returns it (no document). */
export interface PartSummary {
  id: string;
  siteId: string;
  kind: PartKind;
  name: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}
export interface Part extends PartSummary {
  document: PageDocument;
}
/** Where a part is used (GET /parts/{id}/usage and the 409 `in_use` of its delete). */
export interface PartUsage extends Usage {
  parts: Array<{ id: string; name: string; kind: PartKind }>;
}

export interface Redirect {
  id: string;
  siteId: string;
  fromPath: string;
  toPath: string;
  auto: boolean;
  createdAt: string;
}

export interface Paging {
  page?: number;
  size?: number;
}
export const qs = (params: Record<string, string | number | undefined | null>) => {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') out.set(key, String(value));
  const text = out.toString();
  return text ? `?${text}` : '';
};

export const getInfo = (api: ExtensionApi) => api.get<SiteInfo>(`${API}/info`);
/** The block catalogue; with `siteId` the one of that site's theme (the theme's own blocks and block styles). */
export const getCatalog = (api: ExtensionApi, siteId?: string) => api.get<import('@qodalis/site-engine').Catalog>(`${API}/catalog${siteId ? `?site=${enc(siteId)}` : ''}`);
export const getStats = (api: ExtensionApi) => api.get<SiteStats>(`${API}/stats`);

export const getSites = (api: ExtensionApi, p: Paging & { q?: string } = {}) => api.get<Paged<Site>>(`${API}/sites${qs({ q: p.q, page: p.page, size: p.size })}`);
export const getAllSites = (api: ExtensionApi) => fetchAllPages(q => getSites(api, q));
/** The answer of POST /sites/address-check: every address the values give with its state, and the problems (`field`: `pathPrefix` or `hosts`). */
export interface AddressCheck {
  ok: boolean;
  addresses: Array<{ url: string; host: string; state: 'served' | 'host_not_allowed' | 'taken'; takenBy?: { id: string; name: string } }>;
  errors: Array<{ field: string; code: string; message: string }>;
  /** Things to know about the address that are not problems (`console_root_redirect`: the server opens the Console at its root address today); absent on an older server. */
  notes?: string[];
}
export const checkAddress = (api: ExtensionApi, body: { siteId?: string; pathPrefix: string; hosts: string[] }) => api.post<AddressCheck>(`${API}/sites/address-check`, body);
export const getSite = (api: ExtensionApi, id: string) => api.get<Site>(`${API}/sites/${enc(id)}`);
export const createSite = (api: ExtensionApi, input: SiteCreate) => api.post<Site>(`${API}/sites`, input);
/**
 * The answer of saving a site. After a change of the address of a live site: `rebuilt` (the server built the site again for it and `version` is the new one), or
 * `rebuildNeeded` (a server that cannot render keeps the old version until the Console uploads a rebuilt one).
 */
export type SiteSaved = Site & { rebuilt?: boolean; rebuildNeeded?: boolean; version?: SiteVersion };
export const updateSite = (api: ExtensionApi, id: string, input: SiteInput) => api.put<SiteSaved>(`${API}/sites/${enc(id)}`, input);
export const deleteSite = (api: ExtensionApi, id: string) => api.del<void>(`${API}/sites/${enc(id)}`);

export interface PageQuery extends Paging {
  /** A parent page id; 'root' = the top-level pages; undefined = every page (tree order). */
  parent?: string;
  state?: PageState | '';
  q?: string;
}
export const getPages = (api: ExtensionApi, siteId: string, q: PageQuery = {}) =>
  api.get<Paged<PageSummary>>(`${API}/sites/${enc(siteId)}/pages${qs({ parent: q.parent, state: q.state, q: q.q, page: q.page, size: q.size })}`);
/** Every page of the site (pages of 100; a site has at most 2000). */
export const getAllPages = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getPages(api, siteId, q), 20);
export const getPage = (api: ExtensionApi, id: string) => api.get<Page>(`${API}/pages/${enc(id)}`);
export const createPage = (api: ExtensionApi, siteId: string, input: PageCreate) => api.post<Page>(`${API}/sites/${enc(siteId)}/pages`, input);
export const updatePage = (api: ExtensionApi, id: string, input: PageInput) => api.put<Page>(`${API}/pages/${enc(id)}`, input);
export const deletePage = (api: ExtensionApi, id: string) => api.del<void>(`${API}/pages/${enc(id)}`);
export const movePage = (api: ExtensionApi, id: string, parentId: string | null, position: number) => api.post<Page>(`${API}/pages/${enc(id)}/move`, { parentId, position });
export const duplicatePage = (api: ExtensionApi, id: string) => api.post<Page>(`${API}/pages/${enc(id)}/duplicate`);
export const getRevisions = (api: ExtensionApi, id: string, p: Paging = {}) => api.get<Paged<RevisionInfo>>(`${API}/pages/${enc(id)}/revisions${qs({ page: p.page, size: p.size })}`);
export const getRevision = (api: ExtensionApi, id: string, revision: number) => api.get<RevisionSnapshot>(`${API}/pages/${enc(id)}/revisions/${revision}`);
export const restoreRevision = (api: ExtensionApi, id: string, revision: number) => api.post<Page>(`${API}/pages/${enc(id)}/revisions/${revision}/restore`);

export interface PublishRequest {
  /** Page ids to publish (at their current revision). */
  publish: string[];
  /** Page ids to take down. */
  unpublish: string[];
  note?: string;
}
/** Server render only (`info.render === 'server'`); a client-render server answers 409 `render_on_client`. */
export const publishOnServer = (api: ExtensionApi, siteId: string, body: PublishRequest) => api.post<SiteVersion>(`${API}/sites/${enc(siteId)}/publish`, body);
export interface BundleAnswer {
  bundle: SiteBundle;
  /** Opaque: a hash of what the bundle was made from; sent back with the build. */
  stamp: string;
}
export const getBundle = (api: ExtensionApi, siteId: string, body: Omit<PublishRequest, 'note'>) => api.post<BundleAnswer>(`${API}/sites/${enc(siteId)}/bundle`, body);
/** Every page at its current revision, no stamp (`site:read`): the preview's. */
export const getDraftBundle = (api: ExtensionApi, siteId: string) => api.post<{ bundle: SiteBundle }>(`${API}/sites/${enc(siteId)}/bundle`, { draft: true });
export interface BuildUpload extends PublishRequest {
  stamp: string;
  files: SiteFile[];
  routes: Array<{ pageId: string; path: string }>;
  /** The engine's `BuildResult.warnings` of the client build (a list of strings; the server cleans it). */
  warnings?: string[];
}
export const uploadBuild = (api: ExtensionApi, siteId: string, body: BuildUpload) => api.post<SiteVersion>(`${API}/sites/${enc(siteId)}/versions`, body);

export const getVersions = (api: ExtensionApi, siteId: string, p: Paging = {}) => api.get<Paged<SiteVersion>>(`${API}/sites/${enc(siteId)}/versions${qs({ page: p.page, size: p.size })}`);
export const getVersion = (api: ExtensionApi, id: string) => api.get<SiteVersion>(`${API}/versions/${enc(id)}`);
export const deleteVersion = (api: ExtensionApi, id: string) => api.del<void>(`${API}/versions/${enc(id)}`);
export const activateVersion = (api: ExtensionApi, id: string) => api.post<SiteVersion>(`${API}/versions/${enc(id)}/activate`);
/** The export zip (`site:admin`). */
export async function exportVersion(fetch: Fetch, id: string): Promise<Blob> {
  const res = await fetch(`${API}/versions/${enc(id)}/export`, { headers: { Accept: '*/*' } });
  if (!res.ok) throw await failure(res);
  return res.blob();
}

export const getMenus = (api: ExtensionApi, siteId: string, p: Paging = {}) => api.get<Paged<Menu>>(`${API}/sites/${enc(siteId)}/menus${qs({ page: p.page, size: p.size })}`);
export const getAllMenus = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getMenus(api, siteId, q));
export const createMenu = (api: ExtensionApi, siteId: string, input: { name: string; items: MenuItem[] }) => api.post<Menu>(`${API}/sites/${enc(siteId)}/menus`, input);
export const updateMenu = (api: ExtensionApi, id: string, input: { name: string; items: MenuItem[] }) => api.put<Menu>(`${API}/menus/${enc(id)}`, input);
export const deleteMenu = (api: ExtensionApi, id: string) => api.del<void>(`${API}/menus/${enc(id)}`);

export const getForms = (api: ExtensionApi, siteId: string, p: Paging = {}) => api.get<Paged<Form>>(`${API}/sites/${enc(siteId)}/forms${qs({ page: p.page, size: p.size })}`);
export const getAllForms = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getForms(api, siteId, q));
export const createForm = (api: ExtensionApi, siteId: string, input: FormInput) => api.post<Form>(`${API}/sites/${enc(siteId)}/forms`, input);
export const updateForm = (api: ExtensionApi, id: string, input: FormInput) => api.put<Form>(`${API}/forms/${enc(id)}`, input);
export const deleteForm = (api: ExtensionApi, id: string) => api.del<void>(`${API}/forms/${enc(id)}`);

export const getSubmissions = (api: ExtensionApi, formId: string, q: Paging & { status?: SubmissionStatus | '' } = {}) =>
  api.get<Paged<Submission>>(`${API}/forms/${enc(formId)}/submissions${qs({ status: q.status, page: q.page, size: q.size })}`);
export const setSubmissionStatus = (api: ExtensionApi, id: string, status: SubmissionStatus) => api.patch<Submission>(`${API}/submissions/${enc(id)}`, { status });
/** Sets the fields a form declares `setByFlow` (`site:forms`); the answer is the submission. */
export const updateSubmissionValues = (api: ExtensionApi, id: string, values: Record<string, string>) => api.put<Submission>(`${API}/submissions/${enc(id)}/values`, { values });
/**
 * Sets the status of several submissions: the server's one call (`POST /sites/{id}/forms/{formId}/submissions/status { ids, status }`) when it has it, else one `PATCH` each (an older server answers 404 or 405).
 * Returns how many were set.
 */
export async function setSubmissionsStatus(api: ExtensionApi, siteId: string, formId: string, ids: string[], status: SubmissionStatus): Promise<{ done: number; failed: number; error?: unknown }> {
  try {
    const answer = await api.post<{ changed?: number; failed?: Array<{ id: string; code: string }> } | undefined>(`${API}/sites/${enc(siteId)}/forms/${enc(formId)}/submissions/status`, { ids, status });
    const failed = Array.isArray(answer?.failed) ? answer.failed.length : 0;
    return { done: typeof answer?.changed === 'number' ? answer.changed : ids.length - failed, failed };
  } catch (err) {
    const status404 = errorBody(err)?.status;
    if (status404 !== 404 && status404 !== 405) return { done: 0, failed: ids.length, error: err };
  }
  let done = 0;
  let error: unknown;
  for (const id of ids) {
    try {
      await setSubmissionStatus(api, id, status);
      done++;
    } catch (err) {
      error ??= err;
    }
  }
  return { done, failed: ids.length - done, error };
}
export const deleteSubmission = (api: ExtensionApi, id: string) => api.del<void>(`${API}/submissions/${enc(id)}`);
/** The submissions as CSV (`site:forms`). */
export async function exportSubmissions(fetch: Fetch, formId: string): Promise<Blob> {
  const res = await fetch(`${API}/forms/${enc(formId)}/submissions/export`, { headers: { Accept: '*/*' } });
  if (!res.ok) throw await failure(res);
  return res.blob();
}

export const getMedia = (api: ExtensionApi, siteId: string, q: Paging & { q?: string } = {}) =>
  api.get<Paged<Media>>(`${API}/sites/${enc(siteId)}/media${qs({ q: q.q, page: q.page, size: q.size })}`);
/** Every media file of the site (for the pickers; pages of 100, at most 20 pages). */
export const getAllMedia = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getMedia(api, siteId, q), 20);
/** Links an existing file of Files (idempotent per site and path: the same file gives the same item). `alt` is required the first time for an image. */
export const linkMedia = (api: ExtensionApi, siteId: string, input: { path: string; alt?: string; decorative?: boolean; width?: number; height?: number }) =>
  api.post<Media>(`${API}/sites/${enc(siteId)}/media`, input);
export const updateMedia = (api: ExtensionApi, id: string, input: { alt?: string; decorative?: boolean }) => api.put<Media>(`${API}/media/${enc(id)}`, input);
export const deleteMedia = (api: ExtensionApi, id: string) => api.del<void>(`${API}/media/${enc(id)}`);
export const getMediaUsage = (api: ExtensionApi, id: string) => api.get<Usage>(`${API}/media/${enc(id)}/usage`);

export interface PartQuery extends Paging {
  kind?: PartKind;
  q?: string;
}
export const getParts = (api: ExtensionApi, siteId: string, q: PartQuery = {}) =>
  api.get<Paged<PartSummary>>(`${API}/sites/${enc(siteId)}/parts${qs({ kind: q.kind, q: q.q, page: q.page, size: q.size })}`);
/** Every part of a kind (a site has at most 100 parts: one page of 100), for the pickers. */
export const getAllParts = (api: ExtensionApi, siteId: string, kind?: PartKind) => fetchAllPages(q => getParts(api, siteId, { ...q, kind }), 2);
export const getPart = (api: ExtensionApi, id: string) => api.get<Part>(`${API}/parts/${enc(id)}`);
export const createPart = (api: ExtensionApi, siteId: string, input: { kind: PartKind; name: string; document?: PageDocument }) => api.post<Part>(`${API}/sites/${enc(siteId)}/parts`, input);
/** `name` and `document` are optional (what is not sent is kept); `kind` never changes; `revision` is required (409 `conflict` when stale). */
export const updatePart = (api: ExtensionApi, id: string, input: { name?: string; document?: PageDocument; revision: number }) => api.put<Part>(`${API}/parts/${enc(id)}`, input);
export const duplicatePart = (api: ExtensionApi, id: string) => api.post<Part>(`${API}/parts/${enc(id)}/duplicate`);
export const deletePart = (api: ExtensionApi, id: string) => api.del<void>(`${API}/parts/${enc(id)}`);
export const getPartUsage = (api: ExtensionApi, id: string) => api.get<PartUsage>(`${API}/parts/${enc(id)}/usage`);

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

/** One file per request: multipart with `file`, `alt` and, for images, `width` and `height` (read in the browser). */
export async function uploadMedia(fetch: Fetch, siteId: string, file: File, alt: string, size?: { width: number; height: number } | null, decorative = false): Promise<Media> {
  const form = new FormData();
  form.append('file', file);
  form.append('alt', alt);
  if (decorative) form.append('decorative', 'true');
  if (size) {
    form.append('width', String(size.width));
    form.append('height', String(size.height));
  }
  const res = await fetch(`${API}/sites/${enc(siteId)}/media`, { method: 'POST', body: form });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as Media;
}

export const getRedirects = (api: ExtensionApi, siteId: string, p: Paging = {}) => api.get<Paged<Redirect>>(`${API}/sites/${enc(siteId)}/redirects${qs({ page: p.page, size: p.size })}`);
export const createRedirect = (api: ExtensionApi, siteId: string, input: { fromPath: string; toPath: string }) => api.post<Redirect>(`${API}/sites/${enc(siteId)}/redirects`, input);
export const deleteRedirect = (api: ExtensionApi, id: string) => api.del<void>(`${API}/redirects/${enc(id)}`);

export interface CollectionFieldInfo {
  name: string;
  label: string;
  type: CollectionFieldType;
}
/** A collection the server offers a site (`GET /sites/{id}/data/collections`); `id` is `<source>/<collection>`. */
export interface DataCollection {
  id: string;
  source: string;
  collection: string;
  label: string;
  keyField: string | null;
  fields: CollectionFieldInfo[];
  /** The site may use it (in its `dataCollections`, or a form of the site itself). */
  allowed: boolean;
}
export const getDataCollections = (api: ExtensionApi, siteId: string, p: Paging = {}) =>
  api.get<Paged<DataCollection>>(`${API}/sites/${enc(siteId)}/data/collections${qs({ page: p.page, size: p.size })}`);
export const getAllDataCollections = (api: ExtensionApi, siteId: string) => fetchAllPages(q => getDataCollections(api, siteId, q), 20);

export interface SampleRows {
  collection: string;
  keyField: string | null;
  fields: CollectionFieldInfo[];
  rows: DataRow[];
}
/** A preview of the rows of an allowed collection (`limit` 1..50, default 20). 400 `collection_not_allowed`, 503 `source_unavailable`. */
export const getSampleRows = (api: ExtensionApi, siteId: string, collection: string, limit?: number) =>
  api.post<SampleRows>(`${API}/sites/${enc(siteId)}/data/rows`, limit === undefined ? { collection } : { collection, limit });

/** A data set: a query on a data explorer source, offered as the collection `datasets/<id>` (`site:admin`; 409 `no_data_explorer` without the explorer). */
export interface Dataset {
  id: string;
  name: string;
  source: string;
  query: string;
  keyField: string | null;
  fields: CollectionFieldInfo[];
  /** `datasets/<id>` */
  collection: string;
  createdAt: string;
  updatedAt: string;
}
/** The body of POST /datasets (with `id`) and PUT /datasets/{id} (what is not sent is kept; `label` of a field defaults to its name). */
export interface DatasetInput {
  id?: string;
  name?: string;
  source?: string;
  query?: string;
  keyField?: string | null;
  fields?: Array<{ name: string; label?: string; type: CollectionFieldType }>;
}
export interface DatasetTestResult {
  columns: string[];
  /** The first 20 rows by column name, values made JSON safe. */
  rows: Array<Record<string, unknown>>;
}
export const getDatasets = (api: ExtensionApi, p: Paging = {}) => api.get<Paged<Dataset>>(`${API}/datasets${qs({ page: p.page, size: p.size })}`);
export const getDataset = (api: ExtensionApi, id: string) => api.get<Dataset>(`${API}/datasets/${enc(id)}`);
export const createDataset = (api: ExtensionApi, input: DatasetInput & { id: string }) => api.post<Dataset>(`${API}/datasets`, input);
export const updateDataset = (api: ExtensionApi, id: string, input: DatasetInput) => api.put<Dataset>(`${API}/datasets/${enc(id)}`, input);
export const deleteDataset = (api: ExtensionApi, id: string) => api.del<void>(`${API}/datasets/${enc(id)}`);
/** Runs the query for its columns and first rows. 400 `unknown_source` (field `source`) or `query_failed` (field `query`). */
export const testDataset = (api: ExtensionApi, input: { source: string; query: string }) => api.post<DatasetTestResult>(`${API}/datasets/test`, input);

/** A source of the data explorer, for the data set's source picker (the site plugin has no route for it). */
export interface DataExplorerSourceInfo {
  name: string;
  /** `sql`, `document`, ... (what the data explorer says; may be absent on older servers). */
  kind?: string;
  readOnly?: boolean;
  description: string;
}
export const getDataExplorerSources = (api: ExtensionApi) => api.get<DataExplorerSourceInfo[]>('/api/qd/data-explorer/sources');

/** The error body of a refusal: `{ error, code, field?, errors?, usage? }`; `code` is `conflict`, `stale`, `in_use`, `invalid_document`, ... */
export interface SiteErrorBody {
  error?: string;
  code?: string;
  field?: string;
  errors?: Array<{ path: string; blockId?: string; code: string; message: string }>;
  usage?: Usage;
}
/** The server's error body of a failed call (an `ApiError`), or null. */
export function errorBody(err: unknown): (SiteErrorBody & { status: number }) | null {
  const e = err as { status?: number; body?: unknown } | null;
  if (!e || typeof e.status !== 'number') return null;
  const body = e.body && typeof e.body === 'object' ? (e.body as SiteErrorBody) : {};
  return { ...body, status: e.status };
}
export const isCode = (err: unknown, code: string, status?: number) => {
  const b = errorBody(err);
  return !!b && b.code === code && (status === undefined || b.status === status);
};

/** Puts the site in maintenance (every address answers 503 with the message, up to 300 characters) or takes it out (`site:admin`). The server-wide maintenance of the admin plugin is another thing. */
export const setMaintenance = (api: ExtensionApi, siteId: string, input: { on: boolean; message?: string }) =>
  api.post<{ siteId: string; maintenance: boolean; message: string }>(`${API}/sites/${enc(siteId)}/maintenance`, input);
