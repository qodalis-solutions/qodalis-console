import { ApiError, createApi } from '../extension/defineExtension';
import { responseErrorText } from '../components/errorText';
import { pageOrSlice } from '../extension/localPage';
import type { FsConflict, FsEntry, FsItemResult, FsListQuery, FsPage, FsRoot, FsUsage, FsFetch, FsUpload } from './types';

/** The filesystem API of the server, the same on the three servers. */
export const FS_API = '/api/qd/fs';

const enc = encodeURIComponent;

/** The server's refusal of a request as an {@link ApiError}: its status, message and parsed body (`{ error, code, etag, usages }`). */
export async function failure(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // not JSON: an HTML or text page
  }
  // A batch answer (`{ results: [{ error, code }] }`, as move, copy, rm and upload give) is the failure of its first item
  const first = batchOf(body)?.[0];
  if (first && (first.error || first.code)) return new ApiError(res.status, first.error ?? first.code ?? res.statusText, normalizeItem(first));
  return new ApiError(res.status, responseErrorText(res.status, res.statusText, text), body);
}

/** The items of a batch answer: `results` (the contract), `items` (older answers) or a bare list. */
function batchOf(body: unknown): FsItemResult[] | undefined {
  if (Array.isArray(body)) return body as FsItemResult[];
  const found = (body as { results?: unknown; items?: unknown } | undefined) ?? {};
  if (Array.isArray(found.results)) return found.results as FsItemResult[];
  if (Array.isArray(found.items)) return found.items as FsItemResult[];
  return undefined;
}

/** An `in_use` item carries `usages: [{ path, usages: [...] }]` (the used files): flattened to one list, each usage with its file's `path`. */
function normalizeItem(item: FsItemResult): FsItemResult {
  const usages = item.usages as unknown as Array<FsUsage & { usages?: FsUsage[] }> | undefined;
  if (!usages?.some(u => Array.isArray(u.usages))) return item;
  return { ...item, usages: usages.flatMap(group => (Array.isArray(group.usages) ? group.usages.map(u => ({ ...u, path: group.path })) : [group])) };
}

/** The stable `code` of a refusal (`conflict`, `exists`, `in_use`, `too_large`, `not_text`, `invalid_name`, …), when the server gave one. */
export function errorCode(error: unknown): string | undefined {
  const body = (error as { body?: { code?: unknown } } | null)?.body;
  return typeof body?.code === 'string' ? body.code : undefined;
}

/** The `ETag` response header without its quotes (and without a weak marker). */
export function etagOf(res: Response): string {
  return (res.headers.get('ETag') ?? '').replace(/^W\//, '').replace(/^"|"$/g, '');
}

/** `/a/b/` and `\a\b` → `/a/b`; the root stays `/`. */
export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const trimmed = slashed.length > 1 ? slashed.replace(/\/+$/, '') : slashed;
  return trimmed || '/';
}

/** A file's path in a folder: `/` + name at the root, `<folder>/<name>` elsewhere. */
export function pathIn(folder: string, name: string): string {
  return `${folder.replace(/\/+$/, '')}/${name}`;
}

/** The folder holding `path` (`/` for entries of the root). */
export function parentOf(path: string): string {
  const normalized = normalizePath(path);
  const slash = normalized.lastIndexOf('/');
  return slash <= 0 ? '/' : normalized.slice(0, slash);
}

export function baseName(path: string): string {
  const normalized = normalizePath(path);
  return normalized.slice(normalized.lastIndexOf('/') + 1) || '/';
}

/** The server's name rules for rename, new folders, uploads and writes (1–255 characters, no `/` `\`, NUL or control characters, not `.` or `..`, no leading or trailing space, no trailing dot). */
export function validName(name: string): boolean {
  if (name.length === 0 || [...name].length > 255) return false;
  if (name === '.' || name === '..') return false;
  if (/[/\\]/.test(name) || [...name].some(ch => { const c = ch.codePointAt(0)!; return c < 32 || (c >= 127 && c <= 159); })) return false;
  if (name !== name.trim() || name.endsWith('.')) return false;
  return true;
}

export async function listRoots(fetch: FsFetch): Promise<FsRoot[]> {
  const api = createApi(fetch);
  try {
    const answer = await api.get<{ items?: FsRoot[] } | FsRoot[]>(`${FS_API}/roots`);
    const items = Array.isArray(answer) ? answer : answer?.items;
    if (items?.length) return items;
  } catch (error) {
    // A server without `/roots` has one root, the top of its storage; any other failure is the caller's
    if (!(error instanceof ApiError && (error.status === 404 || error.status === 405))) throw error;
  }
  return [{ path: '/', name: '/', writable: true }];
}

type RawEntry = Omit<FsEntry, 'path'> & { path?: string };

function withPath(folder: string, entry: RawEntry): FsEntry {
  return { ...entry, path: entry.path ?? pathIn(folder, entry.name) };
}

