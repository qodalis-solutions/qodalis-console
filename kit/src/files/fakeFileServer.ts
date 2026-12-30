/**
 * An in-memory stand-in for the filesystem API (`/api/qd/fs`) for tests of pages that browse, pick or edit files, and for trying
 * them in a browser without a server. It follows the contract of the three servers: paged `ls` with sort, `kind` and `hidden`,
 * `search`, `stat`, `cat`, conditional `write` (`If-Match` 412, `If-None-Match` 409, none 428), `rename`, `move`, `copy`, `rm` with the
 * `in_use` refusal, `usage`, multipart `upload` with `conflict`, `download` with `inline`, `zip`, and `fs:changed` through `onChange`.
 */
import { extensionOf } from './kinds';

export interface FakeFile {
  path: string;
  type: 'file' | 'directory';
  /** Text or bytes of a file (text is what `cat` answers). */
  content?: string | Uint8Array;
  size?: number;
  mime?: string;
  modified?: string;
  /** Extra stored state: a new `etag` is made on every write. */
  etag?: string;
}

export interface FakeFileServerOptions {
  roots?: Array<{ path: string; name: string; writable: boolean }>;
  /** Where each path is used (plugin label and link); a used path is refused by `rm` without `force`. */
  usages?: Record<string, Array<{ plugin: string; label: string; link?: string }>>;
  /** Called after every change with the event the server would broadcast (`{ type: 'fs:changed', path, newPath? }`). */
  onChange?: (event: { type: 'fs:changed'; path: string; newPath?: string }) => void;
  /** An older server: no paging, no `roots`: `ls` answers `{ entries }`. */
  legacy?: boolean;
  /** Serves `POST /ticket` (download tickets, a newer server); without it the route is a 404 like an older server's. */
  tickets?: boolean;
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain',
  json: 'application/json', html: 'text/html', css: 'text/css', js: 'text/javascript', ts: 'text/typescript', csv: 'text/csv', zip: 'application/zip', yml: 'application/yaml',
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => json({ error, code, ...extra }, status);

const norm = (p: string) => {
  const s = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  return (s.length > 1 ? s.replace(/\/+$/, '') : s) || '/';
};
const parent = (p: string) => {
  const i = norm(p).lastIndexOf('/');
  return i <= 0 ? '/' : norm(p).slice(0, i);
};
const base = (p: string) => norm(p).slice(norm(p).lastIndexOf('/') + 1);
const join = (folder: string, name: string) => `${folder.replace(/\/+$/, '')}/${name}`;
const validName = (n: string) => n.length > 0 && n.length <= 255 && n !== '.' && n !== '..' && !/[/\\]/.test(n) && ![...n].some(c => c.charCodeAt(0) < 32) && n === n.trim() && !n.endsWith('.');

export function fakeFileServer(initial: FakeFile[] = [], options: FakeFileServerOptions = {}) {
  const roots = options.roots ?? [{ path: '/', name: '/', writable: true }];
  const files = new Map<string, Required<Pick<FakeFile, 'type'>> & FakeFile>();
  let clock = Date.parse('2026-12-01T10:00:00Z');
  let counter = 0;
  let ticketCount = 0;
  const requests: Array<{ method: string; path: string; query: Record<string, string>; body?: unknown; headers: Record<string, string> }> = [];

  const stamp = () => new Date((clock += 60_000)).toISOString();
  const bytesOf = (f: FakeFile) => (typeof f.content === 'string' ? new TextEncoder().encode(f.content) : f.content ?? new Uint8Array(f.size ?? 0));
  const put = (f: FakeFile) => {
    const path = norm(f.path);
    // Parents exist
    for (let p = parent(path); p !== '/' && !files.has(p); p = parent(p)) files.set(p, { path: p, type: 'directory', modified: stamp() });
    const size = f.type === 'directory' ? 0 : f.size ?? bytesOf(f).length;
    files.set(path, { ...f, path, size, modified: f.modified ?? stamp(), etag: f.type === 'file' ? f.etag ?? `e${++counter}` : undefined,
      mime: f.type === 'file' ? f.mime ?? MIME[extensionOf(path)] ?? 'application/octet-stream' : undefined });
    return files.get(path)!;
  };
  initial.forEach(put);

  const entry = (f: FakeFile) => ({ name: base(f.path), path: f.path, type: f.type, size: f.size ?? 0, modified: f.modified, ...(f.type === 'file' ? { etag: f.etag, mime: f.mime } : {}) });
  const children = (folder: string) => [...files.values()].filter(f => f.path !== '/' && parent(f.path) === norm(folder));
  const under = (folder: string) => [...files.values()].filter(f => norm(f.path).startsWith(norm(folder) === '/' ? '/' : `${norm(folder)}/`));
  const rootFor = (p: string) => [...roots].sort((a, b) => b.path.length - a.path.length).find(r => r.path === '/' || norm(p) === r.path || norm(p).startsWith(`${r.path}/`));
  const writable = (p: string) => rootFor(p)?.writable !== false;
  const changed = (path: string, newPath?: string) => options.onChange?.({ type: 'fs:changed', path, ...(newPath ? { newPath } : {}) });
  const kindOk = (f: FakeFile, kind: string) => {
    if (kind === 'file') return f.type === 'file';
    if (kind === 'directory') return f.type === 'directory';
    if (f.type === 'directory' || kind === 'all' || !kind) return true;
    const mime = f.mime ?? '';
    const ext = extensionOf(f.path);
    if (kind === 'image' || kind === 'video' || kind === 'audio') return mime.startsWith(`${kind}/`);
    if (kind === 'font') return mime.startsWith('font/') || ['woff', 'woff2', 'ttf', 'otf'].includes(ext);
    if (kind === 'document') return mime === 'application/pdf' || mime.startsWith('text/') || ['doc', 'docx', 'xls', 'xlsx', 'odt'].includes(ext);
    return true;
  };
  const sorted = (rows: FakeFile[], sort: string, dir: string) => {
    const s = dir === 'desc' ? -1 : 1;
    const key = (f: FakeFile): string | number => (sort === 'size' ? f.size ?? 0 : sort === 'modified' ? Date.parse(f.modified!) : sort === 'type' ? `${extensionOf(f.path)}\u0000${base(f.path).toLowerCase()}` : base(f.path).toLowerCase());
    return [...rows].sort((a, b) => (a.type !== b.type ? (a.type === 'directory' ? -1 : 1) : (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * s));
  };
  const freeName = (folder: string, name: string) => {
    if (!files.has(join(folder, name))) return name;
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let n = 2; ; n++) if (!files.has(join(folder, `${stem} (${n})${ext}`))) return `${stem} (${n})${ext}`;
  };
  const usagesUnder = (path: string) => {
    const hit: Array<{ plugin: string; label: string; link?: string }> = [];
    for (const [p, u] of Object.entries(options.usages ?? {})) if (norm(p) === norm(path) || norm(p).startsWith(`${norm(path)}/`)) hit.push(...u);
    return hit;
  };
  const removeTree = (path: string) => { for (const f of under(path)) files.delete(f.path); files.delete(norm(path)); };
  const moveTree = (from: string, to: string) => {
    for (const f of [...files.values()]) {
      if (f.path === from || f.path.startsWith(`${from}/`)) {
        files.delete(f.path);
        files.set(to + f.path.slice(from.length), { ...f, path: to + f.path.slice(from.length) });
      }
    }
  };

  async function handle(path: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(path, 'http://fake');
    const q = Object.fromEntries(url.searchParams);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    let body: unknown;
    if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = init.body; } } else if (init.body) body = init.body;
    requests.push({ method, path: url.pathname, query: q, body, headers });
    const route = url.pathname.replace('/api/qd/fs', '');
    const target = norm(q.path ?? '/');

