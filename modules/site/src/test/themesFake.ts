import { json } from '@qodalis/console-kit/testing';
import type { StoreTheme, ThemeCheck, ThemeDetail, ThemeItem, ThemePreview } from '../themesApi';

type Answer = Response | undefined | Promise<Response | undefined>;

export const theme = (id: string, extra: Partial<ThemeItem> = {}): ThemeItem => ({
  id, name: `Theme ${id}`, version: '1.0.0', author: 'Qodalis Solutions', description: `The ${id} look`, source: 'upload', builtin: false, hasScripts: false, scriptsActive: false,
  cover: null, usedBy: 0, size: 2048, installedAt: '2026-12-30T10:00:00Z', ...extra,
});

const manifestOf = (t: ThemeItem, schemes: Array<{ id: string; name: string; primary: string; background: string }> = []): ThemeDetail['manifest'] =>
  ({
    api: 1, id: t.id, name: t.name, version: t.version, author: t.author, description: t.description, engine: '*',
    tokens: { colors: { background: '#ffffff', primary: '#0055ff' } },
    schemes: schemes.map(s => ({ id: s.id, name: s.name, tokens: { colors: { background: s.background, primary: s.primary } } })),
  }) as unknown as ThemeDetail['manifest'];

export const detail = (t: ThemeItem, extra: Partial<ThemeDetail> & { schemes?: Array<{ id: string; name: string; primary: string; background: string }> } = {}): ThemeDetail => {
  const { schemes = [], ...rest } = extra;
  return {
    ...t, license: 'MIT', homepage: null, demo: null, engine: '*',
    contents: { pages: 3, sections: 2, parts: 2, blocks: 1, schemes: schemes.map(s => ({ id: s.id, name: s.name })) },
    screenshots: [], pagesList: [{ id: 'home', title: 'Home', slug: '/' }, { id: 'pricing', title: 'Pricing', slug: 'pricing' }], sectionsList: [], manifest: { ...manifestOf(t, schemes), pages: ['home', 'pricing'] } as ThemeDetail['manifest'], files: [], sites: [], ...rest,
  };
};

export const previewOf = (extra: Partial<ThemePreview> = {}): ThemePreview => ({ html: '<!DOCTYPE html><html><head><title>x</title></head><body><h1>Preview</h1></body></html>', csp: "default-src 'none'", sandbox: '', scripts: 'none', notes: [], ...extra });