/** Orders as the server does: directories first for every sort. */
function orderEntries(rows: RawEntry[], sort: string, dir: 'asc' | 'desc'): RawEntry[] {
  const sign = dir === 'desc' ? -1 : 1;
  const key = (e: RawEntry): string | number => {
    if (sort === 'size') return e.size;
    if (sort === 'modified') return Date.parse(e.modified) || 0;
    if (sort === 'type') return `${(e.name.split('.').pop() ?? '').toLowerCase()}\u0000${e.name.toLowerCase()}`;
    return e.name.toLowerCase();
  };
  return [...rows].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    const ka = key(a);
    const kb = key(b);
    return (ka < kb ? -1 : ka > kb ? 1 : 0) * sign;
  });
}

/**
 * One page of a folder with the filters of `GET /ls`. A server that does not page yet answers `{ entries }` (or a bare
 * array) for the whole folder: it is filtered, ordered and cut to the page here (the `kind` filter is left to the server).
 */
export async function listDir(fetch: FsFetch, path: string, query: FsListQuery): Promise<FsPage> {
  const api = createApi(fetch);
  const q = query.q?.trim() ?? '';
  const params = new URLSearchParams({ path, page: String(query.page), size: String(query.size) });
  if (q) params.set('q', q);
  if (query.sort) params.set('sort', query.sort);
  if (query.dir) params.set('dir', query.dir);
  if (query.kind && query.kind !== 'all') params.set('kind', query.kind);
  if (query.hidden) params.set('hidden', '1');
  const res = await api.get<RawEntry[] | { entries?: RawEntry[]; items?: unknown; total?: unknown }>(`${FS_API}/ls?${params}`);
  const paged = res && !Array.isArray(res) && Array.isArray(res.items) && typeof res.total === 'number';
  if (paged) {
    const answer = pageOrSlice<RawEntry>(res, query.page, query.size);
    return { items: answer.items.map(e => withPath(path, e)), total: answer.total };
  }
  const needle = q.toLowerCase();
  const all = (Array.isArray(res) ? res : res?.entries ?? []) as RawEntry[];
  const rows = orderEntries(
    all.filter(e => (query.hidden || !e.name.startsWith('.')) && (!needle || e.name.toLowerCase().includes(needle))
      && (query.kind !== 'file' || e.type === 'file')),
    query.sort ?? 'name', query.dir ?? 'asc',
  );
  const answer = pageOrSlice<RawEntry>(rows, query.page, query.size);
  return { items: answer.items.map(e => withPath(path, e)), total: answer.total };
}

/** `GET /search`: a recursive name match under `path`. */
export async function searchFiles(fetch: FsFetch, path: string, q: string, page: number, size: number): Promise<FsPage> {
  const api = createApi(fetch);
  const answer = await api.get<{ items: RawEntry[]; total: number; truncated?: boolean }>(
    `${FS_API}/search?path=${enc(path)}&q=${enc(q)}&page=${page}&size=${size}`,
  );
  return { items: (answer.items ?? []).map(e => withPath(parentOf(e.path ?? path), e)), total: answer.total ?? 0, truncated: !!answer.truncated };
}

export async function statEntry(fetch: FsFetch, path: string): Promise<FsEntry> {
  const api = createApi(fetch);
  return withPath(parentOf(path), await api.get<RawEntry>(`${FS_API}/stat?path=${enc(path)}`));
}

/** `GET /cat`: the text and its `ETag`. 413 `too_large` and 415 `not_text` are thrown as {@link ApiError}s with their `code`. */
export async function readText(fetch: FsFetch, path: string, signal?: AbortSignal): Promise<{ content: string; etag: string }> {
  const res = await fetch(`${FS_API}/cat?path=${enc(path)}`, { signal });
  if (!res.ok) throw await failure(res);
  const text = await res.text();
  let content = text;
  if ((res.headers.get('Content-Type') ?? '').includes('json')) {
    try {
      const parsed = JSON.parse(text) as string | { content?: string };
      content = typeof parsed === 'string' ? parsed : parsed?.content ?? '';
    } catch {
      content = text;
    }
  }
  return { content, etag: etagOf(res) };
}

/**
 * `PUT /write` with a precondition: `ifMatch` replaces only the version with this etag (412 `conflict` otherwise, the body
 * carrying the current `etag`), `ifNoneMatch` creates only when the path is free (409 `exists`).
 */
export async function writeText(
  fetch: FsFetch, path: string, content: string, condition: { ifMatch?: string; ifNoneMatch?: boolean },
): Promise<{ etag: string; size: number; modified: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (condition.ifMatch !== undefined) headers['If-Match'] = `"${condition.ifMatch}"`;
  else if (condition.ifNoneMatch) headers['If-None-Match'] = '*';
  const res = await fetch(`${FS_API}/write?path=${enc(path)}`, { method: 'PUT', headers, body: JSON.stringify({ content }) });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as { etag: string; size: number; modified: string };
}

