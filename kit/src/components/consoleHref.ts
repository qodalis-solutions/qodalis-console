/**
 * The address of an internal route: the Console may be served below a base (`/qd/admin`), which the page's own address
 * shows before `/x/<id>` (an extension) or before the route's first segment (a Console page).
 */
export function consoleHref(route: string, pathname: string = typeof window === 'undefined' ? '' : window.location.pathname): string {
    const at = pathname.indexOf('/x/');
    if (at >= 0) return `${pathname.slice(0, at)}${route}`;
    const first = `/${route.split(/[/?#]/)[1] ?? ''}`;
    const seg = first === '/' ? -1 : pathname.indexOf(first);
    return `${seg >= 0 ? pathname.slice(0, seg) : ''}${route}`;
}
