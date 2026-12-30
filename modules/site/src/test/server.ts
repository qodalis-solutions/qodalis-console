/* eslint-disable @typescript-eslint/no-explicit-any */
import { json, type FakeServer } from '@qodalis/console-kit/testing';
import { catalog, defaultTheme, newBlock, templates, type BundlePage, type Catalog, type SiteBundle } from '@qodalis/site-engine';
import type { Form, Media, Menu, Page, PageSummary, Redirect, Site, SiteInfo, SiteVersion, Submission, Usage } from '../api';

export interface Call { method: string; path: string; body?: unknown }

export const NOW = '2026-12-30T10:00:00Z';

export const site = (id: string, extra: Partial<Site> = {}): Site => ({
  id, name: `Site ${id}`, pathPrefix: '', hosts: [], baseUrl: '', language: 'en', title: `Title ${id}`, description: '', logoMediaId: null, faviconMediaId: null,
  headerMenuId: null, footerMenuId: null, footerText: '', indexable: true, theme: defaultTheme, homePageId: `${id}-home`, activeVersionId: null, revision: 1,
  createdAt: NOW, updatedAt: NOW, pageCount: 1, url: '/', ...extra,
});

/** A page with a hero and a rich text block unless `document` is given. */
export const page = (id: string, extra: Partial<Page> = {}): Page => ({
  id, siteId: 's1', parentId: null, slug: id, path: `/${id}`, title: `Page ${id}`, position: 0, layout: 'default', state: 'draft', publishedAt: null, updatedAt: NOW, updatedBy: 'admin',
  childCount: 0, document: { version: 1, blocks: [{ id: `${id}-h`, type: 'hero', settings: { title: `Hero ${id}` } }, { id: `${id}-t`, type: 'richText', settings: { body: `Text ${id}` } }] },
  seo: { title: '', description: '', ogImageMediaId: null, canonicalUrl: '', noindex: false }, inSitemap: true, revision: 1, publishedRevision: null, createdAt: NOW, createdBy: 'admin', ...extra,
});

export const media = (id: string, extra: Partial<Media> = {}): Media => ({
  id, siteId: 's1', fileName: `${id}.png`, contentType: 'image/png', size: 2048, width: 640, height: 480, alt: `Alt ${id}`, url: `/api/qd/site/public/media/${id}/${id}.png`, createdAt: NOW, createdBy: 'admin', ...extra,
});

export const menu = (id: string, extra: Partial<Menu> = {}): Menu => ({ id, siteId: 's1', name: `Menu ${id}`, items: [{ label: 'Home', link: { type: 'url', url: '/' } }], updatedAt: NOW, ...extra });

export const form = (id: string, extra: Partial<Form> = {}): Form => ({
  id, siteId: 's1', name: `Form ${id}`, fields: [{ name: 'email', label: 'Email', type: 'email', required: true }], submitLabel: 'Send', successMessage: 'Thanks', errorMessage: 'Try again',
  consentLabel: null, notify: false, retentionDays: 0, updatedAt: NOW, submissionCount: 0, newCount: 0, ...extra,
});

export const submission = (id: string, extra: Partial<Submission> = {}): Submission => ({ id, formId: 'f1', createdAt: NOW, data: { email: `${id}@example.com` }, pagePath: '/', status: 'new', ...extra });

export const version = (id: string, number: number, extra: Partial<SiteVersion> = {}): SiteVersion => ({
  id, siteId: 's1', number, createdAt: NOW, createdBy: 'admin', engineVersion: '3.1.1', fileCount: 5, note: '', active: false, routes: [{ pageId: 'p1', path: '/' }], ...extra,
});

export const redirect = (id: string, extra: Partial<Redirect> = {}): Redirect => ({ id, siteId: 's1', fromPath: `/old-${id}`, toPath: `/new-${id}`, auto: false, createdAt: NOW, ...extra });

export const INFO_SERVER: SiteInfo = { engine: 1, engineVersion: '3.1.1', render: 'server', maxUploadBytes: 10 * 1024 * 1024, mediaTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'application/pdf'] };

