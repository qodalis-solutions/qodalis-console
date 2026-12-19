import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { AdminComment, Article, Category, ContentSettings, Source } from '../api';

export const article = (id: string, extra: Partial<Article> = {}): Article => ({
  id, kind: 'article', slug: id, title: `Title ${id}`, excerpt: `Excerpt ${id}`, status: 'draft', language: 'en', publishedAt: null, publishAt: null,
  updatedAt: '2026-12-10T10:00:00Z', sourceId: null, sourceUrl: null, coverUrl: null, commentCount: 0, categories: [], tags: [], terms: {},
  body: `# Heading ${id}\n\nBody **bold**`, authors: ['Ana'], metaTitle: null, metaDescription: null, canonicalUrl: null, ogImageUrl: null,
  commentsMode: 'open', revision: 1, createdAt: '2026-12-01T10:00:00Z', createdBy: 'admin', updatedBy: 'admin', oldSlugs: [], ...extra,
});

export const CATEGORIES: Category[] = [
  { id: 'c1', parentId: null, slug: 'rates', name: 'Rates', position: 0, articleCount: 2 },
  { id: 'c2', parentId: 'c1', slug: 'ecb', name: 'ECB', position: 0, articleCount: 1 },
];

export const SOURCE: Source = {
  id: 'ecb', name: 'ECB news', feedUrl: 'https://ecb.example/rss', enabled: true, requireApproval: true, summaryLength: 300, allowImages: false,
  language: 'en', terms: { currencies: ['EUR'] }, categories: ['c1'], intervalMinutes: 60, excludeUrlPatterns: [], maxAgeDays: null, shortName: null, color: null, website: null, group: null, lastFetchedAt: '2026-12-13T08:00:00Z', lastError: null,
};

export const comment = (id: string, extra: Partial<AdminComment> = {}): AdminComment => ({
  id, articleId: 'a1', articleTitle: 'Title a1', parentId: null, authorUserId: null, authorName: `Guest ${id}`, authorEmail: null, body: `Comment ${id}`,
  status: 'pending', createdAt: '2026-12-12T10:00:00Z', editedAt: null, reportCount: 0, reports: [], ...extra,
});

export const SETTINGS: ContentSettings = {
  allowGuests: false, autoApproveUsers: false, wordFilter: ['casino'], maxLinks: 2, guestRateLimitPerHour: 5, editWindowMinutes: 15, reportThreshold: 3, defaultCommentsMode: 'open',
};

/** A page of `items` as the server answers it: `page` (1-based) and `size` (default 20, 1..100) of the query. */
export function pageOf<T>(items: T[], query: URLSearchParams): { items: T[]; total: number } {
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page') ?? 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
}

export interface Calls { method: string; path: string; body?: unknown }

export interface Options {
  articles?: Article[];
  comments?: AdminComment[];
  sources?: Source[];
  /** Answer to PUT /articles/{id}. */
  onPut?: (id: string, body: Record<string, unknown>) => Response;
  /** Answers a source save (PUT /sources/:id) instead of the default. */
  onSourcePut?: (id: string, body: Record<string, unknown>) => Response;
  fetchResult?: unknown;
  categories?: Category[];
  /** Taxonomies: each answers its first 100 values inline, the rest through `/taxonomies/:key/values` */
  taxonomies?: Record<string, string[]>;
  /** The values route filters by `q` (prefix first, then contains) like newer servers; default: ignores it */
  taxonomyFilters?: boolean;
  /** The taxonomy routes answer 403 */
  taxonomiesForbidden?: boolean;
  revisions?: { revision: number; createdAt: string | null; createdBy: string | null }[];
  /** The revision the server holds for a1 while the test runs (GET answers with it). */
  latest?: { revision: number };
  /** The users plugin's users (`GET /api/v1/qcli/users`; searched by `q`); default: no users plugin (404) */
  users?: { name: string; email: string }[];
}

