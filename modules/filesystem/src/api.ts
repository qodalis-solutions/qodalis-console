import { ApiError, pageOrSlice, responseErrorText, type ExtensionApi } from '@qodalis/console-kit';

/** The filesystem API of the server (`/api/qcli/fs`), the same on the three servers. */
export const FS_API = '/api/qcli/fs';

export interface FsEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modified: string;
}

type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface DirPage {
  items: FsEntry[];
  total: number;
}

/**
 * One page of a folder (`page` 1-based, `size` 1..100, `q` a filter on the name): directories first, then by name, as
 * the server orders. A server that does not page yet answers `{ entries }` (or a bare array) for the whole folder: it is
 * filtered, ordered and cut to the page here.
 */
export async function listDir(api: ExtensionApi, path: string, query: { page: number; size: number; q?: string }): Promise<DirPage> {
  const q = query.q?.trim() ?? '';
  const res = await api.get<FsEntry[] | { entries?: Array<Omit<FsEntry, 'path'> & { path?: string }>; items?: unknown; total?: unknown }>(
    `${FS_API}/ls?path=${encodeURIComponent(path)}&page=${query.page}&size=${query.size}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
  );
  type Raw = Omit<FsEntry, 'path'> & { path?: string };
  const paged = res && !Array.isArray(res) && Array.isArray(res.items) && typeof res.total === 'number';
  let answer: { items: Raw[]; total: number };
  if (paged) answer = pageOrSlice<Raw>(res, query.page, query.size);
  else {
    const all = (Array.isArray(res) ? res : res?.entries ?? []) as Raw[];
    const needle = q.toLowerCase();
    const rows = all
      .filter((e) => !needle || e.name.toLowerCase().includes(needle))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
    answer = pageOrSlice<Raw>(rows, query.page, query.size);
  }
  const dir = path.endsWith('/') ? path : `${path}/`;
  return { items: answer.items.map((e) => ({ ...e, path: e.path ?? `${dir}${e.name}` })), total: answer.total };
}

export async function readFile(api: ExtensionApi, path: string): Promise<string> {
  // Servers answer { content }; older builds returned the text itself
  const res = await api.get<string | { content?: string }>(`${FS_API}/cat?path=${encodeURIComponent(path)}`);
  return typeof res === 'string' ? res : res?.content ?? '';
}

/** A file's path in a folder: `/` + name at the root, `<folder>/<name>` elsewhere. */
export function pathIn(folder: string, name: string): string {
  const base = folder.replace(/\/+$/, '');
  return `${base}/${name}`;
}

/** The server's `error` text of a failed response, else its status. */
async function failure(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // not JSON: an HTML or text page
  }
  return new ApiError(res.status, responseErrorText(res.status, res.statusText, text), body);
}

/**
 * Uploads a file into `folder`. The servers take the file's full path (folder and file name), so a folder alone is
 * refused (400 on .NET, an error on Node and Python). Sent as multipart: the browser sets the boundary header.
 */
export async function uploadFile(fetch: Fetch, folder: string, file: File): Promise<void> {
  const form = new FormData();
  form.append('file', file);
  form.append('path', pathIn(folder, file.name));
  const res = await fetch(`${FS_API}/upload`, { method: 'POST', body: form });
  if (!res.ok) throw await failure(res);
}

export function createDir(api: ExtensionApi, path: string): Promise<void> {
  return api.post<void>(`${FS_API}/mkdir`, { path });
}

export function deleteEntry(api: ExtensionApi, path: string): Promise<void> {
  return api.del<void>(`${FS_API}/rm?path=${encodeURIComponent(path)}`);
}

/** The file's bytes, for a download (with the Console's credentials). */
export async function downloadFile(fetch: Fetch, path: string): Promise<Blob> {
  const res = await fetch(`${FS_API}/download?path=${encodeURIComponent(path)}`, { headers: { Accept: '*/*' } });
  if (!res.ok) throw await failure(res);
  return res.blob();
}
