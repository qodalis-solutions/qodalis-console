import { custom, httpUrl, integer, maxLength, pattern, required, type FormError, type FormRules, type Rule } from '@qodalis/console-kit';
import type {
  Article, ArticleInput, ArticleKind, ArticleStatus, ArticleSummary, BulkArticleAction, Category, CommentsMode, Source, SourceInput, Terms,
} from './api';

/** What the viewer may do (the plugin's permissions; `*` holders pass `hasPermission` for every one). */
export interface Abilities {
  write: boolean;
  publish: boolean;
  sources: boolean;
  moderate: boolean;
  admin: boolean;
}

export function abilities(hasPermission: (permission: string) => boolean): Abilities {
  return {
    write: hasPermission('content:write'),
    publish: hasPermission('content:publish'),
    sources: hasPermission('content:sources'),
    moderate: hasPermission('comments:moderate'),
    admin: hasPermission('content:admin'),
  };
}

/** The statuses the viewer may set: `published` and `scheduled` need `content:publish`. */
export function settableStatuses(can: Pick<Abilities, 'write' | 'publish'>, current?: ArticleStatus): ArticleStatus[] {
  const all: ArticleStatus[] = ['draft', 'scheduled', 'published', 'hidden', 'archived'];
  return all.filter(status => (status === 'published' || status === 'scheduled' ? can.publish : can.write) || status === current);
}

/** Bulk actions of the article list by permission: publish needs `content:publish`, delete `content:admin`. */
export function bulkArticleActions(can: Abilities): BulkArticleAction[] {
  const actions: BulkArticleAction[] = [];
  if (can.publish) actions.push('publish');
  if (can.write) actions.push('hide', 'archive', 'draft');
  if (can.admin) actions.push('delete');
  return actions;
}

/** ASCII-folded lowercase `[a-z0-9-]` slug as the servers make it from a title (a hint; the server decides). */
export function slugify(title: string): string {
  const folded = title.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd');
  return folded.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 200);
}

/** Comma, semicolon or newline separated values, trimmed, without empties or repeats (case-insensitive). */
export function parseList(text: string, lower = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const value = lower ? part.trim().toLowerCase() : part.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }
  return out;
}

/** Picked values as the server stores them: trimmed, without empties or repeats (case-insensitive); a name keeps its commas. */
export function cleanList(values: readonly string[], lower = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = lower ? raw.trim().toLowerCase() : raw.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }
  return out;
}

/** The editor's fields as the person edits them (authors, tags and categories picked; the rest text). */
export type ArticleForm = {
  kind: ArticleKind;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  sourceUrl: string;
  coverUrl: string;
  language: string;
  authors: string[];
  status: ArticleStatus;
  /** `datetime-local` value (the viewer's time zone). */
  publishAt: string;
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  ogImageUrl: string;
  /** Empty on a new article until the person picks one: the server's default applies. */
  commentsMode: CommentsMode | '';
  categories: string[];
  tags: string[];
  terms: TermRow[];
};

export interface TermRow {
  key: string;
  values: string;
}

export function newForm(commentsMode: CommentsMode | '' = ''): ArticleForm {
  return {
    kind: 'article', title: '', slug: '', excerpt: '', body: '', sourceUrl: '', coverUrl: '', language: '', authors: [], status: 'draft', publishAt: '',
    metaTitle: '', metaDescription: '', canonicalUrl: '', ogImageUrl: '', commentsMode, categories: [], tags: [], terms: [],
  };
}

export function termsToRows(terms: Terms | null | undefined): TermRow[] {
  return Object.entries(terms ?? {}).map(([key, values]) => ({ key, values: values.join(', ') }));
}

/** Rows to `{ key: [values] }`; rows without a key or values are dropped, a repeated key merges. */
export function rowsToTerms(rows: TermRow[]): Terms {
  const terms: Terms = {};
  for (const row of rows) {
    const key = row.key.trim().toLowerCase();
    const values = parseList(row.values);
    if (!key || values.length === 0) continue;
    terms[key] = parseList([...(terms[key] ?? []), ...values].join(','));
  }
  return terms;
}