export interface Options {
  sites?: Site[];
  pages?: Page[];
  media?: Media[];
  menus?: Menu[];
  forms?: Form[];
  submissions?: Submission[];
  versions?: SiteVersion[];
  redirects?: Redirect[];
  info?: Partial<SiteInfo>;
  /** Where a media file is used (`GET /media/{id}/usage`; deleting it answers 409 `in_use` with it). */
  mediaUsage?: Record<string, Usage>;
  /** Where a form is used by pages (deleting it answers 409 `in_use` with it). */
  formUsage?: Record<string, Usage>;
  /** Answers a request before the default routes: return a Response to take it over. */
  override?: (method: string, route: string, body: unknown, query: URLSearchParams) => Response | undefined | Promise<Response | undefined>;
}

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
  const state = {
    sites: options.sites ?? [site('s1', { homePageId: 'p1', pageCount: 3 })],
    pages: options.pages ?? [page('p1', { slug: '', path: '/', title: 'Home' }), page('p2', { path: '/about', slug: 'about', title: 'About' }), page('p3', { path: '/blog', slug: 'blog', title: 'Blog', state: 'published', publishedRevision: 1, publishedAt: NOW })],
    media: options.media ?? [media('m1'), media('m2')],
    menus: options.menus ?? [menu('mn1')],
    forms: options.forms ?? [form('f1')],
    submissions: options.submissions ?? [submission('x1'), submission('x2', { status: 'read' })],
    versions: options.versions ?? [version('v2', 2, { active: true }), version('v1', 1)],
    redirects: options.redirects ?? [redirect('r1')],
    info: { ...INFO_SERVER, ...options.info } as SiteInfo,
  };
  const calls: Call[] = [];
  let seq = 100;
  const nextId = (prefix: string) => `${prefix}${++seq}`;
  const bundleOf = (siteId: string, draft: boolean): SiteBundle => {
    const s = state.sites.find(x => x.id === siteId)!;
    const pages: BundlePage[] = state.pages.filter(p => p.siteId === siteId && (draft || p.state !== 'draft')).map(p => ({
      id: p.id, path: p.path, title: p.title, layout: p.layout, document: p.document, seo: p.seo, inSitemap: p.inSitemap, updatedAt: p.updatedAt,
    }));
    return {
      engine: 1,
      site: { id: s.id, name: s.name, language: s.language, baseUrl: s.baseUrl, basePath: s.pathPrefix, title: s.title, description: s.description, logoMediaId: s.logoMediaId, faviconMediaId: s.faviconMediaId,
        headerMenuId: s.headerMenuId, footerMenuId: s.footerMenuId, footerText: s.footerText, indexable: s.indexable, theme: s.theme, homePageId: s.homePageId },
      pages,
      menus: state.menus.filter(m => m.siteId === siteId).map(m => ({ id: m.id, items: m.items })),
      forms: state.forms.filter(f => f.siteId === siteId).map(f => ({ id: f.id, action: `/api/qd/site/public/forms/${f.id}`, fields: f.fields, submitLabel: f.submitLabel, successMessage: f.successMessage, errorMessage: f.errorMessage, consentLabel: f.consentLabel })),
      media: Object.fromEntries(state.media.filter(m => m.siteId === siteId).map(m => [m.id, { url: m.url, alt: m.alt, width: m.width, height: m.height, contentType: m.contentType }])),
    };
  };

  const handle = async (path: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    const [pathname, queryText = ''] = path.split('?');
    const query = new URLSearchParams(queryText);
    calls.push({ method, path, body });
    const route = pathname.replace('/api/v1/qd/site', '');
    const taken = await options.override?.(method, route, body, query);
    if (taken) return taken;
    const b = (body ?? {}) as Record<string, any>;
    const gone = () => json({ error: 'not found', code: 'not_found' }, 404);
    const empty = () => new Response(null, { status: 204 });
    let m: RegExpMatchArray | null;

    if (route === '/info') return json(state.info);
    if (route === '/catalog') return json(catalog satisfies Catalog);
    if (route === '/stats') return json({ sites: state.sites.length, pages: state.pages.length, newSubmissions: state.submissions.filter(s => s.status === 'new').length });
    if (route === '/sites' && method === 'GET') return json(pageOf(state.sites, query));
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
      if (method === 'PUT') { Object.assign(found, b, { revision: found.revision + 1 }); return json(found); }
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
        const parent = state.pages.find(p => p.id === b.parentId);
        if (state.pages.some(p => p.siteId === m![1] && (p.parentId ?? '') === (b.parentId || '') && p.slug === slug)) return json({ error: 'another page in this place has this slug', code: 'slug_taken', field: 'slug' }, 409);
        const created = page(nextId('p'), { siteId: m[1], parentId: b.parentId || null, slug, path: `${parent && parent.path !== '/' ? parent.path : ''}/${slug}`, title: b.title, layout: b.layout ?? 'default', ...(b.document ? { document: b.document } : {}) });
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
        const { revision: _r, ...patch } = b;
        void _r;
        Object.assign(found, patch, { revision: found.revision + 1, state: found.state === 'published' ? 'changed' : found.state, updatedAt: NOW });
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
      Object.assign(found, { parentId: b.parentId || null, position: b.position ?? 0 });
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
    const publishNow = (siteId: string, request: Record<string, any>, note: string): SiteVersion => {
      for (const id of request.publish ?? []) Object.assign(state.pages.find(p => p.id === id) ?? {}, { state: 'published', publishedAt: NOW });
      for (const id of request.unpublish ?? []) Object.assign(state.pages.find(p => p.id === id) ?? {}, { state: 'draft', publishedAt: null, publishedRevision: null });
      state.versions.forEach(v => (v.active = false));
      const created = version(nextId('v'), state.versions.length + 1, { siteId, active: true, note });
      state.versions.unshift(created);
      return created;
    };
    if ((m = route.match(/^\/sites\/([^/]+)\/publish$/))) {
      if (state.info.render !== 'server') return json({ error: 'This server cannot render', code: 'render_on_client' }, 409);
      return json(publishNow(m[1], b, b.note ?? ''), 201);
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/versions$/))) {
      if (method === 'GET') return json(pageOf(state.versions.filter(v => v.siteId === m![1]), query));
      if (method === 'POST') return json(publishNow(m[1], b, b.note ?? ''), 201);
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
      ['forms', 'forms', (siteId: string) => ({ id: nextId('f'), siteId, updatedAt: NOW, submissionCount: 0, newCount: 0 })],
      ['redirects', 'redirects', (siteId: string) => ({ id: nextId('r'), siteId, auto: false, createdAt: NOW })],
    ] as const) {
      const rows = state[list] as Array<{ id: string; siteId: string }>;
      if ((m = route.match(new RegExp(`^/sites/([^/]+)/${key}$`)))) {
        if (method === 'GET') return json(pageOf(rows.filter(r => r.siteId === m![1]), query));
        if (key === 'redirects' && method === 'POST' && state.redirects.some(r => r.siteId === m![1] && r.fromPath === b.fromPath)) return json({ error: 'there is a redirect from this path already', code: 'conflict', field: 'fromPath' }, 409);
        if (method === 'POST') { const created = { ...make(m[1]), ...b }; rows.push(created); return json(created, 201); }
      }
      if ((m = route.match(new RegExp(`^/${key}/([^/]+)$`)))) {
        const found = rows.find(r => r.id === m![1]);
        if (!found) return gone();
        if (method === 'GET') return json(found);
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
    if ((m = route.match(/^\/submissions\/([^/]+)$/))) {
      const found = state.submissions.find(s => s.id === m![1]);
      if (!found) return gone();
      if (method === 'PATCH') { Object.assign(found, b); return json(found); }
      if (method === 'DELETE') { state.submissions = state.submissions.filter(s => s !== found); return empty(); }
    }
    if ((m = route.match(/^\/sites\/([^/]+)\/media$/))) {
      if (method === 'GET') {
        const q = query.get('q')?.toLowerCase();
        return json(pageOf(state.media.filter(x => x.siteId === m![1] && (!q || x.fileName.toLowerCase().includes(q) || x.alt.toLowerCase().includes(q))), query));
      }
      if (method === 'POST') {
        const data = init?.body as FormData;
        const file = data.get('file') as File;
        const created = media(nextId('m'), { siteId: m[1], fileName: file.name, contentType: file.type, size: file.size, alt: String(data.get('alt') ?? ''), width: data.get('width') ? Number(data.get('width')) : null, height: data.get('height') ? Number(data.get('height')) : null });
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
  return { server, calls, state, bundleOf, templates, newBlock };
}
export type SiteServer = ReturnType<typeof siteServer>;
