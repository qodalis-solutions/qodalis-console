import { useMemo } from 'react';
import { useConsole } from '@qodalis/console-kit';

/**
 * The page's routing on the extension's own path (`useConsole().path`, below `/x/jobs`): `/` the jobs, `/<id>` a
 * job; query parameters (`?q=`, `?at=`, `?run=`) as the Console's URL carries them.
 */

function split(path: string): { pathname: string; search: string } {
  const hash = path.indexOf('#');
  const withoutHash = hash === -1 ? path : path.slice(0, hash);
  const q = withoutHash.indexOf('?');
  return q === -1 ? { pathname: withoutHash || '/', search: '' } : { pathname: withoutHash.slice(0, q) || '/', search: withoutHash.slice(q) };
}

/** The job id of `/<id>` (decoded), or null on the list. */
export function jobIdOf(path: string): string | null {
  const segment = split(path).pathname.replace(/^\/+/, '').split('/')[0];
  return segment ? decodeURIComponent(segment) : null;
}

export type JobsRoute = { page: 'list' } | { page: 'new' } | { page: 'detail'; id: string } | { page: 'edit'; id: string };

/** `/` the jobs, `/new` the editor of a new runtime job, `/<id>` a job, `/<id>/edit` the editor of a runtime job. */
export function routeOf(path: string): JobsRoute {
  const segments = split(path).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (segments.length === 0) return { page: 'list' };
  if (segments.length === 1 && segments[0] === 'new') return { page: 'new' };
  if (segments.length === 2 && segments[1] === 'edit') return { page: 'edit', id: segments[0] };
  return { page: 'detail', id: segments[0] };
}

export function useNavigate() {
  const { navigate } = useConsole();
  return (to: string, options?: { replace?: boolean }) => navigate(to, options);
}

/** The job id of the current path, as react-router's `useParams` gave it. */
export function useParams(): { id?: string } {
  const { path } = useConsole();
  const id = jobIdOf(path);
  return id ? { id } : {};
}

type SetParams = (next: URLSearchParams | ((prev: URLSearchParams) => URLSearchParams), options?: { replace?: boolean }) => void;

export function useSearchParams(): [URLSearchParams, SetParams] {
  const { path, navigate } = useConsole();
  const { pathname, search } = split(path);
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const set: SetParams = (next, options) => {
    const value = typeof next === 'function' ? next(new URLSearchParams(search)) : next;
    const query = value.toString();
    navigate(`${pathname}${query ? `?${query}` : ''}`, options);
  };
  return [params, set];
}
