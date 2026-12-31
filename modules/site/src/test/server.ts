/* eslint-disable @typescript-eslint/no-explicit-any */
import { json, type FakeServer } from '@qodalis/console-kit/testing';
import { catalog, defaultTheme, newBlock, templates, validateChrome, type BlockNode, type BundlePage, type Catalog, type DataRow, type SiteBundle } from '@qodalis/site-engine';
import type { SiteFlow, StepEntry } from '../flowsView';
import type { DataCollection, Dataset, Form, Media, Menu, Page, PageSummary, Part, PartKind, PartUsage, Redirect, Site, SiteInfo, SiteVersion, Submission, Usage } from '../api';

export interface Call { method: string; path: string; body?: unknown }

export const NOW = '2026-12-30T10:00:00Z';

export const site = (id: string, extra: Partial<Site> = {}): Site => ({
  id, name: `Site ${id}`, pathPrefix: '', hosts: [], baseUrl: '', language: 'en', title: `Title ${id}`, description: '', mediaFolder: '', logoMediaId: null, faviconMediaId: null,
  headerMenuId: null, footerMenuId: null, footerText: '', indexable: true, theme: defaultTheme, header: null, footer: null, homePageId: `${id}-home`, dataCollections: [], activeVersionId: null, revision: 1,
  createdAt: NOW, updatedAt: NOW, pageCount: 1, url: '/', ...extra,
});

/** A page with a hero and a rich text block unless `document` is given. */
export const page = (id: string, extra: Partial<Page> = {}): Page => ({
  id, siteId: 's1', parentId: null, slug: id, path: `/${id}`, title: `Page ${id}`, position: 0, layout: 'default', state: 'draft', kind: 'page', itemCollection: null, header: 'default', footer: 'default', publishedAt: null, updatedAt: NOW, updatedBy: 'admin',
  childCount: 0, document: { version: 1, blocks: [{ id: `${id}-h`, type: 'hero', settings: { title: `Hero ${id}` } }, { id: `${id}-t`, type: 'richText', settings: { body: `Text ${id}` } }] },
  seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, inSitemap: true, revision: 1, publishedRevision: null, createdAt: NOW, createdBy: 'admin', ...extra,
});

export const media = (id: string, extra: Partial<Media> = {}): Media => ({
  id, siteId: 's1', path: `/media/${id}.png`, name: `${id}.png`, mime: 'image/png', etag: `e-${id}`, status: 'ok', size: 2048, width: 640, height: 480, alt: `Alt ${id}`, url: `/api/qd/site/public/media/${id}/${id}.png`, createdAt: NOW, createdBy: 'admin', ...extra,
});

export const menu = (id: string, extra: Partial<Menu> = {}): Menu => ({ id, siteId: 's1', name: `Menu ${id}`, items: [{ label: 'Home', link: { type: 'url', url: '/' } }], updatedAt: NOW, ...extra });

export const form = (id: string, extra: Partial<Form> = {}): Form => ({
  id, siteId: 's1', name: `Form ${id}`, fields: [{ name: 'email', label: 'Email', type: 'email', required: true }], submitLabel: 'Send', successMessage: 'Thanks', errorMessage: 'Try again',
  consentLabel: null, notify: false, retentionDays: 0, publicFields: [], updatedAt: NOW, submissionCount: 0, newCount: 0, ...extra,
});

export const submission = (id: string, extra: Partial<Submission> = {}): Submission => ({ id, formId: 'f1', createdAt: NOW, data: { email: `${id}@example.com` }, pagePath: '/', status: 'new', ...extra });

export const version = (id: string, number: number, extra: Partial<SiteVersion> = {}): SiteVersion => ({
  id, siteId: 's1', number, createdAt: NOW, createdBy: 'admin', engineVersion: '3.1.1', fileCount: 5, note: '', active: false, routes: [{ pageId: 'p1', path: '/' }], warnings: [], ...extra,
});

/** A part (kind `header` unless given) with an empty document. */
export const part = (id: string, extra: Partial<Part> = {}): Part => ({
  id, siteId: 's1', kind: 'header', name: `Part ${id}`, document: { version: 1, blocks: [] }, revision: 1, createdAt: NOW, updatedAt: NOW, createdBy: 'admin', updatedBy: 'admin', ...extra,
});

export const redirect = (id: string, extra: Partial<Redirect> = {}): Redirect => ({ id, siteId: 's1', fromPath: `/old-${id}`, toPath: `/new-${id}`, auto: false, createdAt: NOW, ...extra });

export const dataset = (id: string, extra: Partial<Dataset> = {}): Dataset => ({
  id, name: `Data set ${id}`, source: 'main', query: 'SELECT id, name FROM people', keyField: null, fields: [{ name: 'id', label: 'id', type: 'number' }, { name: 'name', label: 'name', type: 'text' }],
  collection: `datasets/${id}`, createdAt: NOW, updatedAt: NOW, ...extra,
});

/** A collection the server offers (the fake adds `allowed` from the site). */
export type CollectionFixture = Omit<DataCollection, 'allowed'>;
export const DEFAULT_COLLECTIONS: CollectionFixture[] = [
  {
    id: 'content/articles', source: 'content', collection: 'articles', label: 'Articles', keyField: 'slug',
    fields: [
      { name: 'title', label: 'Title', type: 'text' }, { name: 'slug', label: 'Slug', type: 'text' }, { name: 'excerpt', label: 'Excerpt', type: 'longtext' },
      { name: 'body', label: 'Body', type: 'markdown' }, { name: 'coverUrl', label: 'Cover', type: 'image' }, { name: 'publishedAt', label: 'Published', type: 'date' }, { name: 'tags', label: 'Tags', type: 'list' },
    ],
  },
  { id: 'datasets/people', source: 'datasets', collection: 'people', label: 'People', keyField: null, fields: [{ name: 'id', label: 'id', type: 'number' }, { name: 'name', label: 'name', type: 'text' }] },
];
export const DEFAULT_ROWS: Record<string, DataRow[]> = {
  'content/articles': [
    { title: 'Hello', slug: 'hello', excerpt: 'First post', body: '# Hello', coverUrl: null, publishedAt: '2026-12-01', tags: ['news'] },
    { title: 'Second', slug: 'second', excerpt: 'Another', body: 'Text', coverUrl: null, publishedAt: '2026-12-02', tags: [] },
    { title: 'Third', slug: 'third', excerpt: 'More', body: 'Text', coverUrl: null, publishedAt: '2026-12-03', tags: ['a', 'b'] },
  ],
  'datasets/people': [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }],
};
export const DEFAULT_EXPLORER_SOURCES = [{ name: 'main', kind: 'sql', readOnly: true, description: 'Main database' }];

export const INFO_SERVER: SiteInfo = { engine: 1, engineVersion: '3.1.1', render: 'server', maxUploadBytes: 10 * 1024 * 1024, mediaTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'application/pdf'] };

