import { currentLocale } from '../../i18n/I18nContext';
import { clearToken, getToken, navigation } from '../../api/client';

/** The server's API base as extensions see it: the Console's own origin (its API URLs are root-relative). */
export const apiBase = (): string => window.location.origin;

/**
 * An extension's `fetch`: a path is resolved against the API base and sent with the Console's token and JSON
 * headers; absolute URLs elsewhere get no token. A 401 on a request that carried the token signs the user out, as
 * the Console's own requests do, unless the request is `quiet` (an optional one the user may not be allowed); the
 * response is returned either way.
 */
export async function extensionFetch(path: string, { quiet = false, ...init }: RequestInit & { quiet?: boolean } = {}): Promise<Response> {
  const base = apiBase();
  const url = /^https?:\/\//i.test(path) ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
  const sameOrigin = new URL(url, base).origin === new URL(base).origin;
  const headers = new Headers(init.headers);
  const token = sameOrigin ? getToken() : null;
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  // The server answers in the Console's language (the assistant's texts, tool results)
  if (sameOrigin && !headers.has('X-Qd-Language')) headers.set('X-Qd-Language', currentLocale());
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && !quiet && token && headers.get('Authorization') === `Bearer ${token}`) {
    clearToken();
    navigation.toSignIn();
  }
  return res;
}

/**
 * An extension's `upload`: `extensionFetch`'s URL, token and 401 handling over XHR, which is what reports the bytes sent.
 * Resolves with the answer as a `Response` whatever its status; a network failure rejects with a `TypeError` like `fetch`,
 * a cancelled one with an `AbortError`.
 */
export function extensionUpload(
  path: string,
  body: FormData,
  { method = 'POST', onProgress, signal, quiet = false }: { method?: string; onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal; quiet?: boolean } = {},
): Promise<Response> {
  const base = apiBase();
  const url = /^https?:\/\//i.test(path) ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
  const sameOrigin = new URL(url, base).origin === new URL(base).origin;
  const token = sameOrigin ? getToken() : null;
  return new Promise<Response>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.responseType = 'arraybuffer';
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (onProgress) xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded, event.total); };
    const abort = () => xhr.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const done = () => signal?.removeEventListener('abort', abort);
    xhr.onload = () => {
      done();
      if (xhr.status === 401 && !quiet && token) {
        clearToken();
        navigation.toSignIn();
      }
      const headers = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/\r?\n/)) {
        const at = line.indexOf(':');
        if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
      }
      const noBody = xhr.status === 204 || xhr.status === 205 || xhr.status === 304;
      resolve(new Response(noBody ? null : xhr.response, { status: xhr.status, statusText: xhr.statusText, headers }));
    };
    xhr.onerror = () => { done(); reject(new TypeError('Network request failed')); };
    xhr.onabort = () => { done(); reject(new DOMException('Aborted', 'AbortError')); };
    xhr.send(body);
  });
}