    if (route === '/ticket') {
      if (!options.tickets) return fail(404, 'not_found', 'no route /ticket');
      if (method !== 'POST') return fail(405, 'method_not_allowed', 'POST only');
      return json({ ticket: `tk-${++ticketCount}`, expiresIn: 300 });
    }

    if (route === '/roots') return options.legacy ? fail(404, 'not_found', 'not found') : json({ items: roots });

    if (route === '/ls' && method === 'GET') {
      if (!files.has(target) && target !== '/') return fail(404, 'not_found', 'not found');
      if (files.get(target)?.type === 'file') return fail(400, 'not_a_directory', 'not a directory');
      if (options.legacy) return json({ entries: children(target).map(entry) });
      const needle = (q.q ?? '').toLowerCase();
      const rows = sorted(children(target).filter(f => (q.hidden === '1' || !base(f.path).startsWith('.')) && kindOk(f, q.kind ?? 'all') && (!needle || base(f.path).toLowerCase().includes(needle))), q.sort ?? 'name', q.dir ?? 'asc');
      const size = Number(q.size ?? 20);
      const page = Number(q.page ?? 1);
      return json({ items: rows.slice((page - 1) * size, page * size).map(entry), total: rows.length });
    }
    if (route === '/search') {
      const needle = (q.q ?? '').toLowerCase();
      const rows = under(target).filter(f => f.path !== target && base(f.path).toLowerCase().includes(needle) && kindOk(f, q.kind ?? 'all'));
      const size = Number(q.size ?? 20);
      const page = Number(q.page ?? 1);
      return json({ items: rows.slice((page - 1) * size, page * size).map(entry), total: rows.length, truncated: false });
    }
    if (route === '/stat') {
      const f = files.get(target);
      return f ? json(entry(f), 200, f.etag ? { ETag: `"${f.etag}"` } : {}) : fail(404, 'not_found', 'not found');
    }
    if (route === '/cat') {
      const f = files.get(target);
      if (!f) return fail(404, 'not_found', 'not found');
      if (typeof f.content !== 'string') return f.content ? fail(415, 'not_text', 'not text') : new Response('', { headers: { ETag: `"${f.etag}"`, 'Content-Type': 'text/plain' } });
      if (f.content.length > 2 * 1024 * 1024) return fail(413, 'too_large', 'too large');
      return new Response(f.content, { headers: { 'Content-Type': 'text/plain; charset=utf-8', ETag: `"${f.etag}"` } });
    }
    if (route === '/write' && method === 'PUT') {
      if (!writable(target)) return fail(403, 'forbidden', 'read-only');
      const current = files.get(target);
      const ifMatch = headers['if-match']?.replace(/^"|"$/g, '');
      if (ifMatch !== undefined) {
        if (!current || current.etag !== ifMatch) return fail(412, 'conflict', 'the file changed', { etag: current?.etag ?? null });
      } else if (headers['if-none-match'] === '*') {
        if (current) return fail(409, 'exists', 'exists');
      } else return fail(428, 'precondition_required', 'send If-Match or If-None-Match');
      const content = typeof body === 'object' && body !== null ? String((body as { content?: unknown }).content ?? '') : String(body ?? '');
      const saved = put({ path: target, type: 'file', content, mime: current?.mime });
      changed(target);
      return json({ etag: saved.etag, size: saved.size, modified: saved.modified });
    }
    if (route === '/mkdir' && method === 'POST') {
      const p = norm((body as { path: string }).path);
      if (!writable(p)) return fail(403, 'forbidden', 'read-only');
      if (!validName(base(p))) return fail(400, 'invalid_name', 'invalid name');
      if (files.has(p)) return fail(409, 'exists', 'exists');
      put({ path: p, type: 'directory' });
      changed(p);
      return json({});
    }
    if (route === '/rename' && method === 'POST') {
      const { path: from, name } = body as { path: string; name: string };
      if (!validName(name)) return fail(400, 'invalid_name', 'invalid name');
      const to = join(parent(from), name);
      if (files.has(to)) return fail(409, 'exists', 'exists');
      moveTree(norm(from), to);
      changed(norm(from), to);
      return json({ path: to });
    }
    if ((route === '/move' || route === '/copy') && method === 'POST') {
      const { from, to, overwrite } = body as { from: string[]; to: string; overwrite?: boolean };
      const results = from.map(src => {
        const source = norm(src);
        if (!files.has(source)) return { from: src, error: 'not found', code: 'not_found' };
        const name = base(source);
        if (route === '/move' && (norm(to) === source || norm(to).startsWith(`${source}/`))) return { from: src, error: 'invalid target', code: 'invalid_target' };
        if (files.has(join(to, name)) && !overwrite) return { from: src, error: 'exists', code: 'exists' };
        const dest = join(to, name);
        if (route === '/move') moveTree(source, dest);
        else for (const f of under(source).concat(files.get(source)!)) put({ ...f, path: dest + f.path.slice(source.length), etag: undefined });
        changed(source, dest);
        return { from: src, path: dest };
      });
      const ok = results.some(r => 'path' in r);
      return json({ items: results }, ok ? 200 : 409);
    }
    if (route === '/rm') {
      const paths: string[] = method === 'POST' ? (body as { paths: string[] }).paths : [target];
      const force = method === 'POST' ? !!(body as { force?: boolean }).force : q.force === '1';
      const results = paths.map(p => {
        const norm0 = norm(p);
        if (!files.has(norm0)) return { from: p, error: 'not found', code: 'not_found' };
        const usages = usagesUnder(norm0);
        if (usages.length && !force) return { from: p, error: 'in use', code: 'in_use', usages };
        removeTree(norm0);
        changed(norm0);
        return { from: p, path: p };
      });
      return json({ items: results }, results.every(r => 'error' in r) ? 409 : 200);
    }
    if (route === '/usage' && method === 'POST') {
      return json({ items: (body as { paths: string[] }).paths.map(p => ({ path: p, usages: usagesUnder(p) })) });
    }
    if (route === '/upload' && method === 'POST') {
      const form = body as FormData;
      const folder = norm(String(form.get('path') ?? '/'));
      if (!writable(folder)) return fail(403, 'forbidden', 'read-only');
      const conflict = String(form.get('conflict') ?? 'fail');
      const file = form.get('file') as File;
      const rel = String(form.get('relativePath') ?? '');
      const relDir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      const dest = relDir ? join(folder, relDir) : folder;
      if (!validName(file.name)) return fail(400, 'invalid_name', 'invalid name');
      let name = file.name;
      if (files.has(join(dest, name))) {
        if (conflict === 'fail') return json({ items: [{ error: 'exists', code: 'exists' }] }, 409);
        if (conflict === 'rename') name = freeName(dest, name);
      }
      const bytes = await new Promise<Uint8Array>((resolve, reject) => {
        // FileReader works for the Files of jsdom too, where `Response(file)` reads "[object File]"
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
      });
      put({ path: join(dest, name), type: 'file', content: bytes, mime: file.type || undefined });
      changed(join(dest, name));
      return json({ items: [{ path: join(dest, name) }] });
    }
    if (route === '/download') {
      const f = files.get(target);
      if (!f || f.type !== 'file') return fail(404, 'not_found', 'not found');
      return new Response(bytesOf(f) as BlobPart, { headers: { 'Content-Type': f.mime!, ETag: `"${f.etag}"`, 'Accept-Ranges': 'bytes', 'Content-Disposition': q.inline === '1' ? 'inline' : 'attachment' } });
    }
    if (route === '/zip' && method === 'POST') {
      const { paths } = body as { paths: string[] };
      return new Response(new Blob([`zip of ${paths.join(',')}`], { type: 'application/zip' }), { headers: { 'Content-Type': 'application/zip' } });
    }
    return fail(404, 'not_found', `no route ${route}`);
  }

  return {
    /** The `fetch` of a Console context. */
    fetch: handle,
    requests,
    /** Adds or replaces a file as if someone else saved it (an `fs:changed` follows). */
    put: (f: FakeFile) => { const saved = put(f); changed(saved.path); return saved; },
    get: (path: string) => files.get(norm(path)),
    has: (path: string) => files.has(norm(path)),
    list: () => [...files.keys()].sort(),
    remove: (path: string) => { removeTree(path); changed(norm(path)); },
  };
}

export type FakeFileServer = ReturnType<typeof fakeFileServer>;