export interface Options {
  /** Host names the fake server does not accept (the address check says `host_not_allowed`). */
  refusedHosts?: string[];
  /** The address check notes that the server opens the Console at its root (`console_root_redirect`) for the root address. */
  consoleRootRedirect?: boolean;
  /** What saving a moved live site answers: `rebuilt` (the server built the site again) or `needed` (`rebuildNeeded`: the Console must build and upload); default: neither. */
  rebuild?: 'rebuilt' | 'needed';
  sites?: Site[];
  pages?: Page[];
  media?: Media[];
  menus?: Menu[];
  forms?: Form[];
  submissions?: Submission[];
  versions?: SiteVersion[];
  redirects?: Redirect[];
  info?: Partial<SiteInfo>;
  /** The site's parts (headers, footers, shared blocks, snippets, templates). */
  parts?: Part[];
  /** What the caller holds (default: everything); the part routes and the site's `header`/`footer` check it as the server does. */
  permissions?: string[];
  /** The flows plugin: absent (the default) the server has none and `/api/v1/qd/flows/*` answers 404. */
  flows?: {
    /** The step catalogue (default: every type the starters use). */
    steps?: StepEntry[];
    /** The flows that exist (scoped ones are listed by `?scope=site:<id>`). */
    items?: SiteFlow[];
    /** How many creations answer 409 (a name clash) before one works. */
    nameClashes?: number;
    /** The plugin is there but answers 403 (the viewer may not use it). */
    forbidden?: boolean;
  };
  /** The warnings a server render (`POST /publish`) answers (default none). */
  publishWarnings?: string[];
  /** Where a media file is used (`GET /media/{id}/usage`; deleting it answers 409 `in_use` with it). */
  mediaUsage?: Record<string, Usage>;
  /** Where a form is used by pages (deleting it answers 409 `in_use` with it). */
  formUsage?: Record<string, Usage>;
  /** What the server offers as collections (default: `DEFAULT_COLLECTIONS`: `content/articles` keyed by slug and `datasets/people`, no key). */
  collections?: CollectionFixture[];
  /** Rows by collection id (default: `DEFAULT_ROWS`). */
  rows?: Record<string, DataRow[]>;
  /** Collection ids whose source is down (the rows answer 503 `source_unavailable`). */
  dataDown?: string[];
  /** The data sets (default: none). Their collections `datasets/<id>` are offered too. */
  datasets?: Dataset[];
  /** False: the data explorer is not loaded, every data set route answers 409 `no_data_explorer` (default true). */
  explorer?: boolean;
  /** The sources of the data explorer (`GET /api/qd/data-explorer/sources`), default one `main`. */
  explorerSources?: Array<{ name: string; kind?: string; readOnly?: boolean; description: string }>;
  /** True: the caller lacks `site:admin`, so `PUT /sites/{id}` with `dataCollections` and every data set route answer 403 `forbidden`. */
  adminOnlyDataCollections?: boolean;
  /** What a `PUT /sites/{id}` that sets `isolateHost: true` answers instead of saving (`would_lock_out` is 409, `no_host` 400 with the field). */
  isolateRefusal?: 'would_lock_out' | 'no_host';
  /** Data explorer sources the account may not query: create, update and test with one answer 403 `forbidden`. */
  forbiddenSources?: string[];
  /** The media routes answer 503 `files_unavailable` (no file service). */
  filesUnavailable?: boolean;
  /** An upload answers 409 `no_writable_root`. */
  noWritableRoot?: boolean;
  /** What linking a path answers instead of linking it (the server's checks: type, size). */
  linkRefusal?: Record<string, { status: number; body: Record<string, unknown> }>;
  /** Answers a request before the default routes: return a Response to take it over. */
  override?: (method: string, route: string, body: unknown, query: URLSearchParams) => Response | undefined | Promise<Response | undefined>;
}

export const ALL_FLOW_STEPS: StepEntry[] = ['trigger.manual', 'trigger.event', 'trigger.schedule', 'control.wait', 'control.end', 'action.http', 'messaging.send', 'site.publish', 'site.submission.mark'].map(type => ({ type, available: true }));

export const flow = (id: string, extra: Partial<SiteFlow> = {}): SiteFlow => ({
  id, name: `site-${id}`, title: `Flow ${id}`, enabled: false, publishedVersion: 0, trigger: { type: 'manual' }, scope: { plugin: 'site', id: 's1' }, origin: 'ui', lastRun: null, ...extra,
});

export const pageOf = <T,>(items: T[], query: URLSearchParams) => {
  const size = Number(query.get('size') ?? 20);
  const p = Number(query.get('page') ?? 1);
  return { items: items.slice((p - 1) * size, p * size), total: items.length };
};

const summary = (p: Page): PageSummary => {
  const { document: _d, seo: _s, inSitemap: _i, revision: _r, publishedRevision: _pr, createdAt: _c, createdBy: _cb, ...rest } = p;
  void _d; void _s; void _i; void _r; void _pr; void _c; void _cb;
  return rest;
};

