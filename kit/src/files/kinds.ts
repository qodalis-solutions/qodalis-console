import type { FsEntry, FsKind } from './types';

export type FileKindName = 'directory' | 'image' | 'video' | 'audio' | 'font' | 'pdf' | 'markdown' | 'text' | 'archive' | 'binary';

const FONT_EXT = ['woff', 'woff2', 'ttf', 'otf', 'eot'];
const DOCUMENT_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'md', 'csv'];
const ARCHIVE_EXT = ['zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'bz2', 'xz'];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** The kind of an entry by its mime type, then its extension: what icon and preview it gets. */
export function kindOf(entry: Pick<FsEntry, 'name' | 'type' | 'mime'>): FileKindName {
  if (entry.type === 'directory') return 'directory';
  const mime = (entry.mime ?? '').toLowerCase();
  const ext = extensionOf(entry.name);
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('font/') || mime.includes('font') || FONT_EXT.includes(ext)) return 'font';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.includes('markdown') || ext === 'md' || ext === 'markdown') return 'markdown';
  if (mime.startsWith('text/') || /json|xml|yaml|javascript|typescript|x-sh|sql|csv/.test(mime)) return 'text';
  if (mime.includes('zip') || mime.includes('tar') || mime.includes('gzip') || ARCHIVE_EXT.includes(ext)) return 'archive';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac'].includes(ext)) return 'audio';
  if (!mime || mime === 'application/octet-stream') {
    if (['txt', 'log', 'json', 'yml', 'yaml', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'py', 'sh', 'sql', 'csv', 'ini', 'toml', 'env', 'cs'].includes(ext)) return 'text';
  }
  return 'binary';
}

/** Whether an entry matches a picker's `kind` (directories always do, they are how a person gets to a file). */
export function matchesKind(entry: Pick<FsEntry, 'name' | 'type' | 'mime'>, kind: PickerKind): boolean {
  if (entry.type === 'directory' || kind === 'any') return true;
  const found = kindOf(entry);
  if (kind === 'document') return found === 'pdf' || found === 'markdown' || DOCUMENT_EXT.includes(extensionOf(entry.name)) || found === 'text';
  return found === kind;
}

export type PickerKind = 'image' | 'video' | 'audio' | 'font' | 'document' | 'any';

/** The `kind` the server filters by for a picker's kind. */
export function serverKind(kind: PickerKind): FsKind {
  return kind === 'any' ? 'all' : kind;
}

/** A text file the editor can open: by kind, small enough (the server refuses more than its limit itself). */
export function isEditableKind(kind: FileKindName): boolean {
  return kind === 'text' || kind === 'markdown';
}

/** The extensions of a picker's `accept` list as a set (`.png`, `png` and `PNG` are the same). */
export function acceptSet(accept?: readonly string[]): Set<string> | null {
  if (!accept?.length) return null;
  return new Set(accept.map(a => a.trim().toLowerCase().replace(/^\./, '')).filter(Boolean));
}

export function acceptsName(name: string, accept: Set<string> | null): boolean {
  return !accept || accept.has(extensionOf(name));
}
