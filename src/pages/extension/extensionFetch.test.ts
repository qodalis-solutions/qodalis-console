// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extensionFetch, extensionUpload } from './extensionFetch';
import { getToken, navigation, setToken } from '../../api/client';

beforeEach(() => {
  localStorage.clear();
  setToken('tok');
  vi.spyOn(navigation, 'toSignIn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('extensionFetch', () => {
  it('signs out on a 401 of a request that carried the token', async () => {
    const res = await extensionFetch('/api/v1/qd/jobs');
    expect(res.status).toBe(401);
    expect(getToken()).toBeNull();
    expect(navigation.toSignIn).toHaveBeenCalledOnce();
  });

  it('keeps the session on a 401 of a quiet request, and does not send the flag on', async () => {
    const res = await extensionFetch('/api/v1/qd/permissions', { quiet: true });
    expect(res.status).toBe(401);
    expect(getToken()).toBe('tok');
    expect(navigation.toSignIn).not.toHaveBeenCalled();
    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit & { quiet?: boolean };
    expect(init.quiet).toBeUndefined();
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok');
  });

  it('sends the Console\'s language with every request to the server, and not to other origins', async () => {
    localStorage.setItem('qd_admin_locale', 'de');
    await extensionFetch('/api/v1/qd/ai/status');
    expect(new Headers((vi.mocked(fetch).mock.calls[0][1] as RequestInit).headers).get('X-Qd-Language')).toBe('de');
    await extensionFetch('https://elsewhere.example/x');
    expect(new Headers((vi.mocked(fetch).mock.calls[1][1] as RequestInit).headers).get('X-Qd-Language')).toBeNull();
  });

  it('keeps a language the caller set', async () => {
    await extensionFetch('/api/x', { headers: { 'X-Qd-Language': 'fr' } });
    expect(new Headers((vi.mocked(fetch).mock.calls[0][1] as RequestInit).headers).get('X-Qd-Language')).toBe('fr');
  });
});

class FakeXhr {
  static last: FakeXhr;
  method = ''; url = ''; headers: Record<string, string> = {}; body: unknown; responseType = '';
  status = 200; statusText = 'OK'; response: ArrayBuffer = new TextEncoder().encode('{"ok":true}').buffer as ArrayBuffer;
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void; onerror?: () => void; onabort?: () => void;
  constructor() { FakeXhr.last = this; }
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  getAllResponseHeaders() { return 'Content-Type: application/json\r\nX-A: b'; }
  send(body: unknown) { this.body = body; }
  abort() { this.onabort?.(); }
}

describe('extensionUpload', () => {
  beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeXhr));

  it('sends the form with the token, reports the bytes sent and resolves with a Response', async () => {
    const seen: Array<[number, number]> = [];
    const form = new FormData();
    const pending = extensionUpload('/api/qd/fs/upload', form, { onProgress: (l, t) => seen.push([l, t]) });
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe(`${window.location.origin}/api/qd/fs/upload`);
    expect(xhr.headers.Authorization).toBe('Bearer tok');
    expect(xhr.body).toBe(form);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 7, total: 0 });
    xhr.onload?.();
    const res = await pending;
    expect(seen).toEqual([[5, 10]]);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-a')).toBe('b');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('signs out on a 401, as fetch does, unless quiet', async () => {
    const pending = extensionUpload('/api/qd/fs/upload', new FormData());
    FakeXhr.last.status = 401;
    FakeXhr.last.onload?.();
    expect((await pending).status).toBe(401);
    expect(getToken()).toBeNull();
    expect(navigation.toSignIn).toHaveBeenCalledOnce();
  });

  it('rejects with an AbortError when the signal aborts, and with a TypeError on a network failure', async () => {
    const controller = new AbortController();
    const pending = extensionUpload('/x', new FormData(), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const failed = extensionUpload('/x', new FormData());
    FakeXhr.last.onerror?.();
    await expect(failed).rejects.toBeInstanceOf(TypeError);
    await expect(extensionUpload('/x', new FormData(), { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