/** A stateful in-memory site plugin (the admin API of the spec). Mutations change the state; every call is in `calls`. */
export function siteServer(options: Options = {}) {
  const flowState = { items: [...(options.flows?.items ?? [])], clashes: options.flows?.nameClashes ?? 0 };
  const state = {
    sites: options.sites ?? [site('s1', { homePageId: 'p1', pageCount: 3 })],
    pages: options.pages ?? [page('p1', { slug: '', path: '/', title: 'Home' }), page('p2', { path: '/about', slug: 'about', title: 'About' }), page('p3', { path: '/blog', slug: 'blog', title: 'Blog', state: 'published', publishedRevision: 1, publishedAt: NOW })],
    media: options.media ?? [media('m1'), media('m2')],
    menus: options.menus ?? [menu('mn1')],
    forms: options.forms ?? [form('f1')],
    submissions: options.submissions ?? [submission('x1'), submission('x2', { status: 'read' })],
    versions: options.versions ?? [version('v2', 2, { active: true }), version('v1', 1)],
    redirects: options.redirects ?? [redirect('r1')],
    parts: options.parts ?? ([] as Part[]),
    info: { ...INFO_SERVER, ...options.info } as SiteInfo,
    datasets: options.datasets ?? ([] as Dataset[]),
  };
  const explorer = options.explorer !== false;
  const forbidden = (field?: string) => json({ error: 'forbidden: missing permission site:admin', code: 'forbidden', ...(field ? { field } : {}) }, 403);
  const COLLECTION_RE = /^[a-z][a-z0-9-]{0,31}\/[a-z0-9][a-z0-9-]{0,63}$/;
  /** The collections offered to a site: the fixtures, the data sets (with the explorer) and the site's forms that have public fields. */
  const offeredOf = (siteId: string): CollectionFixture[] => {
    const list = [...(options.collections ?? DEFAULT_COLLECTIONS)];
    if (explorer) for (const d of state.datasets) if (!list.some(c => c.id === d.collection)) list.push({ id: d.collection, source: 'datasets', collection: d.id, label: d.name, keyField: d.keyField, fields: d.fields });
    for (const f of state.forms.filter(x => x.siteId === siteId && x.publicFields.length)) {
      const fields = f.publicFields.map(n => f.fields.find(x => x.name === n)).filter((x): x is NonNullable<typeof x> => !!x).map(x => ({ name: x.name, label: x.label, type: (x.type === 'textarea' ? 'longtext' : x.type === 'number' ? 'number' : x.type === 'checkbox' ? 'boolean' : x.type === 'date' ? 'date' : x.type === 'url' ? 'url' : 'text') as DataCollection['fields'][number]['type'] }));
      const hasId = fields.some(x => x.name === 'id');
      list.push({ id: `forms/${f.id.toLowerCase()}`, source: 'forms', collection: f.id.toLowerCase(), label: f.name, keyField: hasId ? null : 'id', fields: [...fields, ...(hasId ? [] : [{ name: 'id', label: 'id', type: 'text' as const }]), { name: 'createdAt', label: 'createdAt', type: 'date' as const }] });
    }
    return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  };
  const allowedOf = (s: Site, id: string) => s.dataCollections.includes(id) || state.forms.some(f => f.siteId === s.id && f.publicFields.length && id === `forms/${f.id.toLowerCase()}`);
  const collectionsOf = (siteId: string) => {
    const s = state.sites.find(x => x.id === siteId)!;
    return offeredOf(siteId).filter(c => allowedOf(s, c.id));
  };
  const calls: Call[] = [];
  let seq = 100;
  const nextId = (prefix: string) => `${prefix}${++seq}`;
  const bundleOf = (siteId: string, draft: boolean): SiteBundle => {
    const s = state.sites.find(x => x.id === siteId)!;
    const pages: BundlePage[] = state.pages.filter(p => p.siteId === siteId && (draft || p.state !== 'draft')).map(p => ({
      // the bundle carries an item page's own path (its name in the tree: `/blog/post`), the summaries its address pattern (`/blog/[key]`)
      id: p.id, path: p.kind === 'item' ? p.path.replace(/\[key\]$/, p.slug) : p.path, title: p.title, layout: p.layout, document: p.document, seo: p.seo, inSitemap: p.inSitemap, updatedAt: p.updatedAt, kind: p.kind, itemCollection: p.itemCollection, header: p.header, footer: p.footer,
    }));
    return {
      engine: 1,
      site: { id: s.id, name: s.name, language: s.language, baseUrl: s.baseUrl, basePath: s.pathPrefix, title: s.title, description: s.description, logoMediaId: s.logoMediaId, faviconMediaId: s.faviconMediaId,
        headerMenuId: s.headerMenuId, footerMenuId: s.footerMenuId, footerText: s.footerText, indexable: s.indexable, theme: s.theme, homePageId: s.homePageId, header: s.header, footer: s.footer },
      pages,
      parts: state.parts.filter(p => p.siteId === siteId && (p.kind === 'header' || p.kind === 'footer' || p.kind === 'shared')).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(p => ({ id: p.id, kind: p.kind as 'header' | 'footer' | 'shared', name: p.name, document: p.document })),
      collections: Object.fromEntries(collectionsOf(siteId).map(c => [c.id, { label: c.label, keyField: c.keyField, fields: c.fields }])),
      menus: state.menus.filter(m => m.siteId === siteId).map(m => ({ id: m.id, name: m.name, items: m.items })),
      forms: state.forms.filter(f => f.siteId === siteId).map(f => ({ id: f.id, action: `/api/qd/site/public/forms/${f.id}`, fields: f.fields, submitLabel: f.submitLabel, successMessage: f.successMessage, errorMessage: f.errorMessage, consentLabel: f.consentLabel })),
      media: Object.fromEntries(state.media.filter(m => m.siteId === siteId).map(m => [m.id, { url: m.url, alt: m.alt, width: m.width, height: m.height, contentType: m.mime }])),
    };
  };

  const bad = (message: string, field: string, code = 'invalid') => json({ error: message, code, field }, 400);
  /** The engine's check of an item page's collection (`invalid_document`, errors at `itemCollection`). */
  const itemErrors = (s: Site, collection: string | null | undefined): Response | undefined => {
    let code: string | undefined;
    let message = '';
    if (!collection) [code, message] = ['required', 'An item page needs a collection.'];
    else {
      const found = collectionsOf(s.id).find(c => c.id === collection);
      if (!found) [code, message] = ['unknown_collection', 'The collection does not exist.'];
      else if (!found.keyField) [code, message] = ['not_an_item_collection', 'The collection has no key field, so it cannot have item pages.'];
    }
    return code ? json({ error: 'the document is not valid', code: 'invalid_document', field: 'document', errors: [{ path: 'itemCollection', code, message }] }, 400) : undefined;
  };
  const pathOf = (siteId: string, parentId: string | null, slug: string, kind: string) => {
    const parent = state.pages.find(p => p.id === parentId && p.siteId === siteId);
    const base = parent && parent.path !== '/' ? parent.path : '';
    return `${base}/${kind === 'item' ? '[key]' : slug}`;
  };
  const rowsOf = (id: string): DataRow[] => (options.rows ?? DEFAULT_ROWS)[id] ?? [];
  const datasetValidation = (b: Record<string, any>, current?: Dataset): { error: Response } | { value: Omit<Dataset, 'id' | 'createdAt' | 'updatedAt' | 'collection'> } => {
    const text = (k: string, max: number) => {
      const raw = b[k] === undefined && current ? (current as any)[k] : b[k];
      return typeof raw === 'string' && raw.trim() !== '' && raw.length <= max ? raw.trim() : undefined;
    };
    const name = text('name', 100);
    if (!name) return { error: bad('name is required (1 to 100 characters)', 'name') };
    const source = text('source', 100);
    if (!source) return { error: bad('source is required', 'source') };
    if (options.forbiddenSources?.includes(source)) return { error: forbidden() };
    if (!(options.explorerSources ?? DEFAULT_EXPLORER_SOURCES).some(x => x.name === source)) return { error: bad(`the data explorer has no source ${source}`, 'source', 'unknown_source') };
    const query = text('query', 20000);
    if (!query) return { error: bad('query is required', 'query') };
    if (query.replace(/;\s*$/, '').includes(';')) return { error: bad('the query must be one statement', 'query') };
    const raw = b.fields === undefined ? current?.fields : b.fields;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 64) return { error: bad('fields must be a list of 1 to 64 fields', 'fields') };
    const types = ['text', 'longtext', 'markdown', 'number', 'boolean', 'date', 'url', 'image', 'list'];
    const names = new Set<string>();
    const fields: Dataset['fields'] = [];
    for (const [i, f] of raw.entries()) {
      const at = `fields[${i}]`;
      if (!f || typeof f.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(f.name) || names.has(f.name)) return { error: bad(`${at}.name is not a valid, unique column name`, `${at}.name`) };
      if (!types.includes(f.type)) return { error: bad(`${at}.type must be one of: ${types.join(', ')}`, `${at}.type`) };
      names.add(f.name);
      fields.push({ name: f.name, label: f.label ? String(f.label).slice(0, 100) : f.name, type: f.type });
    }
    let keyField = current?.keyField ?? null;
    if (b.keyField !== undefined) keyField = b.keyField || null;
    if (keyField !== null && !names.has(keyField)) return { error: bad('keyField must be one of the fields', 'keyField') };
    return { value: { name, source, query, keyField, fields } };
  };

  const publicFieldsError = (b: Record<string, any>, fields: Array<{ name: string }>): Response | undefined => {
    if (b.publicFields === undefined) return undefined;
    const list = b.publicFields;
    if (!Array.isArray(list) || list.length > 30 || list.some((n: unknown) => typeof n !== 'string' || !fields.some(f => f.name === n))) return bad('publicFields must be a list of at most 30 field names of the form', 'publicFields');
    b.publicFields = [...new Set(list as string[])];
    return undefined;
  };

  // ---- parts (the rules of the server's "Phase 4 rules"): names, limit, usage, chrome references, permissions, warnings
  const held = options.permissions ?? ['*'];
  const has = (permission: string) => held.includes('*') || held.includes(permission);
  const refuse = (permission: string) => json({ error: `forbidden: missing permission ${permission}`, code: 'forbidden' }, 403);
  const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
  const points = (text: string) => [...text].length;
  const chrome = (kind: PartKind) => kind === 'header' || kind === 'footer';
  const PART_KIND_LIST: PartKind[] = ['header', 'footer', 'shared', 'snippet', 'template'];
  const partSummary = (p: Part) => { const { document: _d, ...rest } = p; void _d; return rest; };
  const refsOf = (siteId: string) => Object.fromEntries(state.parts.filter(p => p.siteId === siteId && (p.kind === 'header' || p.kind === 'footer' || p.kind === 'shared')).map(p => [p.id, { kind: p.kind }]));
  const chromeError = (b: Record<string, any>, siteId: string, isSite: boolean): Response | undefined => {
    const errors = validateChrome({ header: b.header, footer: b.footer }, refsOf(siteId), { site: isSite });
    return errors.length ? json({ error: errors[0].message, code: errors[0].code, field: errors[0].path }, 400) : undefined;
  };
  const walk = (blocks: BlockNode[] | undefined, visit: (block: BlockNode) => void): void => {
    for (const block of blocks ?? []) {
      visit(block);
      walk(block.children, visit);
    }
  };
  const sharedUses = (doc: { blocks?: BlockNode[] } | undefined, id: string): boolean => {
    let found = false;
    walk(doc?.blocks, b => { if (b.type === 'shared' && (b.settings as Record<string, unknown>)?.part === id) found = true; });
    return found;
  };
  /** Where a part is used: pages (header/footer choice or a `shared` block), other parts (a `shared` block) and the site's own fields. */
  const usageOfPart = (found: Part): PartUsage => {
    const pages = state.pages.filter(p => p.siteId === found.siteId).flatMap(p => {
      const uses = [...(p.header === found.id ? ['header'] : []), ...(p.footer === found.id ? ['footer'] : []), ...(sharedUses(p.document, found.id) ? ['block'] : [])].sort();
      return uses.length ? [{ id: p.id, title: p.title, path: p.path, uses }] : [];
    });
    const parts = state.parts.filter(o => o.siteId === found.siteId && o.id !== found.id && sharedUses(o.document, found.id)).map(o => ({ id: o.id, name: o.name, kind: o.kind }));
    const owner = state.sites.find(x => x.id === found.siteId);
    const siteFields = (['header', 'footer'] as const).filter(f => owner?.[f] === found.id);
    return { pages, parts, siteFields };
  };
  const documentError = (value: unknown): Response | undefined => {
    const doc = value as { version?: unknown; blocks?: unknown } | null;
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.version !== 1 || !Array.isArray(doc.blocks)) {
      return json({ error: 'the document is not valid', code: 'invalid_document', field: 'document', errors: [{ path: '', code: 'invalid_type', message: 'The document must be { version: 1, blocks: [...] }.' }] }, 400);
    }
    return undefined;
  };
  /** The server's `readPartName`: trimmed, NFC, 1 to 100 code points. */
  const partName = (value: unknown): { name: string } | { error: Response } => {
    if (typeof value !== 'string' || !value.trim()) return { error: bad('name is required', 'name') };
    const name = value.trim().normalize('NFC');
    return points(name) > 100 ? { error: bad('name is longer than 100 characters', 'name') } : { name };
  };
  const nameTaken = (siteId: string, kind: PartKind, name: string, exceptId: string) => state.parts.some(p => p.siteId === siteId && p.kind === kind && p.id !== exceptId && nameKey(p.name) === nameKey(name));
  const copyOf = (found: Part): string => {
    const base = [...found.name];
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`;
      const candidate = `${base.slice(0, 100 - points(suffix)).join('')}${suffix}`;
      if (!nameTaken(found.siteId, found.kind, candidate, '')) return candidate;
    }
  };
  /** The server's cleaning of a version's warnings: control characters out, 500 code points a line, at most 100 lines (more: the first 99 and `… and N more`). */
  const cleanWarnings = (list: string[]): string[] => {
    // eslint-disable-next-line no-control-regex
    const lines = list.map(w => [...w.replace(/[\u0000-\u001f\u007f-\u009f]/g, '')].slice(0, 500).join(''));
    return lines.length > 100 ? [...lines.slice(0, 99), `… and ${lines.length - 99} more`] : lines;
  };
  /** A page's `header`/`footer`: `default`, `none` or a part id; null and '' are `default`. */
  const normalizePageChrome = (b: Record<string, any>) => {
    for (const f of ['header', 'footer'] as const) if (b[f] === null || b[f] === '') b[f] = 'default';
  };

  const handle = async (path: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    const [pathname, queryText = ''] = path.split('?');
    const query = new URLSearchParams(queryText);
    calls.push({ method, path, body });
    if (pathname.startsWith('/api/v1/qd/flows')) {
      if (!options.flows) return json({ error: 'not_found' }, 404);
      if (options.flows.forbidden) return json({ error: 'forbidden' }, 403);
      const sub = pathname.replace('/api/v1/qd/flows', '');
      let f: RegExpMatchArray | null;
      if (sub === '/steps' && method === 'GET') return json(options.flows.steps ?? ALL_FLOW_STEPS);
      if (sub === '' && method === 'GET') {
        const scope = query.get('scope') ?? '';
        const rows = flowState.items.filter(x => !scope || `${x.scope?.plugin}:${x.scope?.id}` === scope);
        return json(pageOf(rows, query));
      }
      if (sub === '' && method === 'POST') {
        const made = (body ?? {}) as Record<string, any>;
        if (flowState.clashes > 0) { flowState.clashes--; return json({ error: 'name_taken', message: 'a flow with that name exists' }, 409); }
        const created = flow(`n${flowState.items.length + 1}`, { name: made.name, title: made.title, description: made.description, trigger: { type: String(made.definition?.nodes?.[0]?.type ?? '').replace('trigger.', ''), event: made.definition?.nodes?.[0]?.config?.event, filter: made.definition?.nodes?.[0]?.config?.filter }, scope: made.definition?.scope });
        flowState.items.push(created);
        return json(created, 201);
      }
      if ((f = sub.match(/^\/([^/]+)\/(enable|disable)$/)) && method === 'POST') {
        const found = flowState.items.find(x => x.id === f![1]);
        if (!found) return json({ error: 'not_found' }, 404);
        if (f[2] === 'enable' && !found.publishedVersion) return json({ error: 'not_published', message: 'publish the flow first' }, 409);
        found.enabled = f[2] === 'enable';
        return json(found);
      }
      return json({ error: 'not_found' }, 404);
    }
    if (pathname === '/api/qd/data-explorer/sources') return json(options.explorerSources ?? DEFAULT_EXPLORER_SOURCES);
    const route = pathname.replace('/api/v1/qd/site', '');
    const taken = await options.override?.(method, route, body, query);
    if (taken) return taken;
    const b = (body ?? {}) as Record<string, any>;
    const gone = () => json({ error: 'not found', code: 'not_found' }, 404);
    const empty = () => new Response(null, { status: 204 });
    let m: RegExpMatchArray | null;

    if (route === '/info') return json(state.info);
    if ((m = route.match(/^\/sites\/([^/]+)\/data\/collections$/)) && method === 'GET') {
      const owner = state.sites.find(x => x.id === m![1]);
      if (!owner) return gone();
      return json(pageOf(offeredOf(owner.id).map(c => ({ ...c, allowed: allowedOf(owner, c.id) })), query));
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/data\/rows$/)) && method === 'POST') {
      const owner = state.sites.find(x => x.id === m![1]);
      if (!owner) return gone();
      if (typeof b.collection !== 'string' || !b.collection.trim()) return bad('collection is required', 'collection');
      if (b.limit !== undefined && (!Number.isInteger(b.limit) || b.limit < 1 || b.limit > 50)) return bad('limit must be a whole number from 1 to 50', 'limit');
      if (!allowedOf(owner, b.collection)) return bad(`the site may not use the collection ${b.collection}`, 'collection', 'collection_not_allowed');
      const found = offeredOf(owner.id).find(c => c.id === b.collection);
      if (!found || options.dataDown?.includes(b.collection)) return json({ error: `the collection ${b.collection} is not available now`, code: 'source_unavailable', field: 'collection' }, 503);
      return json({ collection: found.id, keyField: found.keyField, fields: found.fields, rows: rowsOf(found.id).slice(0, b.limit ?? 20) });
    }
    if (route.startsWith('/datasets')) {
      if (options.adminOnlyDataCollections) return forbidden();
      if (!explorer) return json({ error: 'the data explorer is not loaded: data sets need it', code: 'no_data_explorer' }, 409);
      if (route === '/datasets/test' && method === 'POST') {
        const sources = options.explorerSources ?? DEFAULT_EXPLORER_SOURCES;
        if (typeof b.source !== 'string' || !b.source) return bad('source is required', 'source');
        if (typeof b.query !== 'string' || !b.query.trim()) return bad('query is required', 'query');
        if (!sources.some(x => x.name === b.source)) return bad(`the data explorer has no source ${b.source}`, 'source', 'unknown_source');
        if (options.forbiddenSources?.includes(b.source)) return forbidden();
        if (b.query.includes('FAIL')) return bad('the query failed', 'query', 'query_failed');
        return json({ columns: ['id', 'name'], rows: [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }] });
      }
      if (route === '/datasets' && method === 'GET') return json(pageOf(state.datasets, query));
      if (route === '/datasets' && method === 'POST') {
        if (typeof b.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(b.id)) return bad('id must be 1 to 32 characters from a-z, 0-9 and hyphens', 'id');
        const checked = datasetValidation(b);
        if ('error' in checked) return checked.error;
        if (state.datasets.some(d => d.id === b.id)) return json({ error: 'a data set with this id exists already', code: 'conflict', field: 'id' }, 409);
        const created = dataset(b.id, { ...checked.value });
        state.datasets.push(created);
        return json(created, 201);
      }
      if ((m = route.match(/^\/datasets\/([^/]+)$/))) {
        const found = state.datasets.find(d => d.id === m![1]);
        if (!found) return json({ error: 'data set not found', code: 'not_found' }, 404);
        if (method === 'GET') return json(found);
        if (method === 'PUT') {
          const checked = datasetValidation(b, found);
          if ('error' in checked) return checked.error;
          Object.assign(found, checked.value, { updatedAt: NOW });
          return json(found);
        }
        if (method === 'DELETE') { state.datasets = state.datasets.filter(d => d !== found); return empty(); }
      }
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/parts$/))) {
      const owner = state.sites.find(x => x.id === m![1]);
      if (method === 'GET') {
        if (!has('site:read')) return refuse('site:read');
        if (!owner) return gone();
        const kind = query.get('kind');
        if (kind !== null && !PART_KIND_LIST.includes(kind as PartKind)) return bad(`kind must be one of: ${PART_KIND_LIST.join(', ')}`, 'kind', 'invalid_kind');
        const q = query.has('q') ? nameKey(query.get('q')!) : '';
        const list = state.parts
          .filter(p => p.siteId === owner.id && (kind === null || p.kind === kind) && (!q || nameKey(p.name).includes(q)))
          .sort((a, c) => (a.name < c.name ? -1 : a.name > c.name ? 1 : a.id < c.id ? -1 : a.id > c.id ? 1 : 0));
        return json(pageOf(list.map(partSummary), query));
      }
      if (method === 'POST') {
        if (!has('site:edit')) return refuse('site:edit');
        if (!owner) return gone();
        if (typeof b.kind !== 'string' || !PART_KIND_LIST.includes(b.kind as PartKind)) return bad(`kind is required: one of ${PART_KIND_LIST.join(', ')}`, 'kind', 'invalid_kind');
        const kind = b.kind as PartKind;
        if (chrome(kind) && !has('site:design')) return refuse('site:design');
        const named = partName(b.name);
        if ('error' in named) return named.error;
        if (state.parts.filter(p => p.siteId === owner.id).length >= 100) return json({ error: 'a site has at most 100 parts', code: 'too_many_parts' }, 409);
        if (nameTaken(owner.id, kind, named.name, '')) return json({ error: `a ${kind} part named "${named.name}" exists already`, code: 'name_taken', field: 'name' }, 409);
        if (b.document !== undefined) { const refused = documentError(b.document); if (refused) return refused; }
        const created = part(nextId('pt'), { siteId: owner.id, kind, name: named.name, ...(b.document !== undefined ? { document: b.document } : {}) });
        state.parts.push(created);
        return json(created, 201);
      }
    }
    if ((m = route.match(/^\/parts\/([^/]+)\/usage$/)) && method === 'GET') {
      if (!has('site:read')) return refuse('site:read');
      const found = state.parts.find(p => p.id === m![1]);
      return found ? json(usageOfPart(found)) : gone();
    }
    if ((m = route.match(/^\/parts\/([^/]+)\/duplicate$/)) && method === 'POST') {
      if (!has('site:edit')) return refuse('site:edit');
      const found = state.parts.find(p => p.id === m![1]);
      if (!found) return gone();
      if (chrome(found.kind) && !has('site:design')) return refuse('site:design');
      if (state.parts.filter(p => p.siteId === found.siteId).length >= 100) return json({ error: 'a site has at most 100 parts', code: 'too_many_parts' }, 409);
      const copy = { ...structuredClone(found), id: nextId('pt'), name: copyOf(found), revision: 1 };
      state.parts.push(copy);
      return json(copy, 201);
    }
    if ((m = route.match(/^\/parts\/([^/]+)$/))) {
      const found = state.parts.find(p => p.id === m![1]);
      if (method === 'GET') {
        if (!has('site:read')) return refuse('site:read');
        return found ? json(found) : gone();
      }
      if (method === 'PUT' || method === 'DELETE') {
        if (!has('site:edit')) return refuse('site:edit');
        if (!found) return gone();
        if (chrome(found.kind) && !has('site:design')) return refuse('site:design');
        if (method === 'DELETE') {
          const usage = usageOfPart(found);
          if (usage.pages.length || usage.parts.length || usage.siteFields.length) return json({ error: 'the part is in use', code: 'in_use', usage }, 409);
          state.parts = state.parts.filter(p => p !== found);
          return empty();
        }
        if (b.revision === undefined) return json({ error: 'revision is required', code: 'revision_required', field: 'revision' }, 400);
        if (!Number.isInteger(b.revision)) return bad('revision must be a whole number', 'revision');
        if (b.kind !== undefined && b.kind !== found.kind) return bad('the kind of a part never changes', 'kind', 'immutable');
        let name = found.name;
        if (b.name !== undefined) {
          const named = partName(b.name);
          if ('error' in named) return named.error;
          if (nameTaken(found.siteId, found.kind, named.name, found.id)) return json({ error: `a ${found.kind} part named "${named.name}" exists already`, code: 'name_taken', field: 'name' }, 409);
          name = named.name;
        }
        if (b.document !== undefined) { const refused = documentError(b.document); if (refused) return refused; }
        if (b.revision !== found.revision) return json({ error: 'the part was changed by someone else; reload it', code: 'conflict', field: 'revision' }, 409);
        Object.assign(found, { name, ...(b.document !== undefined ? { document: b.document } : {}), revision: found.revision + 1, updatedAt: NOW, updatedBy: 'admin' });
        return json(found);
      }
    }
    if (route === '/catalog') return json(catalog satisfies Catalog);
    if (route === '/stats') return json({ sites: state.sites.length, pages: state.pages.length, newSubmissions: state.submissions.filter(s => s.status === 'new').length });
    if (route === '/sites' && method === 'GET') {
      const needle = String(query.get('q') ?? '').trim().toLowerCase();
      return json(pageOf(needle ? state.sites.filter(s => [s.name, s.pathPrefix, ...s.hosts].some(x => x.toLowerCase().includes(needle))) : state.sites, query));
    }
    if (route === '/sites/address-check' && method === 'POST') {
      const prefix = String(b.pathPrefix ?? '');
      const hosts: string[] = Array.isArray(b.hosts) ? b.hosts : [];
      const errors: Array<{ field: string; code: string; message: string }> = [];
      if (prefix && !/^(\/[a-z0-9][a-z0-9-]{0,62}){1,3}$/.test(prefix)) errors.push({ field: 'pathPrefix', code: 'invalid', message: 'pathPrefix is not valid' });
      else if (['api', 'ws', 'qd'].includes(prefix.split('/')[1])) errors.push({ field: 'pathPrefix', code: 'reserved_prefix', message: `pathPrefix cannot start with /${prefix.split('/')[1]}` });
      const clash = errors.length ? undefined : state.sites.find(o => o.id !== b.siteId && o.pathPrefix === prefix && (o.hosts.length === 0 || hosts.length === 0 || o.hosts.some(h => hosts.includes(h))));
      if (clash) errors.push({ field: 'pathPrefix', code: 'address_taken', message: `the site "${clash.name}" already has this address (path prefix and hosts)` });
      const origin = 'http://localhost:3000';
      const addresses = errors.length && !clash ? [] : (hosts.length ? hosts : ['localhost:3000']).map(host => {
        const taken = clash && (clash.hosts.length === 0 || hosts.length === 0 || clash.hosts.includes(host)) ? clash : undefined;
        const state2 = taken ? 'taken' : hosts.length && (options.refusedHosts ?? []).includes(host) ? 'host_not_allowed' : 'served';
        return { url: `${hosts.length ? `https://${host}` : origin}${prefix || '/'}`, host, state: state2, ...(taken ? { takenBy: { id: taken.id, name: taken.name } } : {}) };
      });
      return json({ ok: errors.length === 0, addresses, errors, notes: !errors.length && prefix === '' && options.consoleRootRedirect ? ['console_root_redirect'] : [] });
    }
    if (route === '/sites' && method === 'POST') {
      const created = site(nextId('s'), { ...b, title: b.title ?? b.name });
      state.sites.push(created);
      state.pages.push(page(created.homePageId, { siteId: created.id, slug: '', path: '/', title: created.name }));
      return json(created, 201);
    }
    if ((m = route.match(/^\/sites\/([^/]+)$/))) {
      const found = state.sites.find(s => s.id === m![1]);
      if (!found) return gone();
      if (method === 'GET') return json(found);
      if (method === 'PUT') {
        if (b.isolateHost === true && options.isolateRefusal === 'would_lock_out') return json({ error: 'lock out', code: 'would_lock_out' }, 409);
        if (b.isolateHost === true && options.isolateRefusal === 'no_host') return json({ error: 'needs a host', code: 'invalid', field: 'isolateHost' }, 400);
        if (b.dataCollections !== undefined) {
          if (options.adminOnlyDataCollections) return forbidden('dataCollections');
          const list = b.dataCollections;
          if (!Array.isArray(list) || list.length > 100 || list.some((x: unknown) => typeof x !== 'string' || !COLLECTION_RE.test(x))) {
            return json({ error: 'dataCollections must be a list of at most 100 collections like content/articles', code: 'invalid', field: 'dataCollections' }, 400);
          }
          b.dataCollections = [...new Set(list as string[])];
        }
        if (b.header !== undefined || b.footer !== undefined) {
          if (!has('site:design')) return refuse('site:design');
          for (const f of ['header', 'footer'] as const) if (b[f] === '') b[f] = null;
          for (const f of ['header', 'footer'] as const) if (b[f] !== undefined && b[f] !== null && typeof b[f] !== 'string') return json({ error: `${f} must be text`, code: 'invalid_type', field: f }, 400);
        }
        if (b.revision !== undefined && b.revision !== found.revision) return json({ error: 'the site was changed by someone else', code: 'conflict', field: 'revision' }, 409);
        if (b.header !== undefined || b.footer !== undefined) {
          const refused = chromeError(b, found.id, true);
          if (refused) return refused;
        }
        const baked = (b.pathPrefix !== undefined && b.pathPrefix !== found.pathPrefix) || (b.baseUrl !== undefined && b.baseUrl !== found.baseUrl);
        Object.assign(found, b, { revision: found.revision + 1 });
        if (baked && found.activeVersionId && options.rebuild) return json({ ...found, ...(options.rebuild === 'needed' ? { rebuilt: false, rebuildNeeded: true } : { rebuilt: true }) });
        return json(found);
      }
      if (method === 'DELETE') { state.sites = state.sites.filter(s => s !== found); return empty(); }
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/pages$/))) {
      if (method === 'GET') {
        let list = state.pages.filter(p => p.siteId === m![1]);
        if (query.has('parent')) list = list.filter(p => (query.get('parent') === 'root' ? !p.parentId : p.parentId === query.get('parent')));
        if (query.get('state')) list = list.filter(p => p.state === query.get('state'));
        const q = query.get('q')?.toLowerCase();
        if (q) list = list.filter(p => p.title.toLowerCase().includes(q) || p.path.includes(q));
        return json(pageOf(list.map(summary), query));
      }
      if (method === 'POST') {
        const slug = b.slug ?? String(b.title ?? 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const owner = state.sites.find(x => x.id === m![1]);
        const parent = state.pages.find(p => p.id === b.parentId);
        if (parent && owner && parent.id === owner.homePageId) return bad('the home page cannot have child pages', 'parentId', 'home_page');
        if (state.pages.some(p => p.siteId === m![1] && (p.parentId ?? '') === (b.parentId || '') && p.slug === slug)) return json({ error: 'another page in this place has this slug', code: 'slug_taken', field: 'slug' }, 409);
        if (b.kind !== undefined && b.kind !== 'page' && b.kind !== 'item') return bad('kind must be one of: page, item', 'kind');
        const kind = b.kind ?? 'page';
        if (kind === 'item' && state.pages.some(p => p.siteId === m![1] && p.kind === 'item' && (p.parentId ?? '') === (b.parentId || ''))) return json({ error: 'this place already has an item page', code: 'item_page_exists', field: 'kind' }, 409);
        if (parent?.kind === 'item') return bad('an item page has no child pages', 'parentId', 'invalid_parent');
        if (kind === 'item' && owner) { const refused = itemErrors(owner, b.itemCollection); if (refused) return refused; }
        normalizePageChrome(b);
        if (b.header !== undefined || b.footer !== undefined) { const refused = chromeError(b, m[1], false); if (refused) return refused; }
        const created = page(nextId('p'), { siteId: m[1], parentId: b.parentId || null, slug, ...(b.header !== undefined ? { header: b.header } : {}), ...(b.footer !== undefined ? { footer: b.footer } : {}), path: pathOf(m[1], b.parentId || null, slug, kind), title: b.title, layout: b.layout ?? 'default', kind, itemCollection: kind === 'item' ? b.itemCollection : null, ...(b.document ? { document: b.document } : {}) });
        state.pages.push(created);
        return json(created, 201);
      }
    }
    if ((m = route.match(/^\/pages\/([^/]+)$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      if (!found) return gone();
      if (method === 'GET') return json(found);
      if (method === 'PUT') {
        if (b.revision === undefined) return json({ error: 'revision is required', code: 'required', field: 'revision' }, 400);
        if (b.revision !== found.revision) return json({ error: 'The page changed since you opened it', code: 'conflict', field: 'revision' }, 409);
        const kind = b.kind ?? found.kind;
        if (kind !== 'page' && kind !== 'item') return bad('kind must be one of: page, item', 'kind');
        const itemCollection = kind === 'item' ? (b.itemCollection !== undefined ? b.itemCollection : found.itemCollection) : null;
        if (kind !== found.kind || itemCollection !== found.itemCollection) {
          const owner = state.sites.find(x => x.id === found.siteId)!;
          if (kind === 'item') {
            if (found.id === owner.homePageId) return bad('the home page cannot be an item page', 'kind', 'home_page');
            if (state.pages.some(p => p.parentId === found.id)) return json({ error: 'a page with child pages cannot be an item page', code: 'has_children', field: 'kind' }, 409);
            if (found.kind !== 'item' && state.pages.some(p => p.siteId === found.siteId && p.kind === 'item' && p.id !== found.id && (p.parentId ?? '') === (found.parentId ?? ''))) return json({ error: 'this place already has an item page', code: 'item_page_exists', field: 'kind' }, 409);
            const refused = itemErrors(owner, itemCollection);
            if (refused) return refused;
          }
        }
        normalizePageChrome(b);
        if (b.header !== undefined || b.footer !== undefined) { const refused = chromeError(b, found.siteId, false); if (refused) return refused; }
        const { revision: _r, kind: _k, itemCollection: _ic, ...patch } = b;
        void _r; void _k; void _ic;
        Object.assign(found, patch, { kind, itemCollection, path: found.id === state.sites.find(x => x.id === found.siteId)?.homePageId ? found.path : pathOf(found.siteId, found.parentId, patch.slug ?? found.slug, kind) }, { revision: found.revision + 1, state: found.state === 'published' ? 'changed' : found.state, updatedAt: NOW });
        return json(found);
      }
      if (method === 'DELETE') {
        if (found.childCount > 0) return json({ error: 'has children', code: 'has_children' }, 409);
        if (found.state !== 'draft') return json({ error: 'published', code: 'published' }, 409);
        state.pages = state.pages.filter(p => p !== found);
        return empty();
      }
    }
    if ((m = route.match(/^\/pages\/([^/]+)\/move$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      if (!found) return gone();
      const owner = state.sites.find(x => x.id === found.siteId);
      const target = state.pages.find(p => p.id === b.parentId);
      if (found.id === owner?.homePageId) return bad('the home page cannot be moved', 'id', 'home_page');
      if (target && target.id === owner?.homePageId) return bad('the home page cannot have child pages', 'parentId', 'home_page');
      if (target?.kind === 'item') return bad('an item page has no child pages', 'parentId', 'invalid_parent');
      for (let up: typeof found | undefined = target; up; up = state.pages.find(p => p.id === up!.parentId)) if (up.id === found.id) return bad('a page cannot be moved into itself or its own descendants', 'parentId', 'invalid_parent');
      if (found.kind === 'item' && state.pages.some(p => p.siteId === found.siteId && p.kind === 'item' && p.id !== found.id && (p.parentId ?? '') === (b.parentId || ''))) return json({ error: 'this place already has an item page', code: 'item_page_exists', field: 'parentId' }, 409);
      Object.assign(found, { parentId: b.parentId || null, position: b.position ?? 0, path: pathOf(found.siteId, b.parentId || null, found.slug, found.kind) });
      return json(found);
    }
    if ((m = route.match(/^\/pages\/([^/]+)\/duplicate$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      if (!found) return gone();
      const copy = { ...found, id: nextId('p'), slug: `${found.slug}-2`, path: `${found.path}-2`, title: `${found.title} (copy)`, state: 'draft' as const, publishedAt: null, publishedRevision: null, revision: 1 };
      state.pages.push(copy);
      return json(copy, 201);
    }
    if ((m = route.match(/^\/pages\/([^/]+)\/revisions$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      const revs = found ? Array.from({ length: found.revision }, (_, i) => ({ revision: found.revision - i, createdAt: NOW, createdBy: 'admin' })) : [];
      return json(pageOf(revs, query));
    }
    if ((m = route.match(/^\/pages\/([^/]+)\/revisions\/(\d+)\/restore$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      return found ? json({ ...found, revision: found.revision + 1 }) : gone();
    }
    if ((m = route.match(/^\/pages\/([^/]+)\/revisions\/(\d+)$/))) {
      const found = state.pages.find(p => p.id === m![1]);
      return found ? json({ revision: Number(m[2]), createdAt: NOW, createdBy: 'admin', snapshot: { title: found.title, slug: found.slug, layout: found.layout, document: found.document, seo: found.seo, inSitemap: found.inSitemap } }) : gone();
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/bundle$/))) {
      if (b.draft) return json({ bundle: bundleOf(m[1], true) });
      return json({ bundle: bundleOf(m[1], false), stamp: 'stamp-1' });
    }
    const publishNow = (siteId: string, request: Record<string, any>, note: string, warnings: string[] = []): SiteVersion => {
      for (const id of request.publish ?? []) Object.assign(state.pages.find(p => p.id === id) ?? {}, { state: 'published', publishedAt: NOW });
      for (const id of request.unpublish ?? []) Object.assign(state.pages.find(p => p.id === id) ?? {}, { state: 'draft', publishedAt: null, publishedRevision: null });
      state.versions.forEach(v => (v.active = false));
      const created = version(nextId('v'), state.versions.length + 1, { siteId, active: true, note, warnings });
      state.versions.unshift(created);
      return created;
    };
    if ((m = route.match(/^\/sites\/([^/]+)\/publish$/))) {
      if (state.info.render !== 'server') return json({ error: 'This server cannot render', code: 'render_on_client' }, 409);
      return json(publishNow(m[1], b, b.note ?? '', cleanWarnings(options.publishWarnings ?? [])), 201);
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/versions$/))) {
      if (method === 'GET') return json(pageOf(state.versions.filter(v => v.siteId === m![1]), query));
      if (method === 'POST') {
        if (b.warnings !== undefined && b.warnings !== null && (!Array.isArray(b.warnings) || b.warnings.some((w: unknown) => typeof w !== 'string'))) return bad('warnings must be a list of texts', 'warnings', 'invalid_warnings');
        return json(publishNow(m[1], b, b.note ?? '', cleanWarnings(b.warnings ?? [])), 201);
      }
    }
    if ((m = route.match(/^\/versions\/([^/]+)\/activate$/))) {
      const found = state.versions.find(v => v.id === m![1]);
      if (!found) return gone();
      state.versions.forEach(v => (v.active = v === found));
      return json(found);
    }
    if ((m = route.match(/^\/versions\/([^/]+)\/export$/))) return new Response(new Blob(['zip']), { status: 200, headers: { 'Content-Type': 'application/zip' } });
    if ((m = route.match(/^\/versions\/([^/]+)$/))) {
      const found = state.versions.find(v => v.id === m![1]);
      if (!found) return gone();
      if (method === 'GET') return json(found);
      if (method === 'DELETE') {
        if (found.active) return json({ error: 'active', code: 'in_use' }, 409);
        state.versions = state.versions.filter(v => v !== found);
        return empty();
      }
    }
    for (const [key, list, make] of [
      ['menus', 'menus', (siteId: string) => ({ id: nextId('mn'), siteId, updatedAt: NOW })],
      ['forms', 'forms', (siteId: string) => ({ id: nextId('f'), siteId, updatedAt: NOW, submissionCount: 0, newCount: 0, publicFields: [] })],
      ['redirects', 'redirects', (siteId: string) => ({ id: nextId('r'), siteId, auto: false, createdAt: NOW })],
    ] as const) {
      const rows = state[list] as Array<{ id: string; siteId: string }>;
      if ((m = route.match(new RegExp(`^/sites/([^/]+)/${key}$`)))) {
        if (method === 'GET') return json(pageOf(rows.filter(r => r.siteId === m![1]), query));
        if (key === 'redirects' && method === 'POST' && state.redirects.some(r => r.siteId === m![1] && r.fromPath === b.fromPath)) return json({ error: 'there is a redirect from this path already', code: 'conflict', field: 'fromPath' }, 409);
        if (key === 'forms' && method === 'POST') { const refused = publicFieldsError(b, b.fields ?? []); if (refused) return refused; }
        if (method === 'POST') { const created = { ...make(m[1]), ...b }; rows.push(created); return json(created, 201); }
      }
      if ((m = route.match(new RegExp(`^/${key}/([^/]+)$`)))) {
        const found = rows.find(r => r.id === m![1]);
        if (!found) return gone();
        if (method === 'GET') return json(found);
        if ((method === 'PUT' || method === 'DELETE') && key === 'menus' && !has('site:design')) {
          // a menu of the site's header or footer, or shown by a menu block of a header or footer part, needs site:design as well
          const owner = state.sites.find(x => x.id === found.siteId);
          let shown = owner?.headerMenuId === found.id || owner?.footerMenuId === found.id;
          for (const p of state.parts.filter(x => x.siteId === found.siteId && (x.kind === 'header' || x.kind === 'footer'))) walk(p.document.blocks, b => { if (b.type === 'menu' && (b.settings as Record<string, unknown>)?.menu === found.id) shown = true; });
          if (shown) return refuse('site:design');
        }
        if (method === 'PUT' && key === 'forms') {
          const current = found as unknown as Form;
          const refused = publicFieldsError(b, b.fields ?? current.fields);
          if (refused) return refused;
          if (b.publicFields === undefined) b.publicFields = current.publicFields.filter(n => (b.fields ?? current.fields).some((f: { name: string }) => f.name === n));
        }
        if (method === 'PUT') { Object.assign(found, b); return json(found); }
        if (method === 'DELETE') {
          if (key === 'menus') {
            const owner = state.sites.find(s => s.id === found.siteId);
            const fields = (['headerMenuId', 'footerMenuId'] as const).filter(f => owner?.[f] === found.id);
            if (fields.length) return json({ error: 'the menu is in use by the site', code: 'in_use', usage: { pages: [], siteFields: fields } }, 409);
          }
          if (key === 'forms' && options.formUsage?.[found.id]?.pages.length) return json({ error: 'the form is used by a page', code: 'in_use', usage: options.formUsage[found.id] }, 409);
          (state as any)[list] = rows.filter(r => r !== found);
          return empty();
        }
      }
    }
    if ((m = route.match(/^\/forms\/([^/]+)\/submissions\/export$/))) return new Response(new Blob(['id,email\n']), { status: 200, headers: { 'Content-Type': 'text/csv' } });
    if ((m = route.match(/^\/forms\/([^/]+)\/submissions$/))) {
      const st = query.get('status');
      return json(pageOf(state.submissions.filter(s => s.formId === m![1] && (!st || s.status === st)), query));
    }
    if ((m = route.match(/^\/submissions\/([^/]+)\/values$/)) && method === 'PUT') {
      const found = state.submissions.find(s => s.id === m![1]);
      if (!found) return gone();
      Object.assign(found.data, b.values);
      return json(found);
    }
    if ((m = route.match(/^\/submissions\/([^/]+)$/))) {
      const found = state.submissions.find(s => s.id === m![1]);
      if (!found) return gone();
      if (method === 'PATCH') {
        if (b.status !== undefined && !['new', 'read', 'approved', 'rejected', 'spam', 'done'].includes(b.status)) return bad('status must be one of: new, read, approved, rejected, spam, done', 'status');
        Object.assign(found, b);
        return json(found);
      }
      if (method === 'DELETE') { state.submissions = state.submissions.filter(s => s !== found); return empty(); }
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/media$/))) {
      if (method === 'GET') {
        const q = query.get('q')?.toLowerCase();
        return json(pageOf(state.media.filter(x => x.siteId === m![1] && (!q || x.name.toLowerCase().includes(q) || x.alt.toLowerCase().includes(q))), query));
      }
      if (method === 'POST') {
        const mimeOf = (path: string) => (/\.pdf$/i.test(path) ? 'application/pdf' : /\.woff2$/i.test(path) ? 'font/woff2' : /\.mp4$/i.test(path) ? 'video/mp4' : 'image/png');
        const mine = state.media.filter(x => x.siteId === m![1]);
        if (options.filesUnavailable) return json({ error: 'The Files plugin is not available', code: 'files_unavailable' }, 503);
        if (!(init?.body instanceof FormData)) {
          // Link an existing file of Files: idempotent per (site, path)
          const path = String(b.path ?? '');
          const found = mine.find(x => x.path === path);
          if (found) {
            if (typeof b.alt === 'string' && b.alt) found.alt = b.alt;
            return json(found, 200);
          }
          if (options.linkRefusal?.[path]) return json({ error: 'refused', ...options.linkRefusal[path].body }, options.linkRefusal[path].status);
          const mime = mimeOf(path);
          if (mime.startsWith('image/') && !b.alt) return json({ error: 'alt is required for images', code: 'alt', field: 'alt' }, 400);
          const name = path.split('/').pop() ?? path;
          const linked = media(nextId('m'), { siteId: m[1], path, name, mime, etag: `etag-${name}`, alt: String(b.alt ?? '') });
          state.media.push(linked);
          return json(linked, 201);
        }
        if (options.noWritableRoot) return json({ error: 'no writable root', code: 'no_writable_root', field: 'mediaFolder' }, 409);
        const data = init.body;
        const file = data.get('file') as File;
        const folder = state.sites.find(x => x.id === m![1])?.mediaFolder || `/data/site-media/${m[1]}`;
        const created = media(nextId('m'), { siteId: m[1], path: `${folder}/${file.name}`, name: file.name, mime: file.type, size: file.size, alt: String(data.get('alt') ?? ''), width: data.get('width') ? Number(data.get('width')) : null, height: data.get('height') ? Number(data.get('height')) : null });
        state.media.push(created);
        return json(created, 201);
      }
    }
    if ((m = route.match(/^\/media\/([^/]+)\/usage$/))) return json(options.mediaUsage?.[m[1]] ?? { pages: [], siteFields: [] });
    if ((m = route.match(/^\/media\/([^/]+)$/))) {
      const found = state.media.find(x => x.id === m![1]);
      if (!found) return gone();
      if (method === 'PUT') { Object.assign(found, b); return json(found); }
      if (method === 'DELETE') {
        const used = options.mediaUsage?.[found.id];
        if (used && (used.pages.length || used.siteFields.length)) return json({ error: 'the file is in use', code: 'in_use', usage: used }, 409);
        state.media = state.media.filter(x => x !== found);
        return empty();
      }
    }
    return gone();
  };
  const server: FakeServer = (path, init) => handle(path, init);
  return { server, calls, state, flowState, bundleOf, templates, newBlock };
}
export type SiteServer = ReturnType<typeof siteServer>;