export function createDir(fetch: FsFetch, path: string): Promise<void> {
  return createApi(fetch).post<void>(`${FS_API}/mkdir`, { path });
}

export function renameEntry(fetch: FsFetch, path: string, name: string): Promise<{ path: string }> {
  return createApi(fetch).post<{ path: string }>(`${FS_API}/rename`, { path, name });
}

/** `POST /move` and `POST /copy`: a result per item (a refused item is in its result, whatever the HTTP status of the answer). */
export async function transfer(fetch: FsFetch, action: 'move' | 'copy', from: string[], to: string, overwrite = false): Promise<FsItemResult[]> {
  const res = await fetch(`${FS_API}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, ...(overwrite ? { overwrite: true } : {}) }),
  });
  return itemResults(res, from);
}

/** The per-item results of an answer (`{ results }`); an answer without them that failed is thrown. */
async function itemResults(res: Response, paths: string[]): Promise<FsItemResult[]> {
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  const items = batchOf(parsed);
  if (items) return items.map(normalizeItem);
  if (!res.ok) throw new ApiError(res.status, responseErrorText(res.status, res.statusText, text), parsed);
  return paths.map(from => ({ from }));
}

/**
 * `POST /rm` for several paths with a result each. A used file (or a folder with one inside) without `force` is answered with
 * `code: 'in_use'` and its `usages` in that item's result.
 */
export async function removeEntries(fetch: FsFetch, paths: string[], options: { recursive?: boolean; force?: boolean } = {}): Promise<FsItemResult[]> {
  const res = await fetch(`${FS_API}/rm`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths, ...options }),
  });
  return itemResults(res, paths);
}

/** `POST /usage`: where each path is used. */
export async function fileUsage(fetch: FsFetch, paths: string[]): Promise<Map<string, FsUsage[]>> {
  const answer = await createApi(fetch).post<{ items?: Array<{ path: string; usages: FsUsage[] }> }>(`${FS_API}/usage`, { paths });
  return new Map((answer?.items ?? []).map(item => [item.path, item.usages ?? []]));
}

/**
 * Uploads one file into `folder` (`relativePath`: its path inside a dropped folder, created as needed). One request per file, so
 * each has its own result; `conflict` says what a name already taken does.
 */
export async function uploadOne(
  fetch: FsFetch, folder: string, file: File,
  options: { conflict?: FsConflict; relativePath?: string; signal?: AbortSignal; upload?: FsUpload; onProgress?: (loaded: number, total: number) => void } = {},
): Promise<FsItemResult> {
  const form = new FormData();
  form.append('path', folder);
  form.append('conflict', options.conflict ?? 'fail');
  if (options.relativePath) form.append('relativePath', options.relativePath);
  form.append('file', file);
  const res = options.upload
    ? await options.upload(`${FS_API}/upload`, form, { onProgress: options.onProgress, signal: options.signal })
    : await fetch(`${FS_API}/upload`, { method: 'POST', body: form, signal: options.signal });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  // `{ results: [{ from, path, size, etag }] }`, or the legacy `{ path, size }`; a refusal is the item's `error` (whatever the HTTP status)
  const first = batchOf(parsed)?.[0] ?? (parsed && typeof parsed === 'object' ? (parsed as FsItemResult) : undefined);
  if (first?.error) throw new ApiError(res.status, first.error, normalizeItem(first));
  if (!res.ok) throw new ApiError(res.status, responseErrorText(res.status, res.statusText, text), parsed);
  return first ?? { path: pathIn(folder, file.name) };
}

/** The file through the download route (`inline=1`: shown, not saved), with the Console's credentials, as a Blob. */
export async function fetchFileBlob(fetch: FsFetch, path: string, options: { inline?: boolean; signal?: AbortSignal } = {}): Promise<Blob> {
  const res = await fetch(`${FS_API}/download?path=${enc(path)}${options.inline ? '&inline=1' : ''}`, { headers: { Accept: '*/*' }, signal: options.signal });
  if (!res.ok) throw await failure(res);
  return res.blob();
}

/** `POST /zip`: the paths as one archive. */
export async function zipResponse(fetch: FsFetch, paths: string[], name?: string): Promise<Response> {
  const res = await fetch(`${FS_API}/zip`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: '*/*' }, body: JSON.stringify({ paths, ...(name ? { name } : {}) }),
  });
  if (!res.ok) throw await failure(res);
  return res;
}

export async function zipEntries(fetch: FsFetch, paths: string[], name?: string): Promise<Blob> {
  return (await zipResponse(fetch, paths, name)).blob();
}

/** The file as an attachment (not inline), with the Console's credentials: the answer is streamed by the caller, never read whole here. */
export async function downloadResponse(fetch: FsFetch, path: string, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(`${FS_API}/download?path=${enc(path)}`, { headers: { Accept: '*/*' }, signal });
  if (!res.ok) throw await failure(res);
  return res;
}
