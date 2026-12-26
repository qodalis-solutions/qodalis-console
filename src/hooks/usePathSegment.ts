import { useLocation } from 'react-router';

/**
 * The path segment after `prefix` (`/events/types/`), decoded exactly once. The router decodes a parameter a second time
 * for a literal `%2F` (`x%2Fy` would come back as `x/y`), so pages that take a name from the path read it here.
 */
export function pathSegment(pathname: string, prefix: string): string | null {
  const at = pathname.indexOf(prefix);
  if (at < 0) return null;
  const raw = pathname.slice(at + prefix.length).split('/')[0];
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export function usePathSegment(prefix: string, fallback: string): string {
  return pathSegment(useLocation().pathname, prefix) ?? fallback;
}