/** An in-memory content plugin: the calls it got are in `calls`. */
export function contentServer(options: Options = {}) {
  const articles = options.articles ?? [article('a1', { status: 'published', revision: 3 }), article('a2', { kind: 'link', sourceUrl: 'https://x.example/story', sourceId: 'ecb', body: null })];
  const calls: Calls[] = [];
  const server: FakeServer = (path, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const [pathname, query = ''] = path.split('?');
    calls.push({ method, path, body });
    const route = pathname.replace('/api/v1/qcli/content', '');
    if (pathname === '/api/v1/qcli/users' && options.users) {
      const q = (new URLSearchParams(query).get('q') ?? '').toLowerCase();
      const found = options.users.filter(u => `${u.name} ${u.email}`.toLowerCase().includes(q));
      return json({ items: found, total: found.length });
    }
    if (route === '/stats') return json({ articles: { draft: 1, published: 1 }, pendingComments: (options.comments ?? []).filter(c => c.status === 'pending').length, sources: 1, lastImport: null });
    const taxonomies = options.taxonomies ?? { countries: ['MD', 'RO', 'DE'] };
    if (options.taxonomiesForbidden && route.startsWith('/taxonomies')) return json({ error: 'forbidden' }, 403);
    if (route === '/taxonomies') {
      const all = Object.entries(taxonomies).map(([key, values]) => ({ key, valueCount: values.length, values: values.slice(0, 100).map(value => ({ value, count: 1 })) }));
      return json(pageOf(all, new URLSearchParams(query)));
    }
    const taxValues = /^\/taxonomies\/([^/]+)\/values$/.exec(route);
    if (taxValues) {
      let values = taxonomies[decodeURIComponent(taxValues[1])];
      const q = new URLSearchParams(query).get('q')?.toLowerCase();
      if (values && options.taxonomyFilters && q) values = [...values.filter(v => v.toLowerCase().startsWith(q)), ...values.filter(v => !v.toLowerCase().startsWith(q) && v.toLowerCase().includes(q))];
      return values ? json({ key: taxValues[1], ...pageOf(values.map(value => ({ value, count: 1 })), new URLSearchParams(query)) }) : json({ error: 'taxonomy not found' }, 404);
    }
    if (route === '/categories') return json(pageOf(options.categories ?? CATEGORIES, new URLSearchParams(query)));
    if (route === '/sources' && method === 'GET') return json(pageOf(options.sources ?? [SOURCE], new URLSearchParams(query)));
    if (route === '/sources' && method === 'POST') return json({ ...SOURCE, ...body, id: body.id ?? 'new' }, 201);
    if (/^\/sources\/[^/]+\/fetch$/.test(route)) return json(options.fetchResult ?? { fetched: 12, added: 3, skipped: 9 });
    if (/^\/sources\/[^/]+$/.test(route) && method === 'PUT') return options.onSourcePut ? options.onSourcePut(route.split('/')[2], body) : json({ ...SOURCE, ...body });
    if (/^\/sources\/[^/]+$/.test(route) && method === 'DELETE') return new Response(null, { status: 204 });
    if (route === '/articles' && method === 'GET') {
      const params = new URLSearchParams(query);
      const status = params.get('status');
      return json(pageOf(articles.filter(a => !status || a.status === status), params));
    }
    if (route === '/articles' && method === 'POST') return json(article('new1', { ...body, categories: body.categories ?? [] }), 201);
    if (route === '/articles/bulk') return json({ updated: body.ids.length });
    const one = route.match(/^\/articles\/([^/]+)$/);
    if (one && method === 'GET') {
      const found = articles.find(a => a.id === one[1]);
      return found ? json(options.latest && found.id === 'a1' ? { ...found, revision: options.latest.revision } : found) : json({ error: 'not found' }, 404);
    }
    if (one && method === 'PUT') return options.onPut ? options.onPut(one[1], body) : json({ ...articles.find(a => a.id === one[1]), ...body, revision: (body.revision ?? 1) + 1 });
    if (one && method === 'DELETE') return new Response(null, { status: 204 });
    if (/^\/articles\/[^/]+\/revisions$/.test(route)) return json(pageOf(options.revisions ?? [{ revision: 3, createdAt: '2026-12-10T10:00:00Z', createdBy: 'admin' }, { revision: 2, createdAt: '2026-12-09T10:00:00Z', createdBy: 'ana' }, { revision: 1, createdAt: '2026-12-08T10:00:00Z', createdBy: 'ana' }], new URLSearchParams(query)));
    const rev = route.match(/^\/articles\/[^/]+\/revisions\/(\d+)$/);
    if (rev) return json({ revision: Number(rev[1]), snapshot: { title: `Old title ${rev[1]}`, body: 'Old **body**' } });
    if (/\/restore$/.test(route)) return json(article('a1', { revision: 4 }));
    if (route === '/comments' && method === 'GET') {
      const status = new URLSearchParams(query).get('status');
      const sorted = new URLSearchParams(query).get('sort') === 'reported' ? [...(options.comments ?? [])].sort((a, b) => b.reportCount - a.reportCount || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')) : (options.comments ?? []);
      return json(pageOf(sorted.filter(c => !status || c.status === status), new URLSearchParams(query)));
    }
    if (route === '/comments/bulk') return json({ updated: body.ids.length });
    if (route === '/settings' && method === 'GET') return json(SETTINGS);
    if (route === '/settings' && method === 'PUT') return json(body);
    return json({ error: 'not found' }, 404);
  };
  return { server, calls };
}
