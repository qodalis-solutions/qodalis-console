import { fetchAllPages, type ExtensionApi } from '@qodalis/console-kit';

/**
 * The content plugin's admin API (`/api/v1/qcli/content`, contract: web-cli docs/superpowers/specs/2026-12-14-content-plugin-design.md,
 * section "Admin API"). Times are ISO 8601 UTC or null; JSON is camelCase on the three servers.
 */
export const API = '/api/v1/qcli/content';

export const enc = encodeURIComponent;

export const ARTICLE_STATUSES = ['draft', 'scheduled', 'published', 'hidden', 'archived'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];
export const ARTICLE_KINDS = ['article', 'link'] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];
export const COMMENTS_MODES = ['open', 'closed', 'hidden'] as const;
export type CommentsMode = (typeof COMMENTS_MODES)[number];
export const COMMENT_STATUSES = ['pending', 'approved', 'spam', 'deleted'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export type Terms = Record<string, string[]>;

export interface ArticleSource {
  id: string;
  name: string;
  shortName: string | null;
  color: string | null;
  website: string | null;
}

export interface ArticleSummary {
  id: string;
  kind: ArticleKind;
  slug: string;
  title: string;
  excerpt: string | null;
  status: ArticleStatus;
  language: string | null;
  publishedAt: string | null;
  publishAt: string | null;
  updatedAt: string | null;
  sourceId: string | null;
  /** The importing source's display data, null for articles without one (or a deleted source). */
  source?: ArticleSource | null;
  sourceUrl: string | null;
  coverUrl: string | null;
  commentCount: number;
  /** Category ids. */
  categories: string[];
  tags: string[];
  terms: Terms;
}

export interface Article extends ArticleSummary {
  body: string | null;
  authors: string[];
  metaTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  ogImageUrl: string | null;
  commentsMode: CommentsMode;
  revision: number;
  createdAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  oldSlugs: string[];
  redirectedFrom?: string;
}

/** The body of POST /articles and PUT /articles/{id}; `revision` is the one the edit started from (409 when stale). */
export interface ArticleInput {
  kind: ArticleKind;
  title: string;
  slug?: string;
  excerpt?: string;
  body?: string;
  sourceUrl?: string;
  coverUrl?: string;
  language?: string;
  authors?: string[];
  status?: ArticleStatus;
  publishAt?: string | null;
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  ogImageUrl?: string;
  commentsMode?: CommentsMode;
  categories?: string[];
  tags?: string[];
  terms?: Terms;
  revision?: number;
}

export interface Category {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  position: number;
  articleCount: number;
}

export interface RevisionInfo {
  revision: number;
  createdAt: string | null;
  createdBy: string | null;
}

export interface RevisionSnapshot {
  revision: number;
  snapshot: Partial<ArticleInput> & Record<string, unknown>;
}

export interface Source {
  id: string;
  name: string;
  feedUrl: string;
  enabled: boolean;
  requireApproval: boolean;
  summaryLength: number;
  allowImages: boolean;
  language: string | null;
  terms: Terms;
  /** Category ids. */
  categories: string[];
  intervalMinutes: number;
  /** Items whose link contains any entry (case-insensitive) are skipped. */
  excludeUrlPatterns: string[];
  /** Items older than this many days are skipped; null = no limit. */
  maxAgeDays: number | null;
  shortName: string | null;
  /** `#rrggbb`. */
  color: string | null;
  website: string | null;
  /** Sources with the same group are language variants of one publication. */
  group: string | null;
  lastFetchedAt: string | null;
  lastError: string | null;
}

export interface FetchResult {
  fetched: number;
  added: number;
  skipped: number;
  error?: string;
}

export interface CommentReport {
  reason: string;
  createdAt: string | null;
}

export interface AdminComment {
  id: string;
  articleId: string;
  articleTitle: string | null;
  parentId: string | null;
  authorUserId: string | null;
  authorName: string;
  authorEmail: string | null;
  body: string;
  status: CommentStatus;
  createdAt: string | null;
  editedAt: string | null;
  reportCount: number;
  reports: CommentReport[];
}

export interface ContentSettings {
  allowGuests: boolean;
  autoApproveUsers: boolean;
  wordFilter: string[];
  maxLinks: number;
  guestRateLimitPerHour: number;
  editWindowMinutes: number;
  reportThreshold: number;
  defaultCommentsMode: CommentsMode;
}

export interface ContentStats {
  articles: Partial<Record<ArticleStatus, number>>;
  pendingComments: number;
  sources: number;
  lastImport: string | null;
}

export interface ArticleQuery {
  status?: string;
  kind?: string;
  language?: string;
  category?: string;
  tag?: string;
  source?: string;
  q?: string;
  /** `taxonomy.<key>=<value>` filters. */
  taxonomy?: Terms;
  page?: number;
  size?: number;
  sort?: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export type BulkArticleAction = 'publish' | 'hide' | 'archive' | 'draft' | 'delete';
export type BulkCommentAction = 'approve' | 'spam' | 'delete' | 'pending';

/** The query string of the article list: empty values are left out, taxonomies become `taxonomy.<key>=<value>`. */
export function articleQueryString(query: ArticleQuery): string {
  const params = new URLSearchParams();
  for (const key of ['status', 'kind', 'language', 'category', 'tag', 'source', 'q', 'sort'] as const) {
    const value = query[key]?.trim();
    if (value) params.set(key, value);
  }
  for (const [key, values] of Object.entries(query.taxonomy ?? {})) {
    for (const value of values) if (value) params.append(`taxonomy.${key}`, value);
  }
  if (query.page) params.set('page', String(query.page));
  if (query.size) params.set('size', String(query.size));
  return params.toString();
}

const qs = (query: string) => (query ? `?${query}` : '');

export const getStats = (api: ExtensionApi) => api.get<ContentStats>(`${API}/stats`);

export const getArticles = (api: ExtensionApi, query: ArticleQuery) => api.get<Paged<ArticleSummary>>(`${API}/articles${qs(articleQueryString(query))}`);
export const getArticle = (api: ExtensionApi, id: string) => api.get<Article>(`${API}/articles/${enc(id)}`);
export const createArticle = (api: ExtensionApi, input: ArticleInput) => api.post<Article>(`${API}/articles`, input);
export const updateArticle = (api: ExtensionApi, id: string, input: ArticleInput) => api.put<Article>(`${API}/articles/${enc(id)}`, input);
export const deleteArticle = (api: ExtensionApi, id: string) => api.del<void>(`${API}/articles/${enc(id)}`);
export const bulkArticles = (api: ExtensionApi, ids: string[], action: BulkArticleAction) =>
  api.post<{ updated: number }>(`${API}/articles/bulk`, { ids, action });

export interface PageQuery {
  page?: number;
  size?: number;
  /** Text filter, for the endpoints that have one (taxonomy values: prefix matches first, then contains) */
  q?: string;
}
const pageQs = (q: PageQuery = {}) => {
  const params = new URLSearchParams();
  if (q.page) params.set('page', String(q.page));
  if (q.size) params.set('size', String(q.size));
  if (q.q) params.set('q', q.q);
  return params.size ? `?${params}` : '';
};

export const getRevisions = (api: ExtensionApi, id: string, query?: PageQuery) => api.get<Paged<RevisionInfo>>(`${API}/articles/${enc(id)}/revisions${pageQs(query)}`);
export const getRevision = (api: ExtensionApi, id: string, revision: number) =>
  api.get<RevisionSnapshot>(`${API}/articles/${enc(id)}/revisions/${revision}`);
export const restoreRevision = (api: ExtensionApi, id: string, revision: number) =>
  api.post<Article>(`${API}/articles/${enc(id)}/revisions/${revision}/restore`);

export const getCategories = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<Category>>(`${API}/categories${pageQs(query)}`);
export const getAllCategories = (api: ExtensionApi) => fetchAllPages(q => getCategories(api, q));
export interface TaxonomySummary {
  key: string;
  valueCount: number;
  /** The first 100 values; `getTaxonomyValues` pages through all of them. */
  values: { value: string; count: number }[];
}
export const getTaxonomies = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<TaxonomySummary>>(`${API}/taxonomies${pageQs(query)}`);
export const getAllTaxonomies = (api: ExtensionApi) => fetchAllPages(q => getTaxonomies(api, q));
export const getTaxonomyValues = (api: ExtensionApi, key: string, query?: PageQuery) =>
  api.get<Paged<{ value: string; count: number }> & { key: string }>(`${API}/taxonomies/${enc(key)}/values${pageQs(query)}`);
/** Every value of one taxonomy (pages of 100, at most 20 pages), for the suggestions of the editor. */
export const getAllTaxonomyValues = (api: ExtensionApi, key: string) => fetchAllPages(q => getTaxonomyValues(api, key, q), 20);

export const getSources = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<Source>>(`${API}/sources${pageQs(query)}`);
export const getAllSources = (api: ExtensionApi) => fetchAllPages(q => getSources(api, q));
/** A source as sent: `id` only when the person gave one (the server makes it otherwise). */
export type SourceInput = Omit<Source, 'id' | 'lastFetchedAt' | 'lastError'> & { id?: string };
export const createSource = (api: ExtensionApi, input: SourceInput) => api.post<Source>(`${API}/sources`, input);
export const updateSource = (api: ExtensionApi, id: string, input: SourceInput) => api.put<Source>(`${API}/sources/${enc(id)}`, input);
export const deleteSource = (api: ExtensionApi, id: string) => api.del<void>(`${API}/sources/${enc(id)}`);
export const fetchSource = (api: ExtensionApi, id: string) => api.post<FetchResult>(`${API}/sources/${enc(id)}/fetch`);

export const getComments = (api: ExtensionApi, query: { status?: string; articleId?: string; sort?: 'reported' | 'newest'; page?: number; size?: number }) => {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.articleId) params.set('articleId', query.articleId);
  if (query.sort) params.set('sort', query.sort);
  if (query.page) params.set('page', String(query.page));
  if (query.size) params.set('size', String(query.size));
  return api.get<Paged<AdminComment>>(`${API}/comments${qs(params.toString())}`);
};
export const bulkComments = (api: ExtensionApi, ids: string[], action: BulkCommentAction) =>
  api.post<{ updated: number }>(`${API}/comments/bulk`, { ids, action });

export const getSettings = (api: ExtensionApi) => api.get<ContentSettings>(`${API}/settings`);
export const saveSettings = (api: ExtensionApi, settings: ContentSettings) => api.put<ContentSettings>(`${API}/settings`, settings);
