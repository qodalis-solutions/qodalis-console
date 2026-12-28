import { Navigate, useLocation } from 'react-router';

/**
 * An old address of a page that is now a tab of System (`/connections`, `/secrets`, `/x/tokens`): the same sub-path, query
 * string and hash below `/system/<tab>`, so links in notifications, docs and bookmarks keep working.
 */
export default function MovedToSystem({ tab, from }: { tab: 'connections' | 'secrets' | 'tokens'; from: string }) {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.startsWith(from) ? pathname.slice(from.length) : '';
  return <Navigate to={`/system/${tab}${rest}${search}${hash}`} replace />;
}
