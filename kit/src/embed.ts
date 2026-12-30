/**
 * Embedding of a Console page in another one: the host opens a same-origin frame at `<page>?embed=1`; the Console then shows the page without its sidebar, header, CLI bar and notifications,
 * and the page tells its host what happened with `postToHost`. The flag is read once, from the address the frame was first opened at, because the page may navigate (and drop the query) afterwards.
 * It is true only inside a frame of the SAME origin: a page opened alone, or framed from another origin, never counts as embedded. It changes nothing about signing in.
 */
export const EMBED_PARAM = 'embed';

/** A message of an embedded page to its host. */
export interface EmbedMessage {
  type: string;
  [key: string]: unknown;
}

/** Whether `win` is a frame of the same origin as its parent, opened with `?embed=1`. */
export function readEmbedded(win: Window = window): boolean {
  try {
    if (win.parent === win) return false;
    // reading the parent's origin throws for another origin
    if (win.parent.location.origin !== win.location.origin) return false;
    return new URLSearchParams(win.location.search).get(EMBED_PARAM) === '1';
  } catch {
    return false;
  }
}

let cached: boolean | null = null;

/** Whether this page was opened as an embedded frame (decided once, on the first call: call it at module load). */
export function isEmbedded(): boolean {
  if (cached === null) cached = typeof window !== 'undefined' && readEmbedded();
  return cached;
}

/** For tests: forget the decision. */
export function resetEmbedded(): void {
  cached = null;
}

/** Sends a message to the page that framed this one, to its own origin only. A page that is not embedded sends nothing. */
export function postToHost(message: EmbedMessage): boolean {
  if (!isEmbedded()) return false;
  window.parent.postMessage(message, window.location.origin);
  return true;
}

/** The path the Console is served under (`/qd/admin`), found from the address of the page a module runs in (`<base>/x/<id>/...`); `''` when it is at the root. */
export function consoleBase(pathname: string = typeof window === 'undefined' ? '' : window.location.pathname): string {
  const at = pathname.indexOf('/x/');
  return at <= 0 ? '' : pathname.slice(0, at);
}

/** The address of a Console route (`/x/flows/new?site=s1`) for a frame: the Console's own base in front and `?embed=1` added to the query. */
export function embedUrl(path: string, base: string = consoleBase()): string {
  const [rest, hash = ''] = path.split('#');
  const [pathname, query = ''] = rest.split('?');
  const params = new URLSearchParams(query);
  params.set(EMBED_PARAM, '1');
  return `${base}${pathname}?${params.toString()}${hash ? `#${hash}` : ''}`;
}