/** An ISO UTC time as a `datetime-local` value in the viewer's time zone. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A `datetime-local` value (the viewer's time zone) as ISO UTC; null when empty or invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function formFromArticle(article: Article | (Partial<ArticleInput> & Record<string, unknown>)): ArticleForm {
  const a = article as Partial<Article>;
  const base = newForm(a.commentsMode ?? '');
  return {
    ...base,
    kind: a.kind ?? 'article',
    title: a.title ?? '',
    slug: a.slug ?? '',
    excerpt: a.excerpt ?? '',
    body: a.body ?? '',
    sourceUrl: a.sourceUrl ?? '',
    coverUrl: a.coverUrl ?? '',
    language: a.language ?? '',
    authors: [...(a.authors ?? [])],
    status: a.status ?? 'draft',
    publishAt: toLocalInput(a.publishAt),
    metaTitle: a.metaTitle ?? '',
    metaDescription: a.metaDescription ?? '',
    canonicalUrl: a.canonicalUrl ?? '',
    ogImageUrl: a.ogImageUrl ?? '',
    categories: a.categories ?? [],
    tags: [...(a.tags ?? [])],
    terms: termsToRows(a.terms),
  };
}

/** The text of a row that has values but no key (it would be dropped on save). */
export function termRowsRule<F>(message: FormError): Rule<TermRow[], F> {
  return custom<TermRow[], F>(rows => (rows.some(row => !row.key.trim() && row.values.trim()) ? message : null));
}

/**
 * The rules that stop an article save: a title, a slug of `[a-z0-9-]` when given, an http(s) address for a news link,
 * a publish time when scheduled, a key for every taxonomy row with values (the server validates again). `messages` are
 * the module's own texts, already translated.
 */
export function articleRules(messages: { slug: string; publishAt: string; terms: string }): FormRules<ArticleForm> {
  return {
    title: required(),
    slug: pattern(/^[a-z0-9-]{1,200}$/, messages.slug),
    sourceUrl: custom<string, ArticleForm>((value, form) => (form.kind === 'link' ? required<string, ArticleForm>()(value, form) || httpUrl<ArticleForm>()(value, form) : null)),
    publishAt: custom<string, ArticleForm>((value, form) => {
      if (form.status !== 'scheduled') return null;
      if (!value) return { key: 'formRequired' };
      return fromLocalInput(value) ? null : messages.publishAt;
    }),
    terms: termRowsRule(messages.terms),
  };
}

export function inputFromForm(form: ArticleForm, revision?: number): ArticleInput {
  const link = form.kind === 'link';
  const input: ArticleInput = {
    kind: form.kind,
    title: form.title.trim(),
    excerpt: form.excerpt.trim(),
    coverUrl: form.coverUrl.trim(),
    language: form.language.trim(),
    authors: cleanList(form.authors),
    status: form.status,
    publishAt: form.status === 'scheduled' ? fromLocalInput(form.publishAt) : null,
    metaTitle: form.metaTitle.trim(),
    metaDescription: form.metaDescription.trim(),
    canonicalUrl: form.canonicalUrl.trim(),
    ogImageUrl: form.ogImageUrl.trim(),
    categories: form.categories,
    tags: cleanList(form.tags, true),
    terms: rowsToTerms(form.terms),
  };
  if (form.commentsMode) input.commentsMode = form.commentsMode;
  if (form.slug.trim()) input.slug = form.slug.trim();
  if (link) input.sourceUrl = form.sourceUrl.trim();
  else input.body = form.body;
  if (revision !== undefined) input.revision = revision;
  return input;
}

/**
 * A 409 of a save is either a slug taken (`field: "slug"`, the edit is fine, the slug is not) or a stale revision
 * (someone saved after this edit started).
 */
export function conflictKind(error: unknown): 'slug' | 'stale' | null {
  const e = error as { status?: number; body?: { field?: string } } | null;
  if (!e || e.status !== 409) return null;
  return e.body?.field === 'slug' ? 'slug' : 'stale';
}

/** Whether the form differs from the article it started from (unsaved edits). */
export function isDirty(form: ArticleForm, original: ArticleForm): boolean {
  return JSON.stringify(form) !== JSON.stringify(original);
}

export interface CategoryNode {
  category: Category;
  depth: number;
}

/** The flat categories as a depth-first list (by position, then name); orphans and cycles are shown at the top. */
export function categoryTree(categories: readonly Category[]): CategoryNode[] {
  const ids = new Set(categories.map(c => c.id));
  const byParent = new Map<string | null, Category[]>();
  for (const c of categories) {
    const parent = c.parentId && ids.has(c.parentId) && c.parentId !== c.id ? c.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), c]);
  }
  const order = (list: Category[]) => [...list].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const out: CategoryNode[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const category of order(byParent.get(parent) ?? [])) {
      if (seen.has(category.id)) continue;
      seen.add(category.id);
      out.push({ category, depth });
      walk(category.id, depth + 1);
    }
  };
  walk(null, 0);
  // A cycle leaves categories unreachable from the top: list them too
  for (const c of categories) if (!seen.has(c.id)) out.push({ category: c, depth: 0 });
  return out;
}

