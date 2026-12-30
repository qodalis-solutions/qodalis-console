/** What the filesystem API (`/api/qd/fs`) answers, as the three servers send it. */

export interface FsEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modified: string;
  /** Files only. */
  etag?: string;
  /** Files only; `application/octet-stream` when the server does not know it. */
  mime?: string;
}

export interface FsRoot {
  path: string;
  name: string;
  writable: boolean;
}

/** Where a file is used (`POST /usage`): a plugin and a label, with a Console link when the plugin gave one. */
export interface FsUsage {
  plugin: string;
  label: string;
  link?: string;
  /** The used file, when the answer is about a folder (`rm` of a folder with used files inside). */
  path?: string;
}

export type FsKind = 'all' | 'file' | 'directory' | 'image' | 'video' | 'audio' | 'font' | 'document';
export type FsSort = 'name' | 'size' | 'modified' | 'type';

export interface FsListQuery {
  page: number;
  size: number;
  q?: string;
  sort?: FsSort;
  dir?: 'asc' | 'desc';
  kind?: FsKind;
  hidden?: boolean;
}

export interface FsPage<T = FsEntry> {
  items: T[];
  total: number;
  /** Search only: the walk stopped at its limit. */
  truncated?: boolean;
}

/** One item of `move`, `copy`, `rm` and `upload`: the new path, or why it failed. */
export interface FsItemResult {
  from?: string;
  path?: string;
  size?: number;
  etag?: string;
  deleted?: boolean;
  error?: string;
  code?: string;
  warning?: string;
  usages?: FsUsage[];
}

export type FsConflict = 'fail' | 'replace' | 'rename';

/** What a picker returns for each chosen file. */
export interface PickedFile {
  path: string;
  name: string;
  size: number;
  mime: string;
  etag: string;
}

export type FsFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Sends a form with progress (the Console's `upload`, or `fetch` without progress): see `ConsoleExtensionContext.upload`. */
export type FsUpload = (path: string, body: FormData, options?: { onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal }) => Promise<Response>;