export const storeTheme = (name: string, extra: Partial<StoreTheme> = {}): StoreTheme => ({
  name, shortName: name.replace(/^@[^/]+\//, ''), title: `Store ${name}`, description: `The ${name} look`, publisher: { id: 'p1', name: 'Pixel Co', verified: true },
  latest: '1.0.0', version: '1.0.0', compatible: true, theme: { id: name, hasScripts: false, scriptsReviewed: false, colors: { primary: '#0055ff', background: '#ffffff' }, counts: { pages: 3, sections: 2, blocks: 1 } },
  installed: null, update: false, ...extra,
});

export interface ThemesFake {
  /** What `GET /themes/store` answers: the items, or a Response (e.g. 503 `store_unavailable`). */
  store?: StoreTheme[] | Response;
  /** What `POST /themes/store/install` answers (default: a theme of the asked package). */
  storeInstall?: Response;
  /** What `POST /themes/{id}/trust` answers (default: the theme with `trusted` as asked). */
  storeTrust?: Response;
  /** What `POST /themes/{id}/update` answers (default: `{ updated: false }`). */
  storeUpdate?: Response;
  themes: ThemeItem[];
  details?: Record<string, ThemeDetail>;
  /** What `POST /themes/check` answers. */
  check?: ThemeCheck;
  /** What the preview answers (default: a page without scripts). */
  preview?: ThemePreview | ((body: Record<string, unknown>) => ThemePreview | Response);
  /** What `DELETE /themes/{id}` answers (default 204). */
  remove?: Response;
  /** What `POST /themes/upload` answers (default: the installed theme). */
  upload?: Response;
}

/** The `override` of the fake site server for the theme routes: the list (paged, searched), the details, check, upload, delete, download, files and the preview. */
export function themesOverride(fake: ThemesFake) {
  return (method: string, route: string, body: unknown, query: URLSearchParams): Answer => {
    let m: RegExpMatchArray | null;
    if (route === '/themes' && method === 'GET') {
      const q = (query.get('q') ?? '').toLowerCase();
      const all = fake.themes.filter(t => !q || t.name.toLowerCase().includes(q) || t.id.includes(q));
      const size = Number(query.get('size') ?? 20);
      const page = Number(query.get('page') ?? 1);
      return json({ items: all.slice((page - 1) * size, page * size), total: all.length });
    }
    if (route === '/themes/store' && method === 'GET') {
      if (fake.store instanceof Response) return fake.store;
      const q = (query.get('q') ?? '').toLowerCase();
      const all = (fake.store ?? []).filter(x => !q || x.name.toLowerCase().includes(q) || (x.title ?? '').toLowerCase().includes(q));
      const size = Number(query.get('size') ?? 20);
      const page = Number(query.get('page') ?? 1);
      return json({ items: all.slice((page - 1) * size, page * size), total: all.length, page, size });
    }
    if (route === '/themes/store/install' && method === 'POST') return fake.storeInstall ?? json(theme((body as { name: string }).name.replace(/^@[^/]+\//, ''), { source: 'store', version: '1.0.0' }), 201);
    if ((m = route.match(/^\/themes\/([^/]+)\/trust$/)) && method === 'POST') return fake.storeTrust ?? json({ ...(fake.themes.find(t => t.id === m![1]) ?? theme(m![1])), trusted: (body as { trusted: boolean }).trusted });
    if ((m = route.match(/^\/themes\/([^/]+)\/update$/)) && method === 'POST') return fake.storeUpdate ?? json({ updated: false, version: '1.0.0' });
    if (route === '/themes/check' && method === 'POST') return json(fake.check ?? { ok: true, manifest: manifestOf(theme('uploaded')), errors: [], warnings: [] });
    if (route === '/themes/upload' && method === 'POST') return fake.upload ?? json(theme('uploaded'), 201);
    if ((m = route.match(/^\/themes\/([^/]+)\/download$/)) && method === 'GET') return new Response(new Blob(['zip']), { status: 200, headers: { 'Content-Type': 'application/zip' } });
    if ((m = route.match(/^\/themes\/([^/]+)\/files\//)) && method === 'GET') {
      // `Response.blob()` gives Node's own Blob, which jsdom's FileReader refuses (Node 22; a browser has one kind of Blob): answer with the page's Blob
      const res = new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } });
      return Object.assign(res, { blob: async () => new Blob(['png'], { type: 'image/png' }) });
    }
    if ((m = route.match(/^\/themes\/([^/]+)$/))) {
      const found = fake.themes.find(t => t.id === m![1]);
      if (!found) return json({ error: 'not found', code: 'not_found' }, 404);
      if (method === 'DELETE') return fake.remove ?? new Response(null, { status: 204 });
      return json(fake.details?.[found.id] ?? detail(found));
    }
    if (/^\/themes\/[^/]+\/preview$/.test(route) && method === 'POST') {
      const out = typeof fake.preview === 'function' ? fake.preview((body ?? {}) as Record<string, unknown>) : (fake.preview ?? previewOf());
      return out instanceof Response ? out : json(out);
    }
    if (/^\/sites\/[^/]+\/preview$/.test(route) && method === 'POST') {
      const out = typeof fake.preview === 'function' ? fake.preview((body ?? {}) as Record<string, unknown>) : (fake.preview ?? previewOf());
      return out instanceof Response ? out : json(out);
    }
    return undefined;
  };
}

/** What `POST /sites/{id}/theme/export` answers (default: a theme item with no notices). */
export const exported = (extra: Partial<ThemeItem> & { warnings?: string[] } = {}) => ({ ...theme('my-site'), name: 'My site', ...extra });
