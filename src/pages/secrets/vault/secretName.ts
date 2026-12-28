/** Why a secret's path is refused (spec 1b.1); null when it is fine. */
export type PathProblem = 'empty' | 'reserved' | 'emptySegment' | 'chars' | 'segmentLength' | 'segments' | 'length';

const SEGMENT = /^[A-Za-z0-9._-]+$/;
const RESERVED_PREFIX = /^(config|connection):/i;
export const MAX_SEGMENTS = 8;
export const MAX_SEGMENT_LENGTH = 64;
export const MAX_PATH_LENGTH = 200;

/**
 * A name is a path: segments of `[A-Za-z0-9._-]` (1 to 64 characters) joined by `/`, at most 8 segments and 200 characters.
 * The names `config:…` and `connection:…` are kept for managed secrets and cannot be chosen.
 */
export function validateSecretPath(path: string): PathProblem | null {
  if (path === '') return 'empty';
  if (RESERVED_PREFIX.test(path)) return 'reserved';
  const segments = path.split('/');
  if (segments.some(segment => segment === '')) return 'emptySegment';
  if (segments.some(segment => !SEGMENT.test(segment))) return 'chars';
  if (segments.some(segment => segment.length > MAX_SEGMENT_LENGTH)) return 'segmentLength';
  if (segments.length > MAX_SEGMENTS) return 'segments';
  if (path.length > MAX_PATH_LENGTH) return 'length';
  return null;
}

/** The folder part of a path: `prod/db` for `prod/db/password`, `''` for a name at the root. */
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
/** The last segment: `password` for `prod/db/password`. */
export const leafOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A folder and a name as one path; stray slashes and spaces around them are dropped. */
export const joinPath = (folder: string, name: string): string => [folder.trim().replace(/^\/+|\/+$/g, ''), name.trim()].filter(Boolean).join('/');
