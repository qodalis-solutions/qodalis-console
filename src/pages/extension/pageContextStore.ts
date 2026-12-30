import type { PageContextValue } from '@qodalis/console-kit';

/**
 * What the page on screen published with `usePageContext`: one value, owned by the context that set it, so a page that
 * unmounts after the next one mounted does not clear the next one's value.
 */
let current: { owner: symbol; value: PageContextValue } | undefined;

/** Publishes `value` for `owner`, replacing what was there. */
export function setPageContext(owner: symbol, value: PageContextValue): void {
  current = { owner, value };
}

/** Clears the value, but only when `owner` published it. */
export function clearPageContext(owner: symbol): void {
  if (current?.owner === owner) current = undefined;
}

/** The value now published, if any. */
export function getPageContext(): PageContextValue | undefined {
  return current?.value;
}

/** The Console's route now (below its base address): `/x/flows/runs/9?tab=log`, `/plugins/weather`. */
export function consoleRoute(location: Pick<Location, 'pathname' | 'search'> = window.location, baseUrl: string = import.meta.env.BASE_URL): string {
  const base = baseUrl.replace(/\/+$/, '');
  const inside = base && (location.pathname === base || location.pathname.startsWith(`${base}/`)) ? location.pathname.slice(base.length) : location.pathname;
  return `${inside || '/'}${location.search}`;
}

/** The address of a Console route below the base the Console is served at (`/qd/admin/` + `/x/flows` = `/qd/admin/x/flows`). */
export function consoleHref(route: string, baseUrl: string = import.meta.env.BASE_URL): string {
  return `${baseUrl.replace(/\/+$/, '')}${route}`;
}
