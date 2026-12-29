import { apiFetch } from './client';
import type { FsEntry } from '../types';

export async function listDir(path: string): Promise<FsEntry[]> {
  // Servers answer { entries: [...] } (entries carry no path); older builds returned a bare array
  const res = await apiFetch<FsEntry[] | { entries?: Array<Omit<FsEntry, 'path'> & { path?: string }> }>(
    `/api/qd/fs/ls?path=${encodeURIComponent(path)}`,
  );
  const entries = Array.isArray(res) ? res : res?.entries ?? [];
  const dir = path.endsWith('/') ? path : `${path}/`;
  return entries.map((e) => ({ ...e, path: e.path ?? `${dir}${e.name}` }));
}

export async function readFile(path: string): Promise<string> {
  // Servers answer { content }; older builds returned the text itself
  const res = await apiFetch<string | { content?: string }>(`/api/qd/fs/cat?path=${encodeURIComponent(path)}`);
  return typeof res === 'string' ? res : res?.content ?? '';
}

export function statFile(path: string): Promise<FsEntry> {
  return apiFetch<FsEntry>(`/api/qd/fs/stat?path=${encodeURIComponent(path)}`);
}

/** A file's path in a folder: `/` + name at the root, `<folder>/<name>` elsewhere. */
export function pathIn(folder: string, name: string): string {
  const base = folder.replace(/\/+$/, '');
  return `${base}/${name}`;
}

/**
 * Uploads a file into `folder`. The servers take the file's full path (folder and file name), so a folder alone is
 * refused (400 on .NET, an error on Node and Python).
 */
export function uploadFile(folder: string, file: File): Promise<void> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('path', pathIn(folder, file.name));
  return apiFetch<void>('/api/qd/fs/upload', {
    method: 'POST',
    body: formData,
  });
}

export function createDir(path: string): Promise<void> {
  return apiFetch<void>('/api/qd/fs/mkdir', {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}

export function deleteEntry(path: string): Promise<void> {
  return apiFetch<void>(`/api/qd/fs/rm?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
  });
}
