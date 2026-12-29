/** Why a secret's path is refused (spec 1b.1); null when it is fine. */
export type PathProblem = 'empty' | 'reserved' | 'routeWord' | 'emptySegment' | 'chars' | 'segmentLength' | 'segments' | 'length';

const SEGMENT = /^[A-Za-z0-9._-]+$/;
const RESERVED_PREFIX = /^(config|connection):/i;
/**
 * The words of the routes of the API (`GET /secrets/folders`, `POST /secrets/import`): the server refuses a new secret, folder or mount whose
 * path starts with one (any case, because its routes ignore case). From `CLI_SECRET_RESERVED_FIRST_SEGMENTS` of the server.
 */
export const ROUTE_WORDS: readonly string[] = ['folders', 'environments', 'overview', 'import', 'export', 'restore', 'generate', '-'];
/** One-segment secret names that are routes too (`GET /secrets/status`); a folder may have them, a secret in a folder too. */
export const ROUTE_NAMES: readonly string[] = ['status', 'folders', 'overview', 'generate', 'migrate', 'rekey', 'import', 'export', 'restore'];
export const MAX_SEGMENTS = 8;
export const MAX_SEGMENT_LENGTH = 64;
export const MAX_PATH_LENGTH = 200;

/**
 * A name is a path: segments of `[A-Za-z0-9._-]` (1 to 64 characters) joined by `/`, at most 8 segments and 200 characters.
 * A new secret, folder or mount cannot start with the word of a route (see {@link ROUTE_WORDS}). The names `config:…` and `connection:…` are kept for managed secrets and cannot be chosen.
 */
export function validateSecretPath(path: string, kind: PathKind = 'secret'): PathProblem | null {
  if (path === '') return 'empty';
  if (RESERVED_PREFIX.test(path)) return 'reserved';
  const segments = path.split('/');
  if (segments.some(segment => segment === '')) return 'emptySegment';
  if (segments.some(segment => !SEGMENT.test(segment) || segment === '-' || segment === '.' || segment === '..')) return 'chars';
  if (routeWordOf(path, kind) !== undefined) return 'routeWord';
  if (segments.some(segment => segment.length > MAX_SEGMENT_LENGTH)) return 'segmentLength';
  if (segments.length > MAX_SEGMENTS) return 'segments';
  if (path.length > MAX_PATH_LENGTH) return 'length';
  return null;
}

/** What a path names: a new `secret` or `folder` (the server refuses the words of its routes), or one that `existing`ly is (never refused for its words). */
export type PathKind = 'secret' | 'folder' | 'existing';

/** The word of a route that makes the path refused, as written (`Folders` for `Folders/x`); undefined when it is no word. */
export function routeWordOf(path: string, kind: PathKind = 'secret'): string | undefined {
  if (kind === 'existing') return undefined;
  const segments = path.split('/');
  const first = segments[0];
  if (ROUTE_WORDS.includes(first.toLowerCase())) return first;
  if (kind === 'secret' && segments.length === 1 && ROUTE_NAMES.includes(first.toLowerCase())) return first;
  return undefined;
}

/** The folder part of a path: `prod/db` for `prod/db/password`, `''` for a name at the root. */
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
/** The last segment: `password` for `prod/db/password`. */
export const leafOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A folder and a name as one path; stray slashes and spaces around them are dropped. */
export const joinPath = (folder: string, name: string): string => [folder.trim().replace(/^\/+|\/+$/g, ''), name.trim()].filter(Boolean).join('/');