/** Toggles an id in a list of ids (the category picker). */
export function toggleId(ids: readonly string[], id: string, on: boolean): string[] {
  const without = ids.filter(x => x !== id);
  return on ? [...without, id] : without;
}

export const STATUS_VARIANT: Record<ArticleStatus, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  draft: 'neutral', scheduled: 'info', published: 'success', hidden: 'warning', archived: 'neutral',
};

export function statusTone(article: Pick<ArticleSummary, 'status'>) {
  return STATUS_VARIANT[article.status] ?? 'neutral';
}

export type SourceForm = {
  id: string;
  name: string;
  feedUrl: string;
  enabled: boolean;
  requireApproval: boolean;
  summaryLength: string;
  allowImages: boolean;
  language: string;
  terms: TermRow[];
  categories: string[];
  intervalMinutes: string;
  /** One URL fragment per line. */
  excludeUrlPatterns: string;
  maxAgeDays: string;
  shortName: string;
  color: string;
  website: string;
  group: string;
};

export const SOURCE_GROUP_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
export const SOURCE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** The lines of a one-per-line textarea, trimmed, blanks dropped. */
export const parseLines = (text: string): string[] => text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

export function newSourceForm(): SourceForm {
  return { id: '', name: '', feedUrl: '', enabled: true, requireApproval: true, summaryLength: '300', allowImages: false, language: '', terms: [], categories: [], intervalMinutes: '60', excludeUrlPatterns: '', maxAgeDays: '', shortName: '', color: '', website: '', group: '' };
}

export function sourceFormFrom(source: Source): SourceForm {
  return {
    id: source.id,
    name: source.name,
    feedUrl: source.feedUrl,
    enabled: source.enabled,
    requireApproval: source.requireApproval,
    summaryLength: String(source.summaryLength),
    allowImages: source.allowImages,
    language: source.language ?? '',
    terms: termsToRows(source.terms),
    categories: source.categories ?? [],
    intervalMinutes: String(source.intervalMinutes),
    excludeUrlPatterns: (source.excludeUrlPatterns ?? []).join('\n'),
    maxAgeDays: source.maxAgeDays == null ? '' : String(source.maxAgeDays),
    shortName: source.shortName ?? '',
    color: source.color ?? '',
    website: source.website ?? '',
    group: source.group ?? '',
  };
}

/** The rules that stop saving a source: a name, an http(s) feed address, whole numbers of at least 1, a key for every taxonomy row with values. */
export function sourceRules(messages: { terms: string; patterns: string; color: string; group: string }): FormRules<SourceForm> {
  return {
    excludeUrlPatterns: custom<string, SourceForm>(text => {
      const lines = parseLines(text);
      return lines.length > 20 || lines.some(l => l.length > 200) ? messages.patterns : null;
    }),
    maxAgeDays: integer({ min: 1, max: 3650 }),
    shortName: maxLength(32),
    color: pattern(SOURCE_COLOR_PATTERN, messages.color),
    website: [maxLength(300), custom<string, SourceForm>((value, form) => (value.trim() ? httpUrl<SourceForm>()(value, form) : null))],
    group: pattern(SOURCE_GROUP_PATTERN, messages.group),
    name: required(),
    feedUrl: [required(), httpUrl()],
    intervalMinutes: [required(), integer({ min: 1 })],
    summaryLength: [required(), integer({ min: 1 })],
    terms: termRowsRule(messages.terms),
  };
}

export function sourceInputFrom(form: SourceForm, creating: boolean): SourceInput {
  const input: SourceInput = {
    name: form.name.trim(),
    feedUrl: form.feedUrl.trim(),
    enabled: form.enabled,
    requireApproval: form.requireApproval,
    summaryLength: Number(form.summaryLength),
    allowImages: form.allowImages,
    language: form.language.trim() || null,
    terms: rowsToTerms(form.terms),
    categories: form.categories,
    intervalMinutes: Number(form.intervalMinutes),
    excludeUrlPatterns: parseLines(form.excludeUrlPatterns),
    maxAgeDays: form.maxAgeDays.trim() ? Number(form.maxAgeDays) : null,
    shortName: form.shortName.trim() || null,
    color: form.color.trim() || null,
    website: form.website.trim() || null,
    group: form.group.trim() || null,
  };
  if (creating && form.id.trim()) input.id = form.id.trim();
  return input;
}
