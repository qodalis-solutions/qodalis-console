/**
 * An in-memory stand-in for the filesystem API (`/api/qd/fs`) for tests of pages that browse, pick or edit files, and for trying
 * them in a browser without a server. It answers as the Node server's `plugins/filesystem/CONTRACT.md` says (the reference the other
 * servers are ported from): `{ results }` batches whose HTTP status is 200 when one item worked and else the first item's, nested
 * `in_use` usages, JSON `cat`, strict `write` conditions, ranges, download tickets that only `inline=1` accepts, numbered names,
 * name rules in code points, `warning: usage_unknown`. `kit/src/files/contract.test.ts` pins the client to the contract's literal
 * answers, so the two cannot drift apart unseen.
 */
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
  onChange?: (event: { type: 'fs:changed'; action: string; path: string; newPath?: string }) => void;
  /** An older server: no paging, no `roots`: `ls` answers `{ entries }`. */
  legacy?: boolean;
  /** Serves `POST /ticket` (download tickets, a newer server); without it the route is a 404 like an older server's. */
  tickets?: boolean;
  /** A usage provider that fails: the items of rename, move, copy, upload and rm carry `warning: 'usage_unknown'`. */
  usageUnknown?: boolean;
  /** `maxTextBytes` of `cat` (default 2 MiB). */
  maxTextBytes?: number;
}

/** The ticket the fake issues the n-th time: 64 hex characters, as the contract says. */
export const fakeTicket = (n: number) => n.toString(16).padStart(64, '0');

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
/** The contract's name rules: 1-255 code points, no `/` `\`, no control characters (U+0000-U+001F, U+007F-U+009F), not `.`/`..`, no leading/trailing space, no trailing dot. */
const validName = (n: string) => {
  const chars = [...n];
  return chars.length > 0 && chars.length <= 255 && n !== '.' && n !== '..' && !/[/\\]/.test(n)
    && !chars.some(c => { const x = c.codePointAt(0)!; return x < 32 || (x >= 127 && x <= 159); }) && n === n.trim() && !n.endsWith('.');
};
const extOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
};
const kindOf = (f: { type: string; mime?: string }, kind: string) => {
  if (kind === 'file') return f.type === 'file';
  if (kind === 'directory') return f.type === 'directory';
  if (f.type === 'directory' || kind === 'all') return true;
  const mime = f.mime ?? '';
  if (kind === 'image' || kind === 'video' || kind === 'audio') return mime.startsWith(`${kind}/`);
  if (kind === 'font') return mime.startsWith('font/') || mime === 'application/vnd.ms-fontobject';
  if (kind === 'document') {
    return ['application/pdf', 'application/rtf', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'text/plain', 'text/markdown', 'text/csv'].includes(mime)
      || mime.startsWith('application/vnd.openxmlformats-officedocument.') || mime.startsWith('application/vnd.oasis.opendocument.');
  }
  return false;
};

type Usage = { plugin: string; label: string; link?: string };
type Item = { from: string; path?: string; size?: number; etag?: string; deleted?: boolean; error?: string; code?: string; warning?: string; usages?: unknown };

export function fakeFileServer(initial: FakeFile[] = [], options: FakeFileServerOptions = {}) {
  const roots = options.roots ?? [{ path: '/', name: '/', writable: true }];
  const files = new Map<string, Required<Pick<FakeFile, 'type'>> & FakeFile>();
  let clock = Date.parse('2026-12-01T10:00:00Z');
  let counter = 0;
  let ticketCount = 0;
  const tickets = new Set<string>();
  const requests: Array<{ method: string; path: string; query: Record<string, string>; body?: unknown; headers: Record<string, string> }> = [];

  const stamp = () => new Date((clock += 60_000)).toISOString();
  const bytesOf = (f: FakeFile) => (typeof f.content === 'string' ? new TextEncoder().encode(f.content) : f.content ?? new Uint8Array(f.size ?? 0));
  const put = (f: FakeFile) => {
    const path = norm(f.path);
    // Parents exist
    for (let p = parent(path); p !== '/' && !files.has(p); p = parent(p)) files.set(p, { path: p, type: 'directory', modified: stamp() });
    const size = f.type === 'directory' ? 0 : f.size ?? bytesOf(f).length;
    files.set(path, { ...f, path, size, modified: f.modified ?? stamp(), etag: f.type === 'file' ? f.etag ?? `e${++counter}` : undefined,
      mime: f.type === 'file' ? f.mime ?? MIME[extOf(path)] ?? 'application/octet-stream' : undefined });
    return files.get(path)!;
  };
  initial.forEach(put);

  /** An `ls` entry: no `path` (the client builds it). */
  const entry = (f: FakeFile) => ({ name: base(f.path), type: f.type, size: f.size ?? 0, modified: f.modified, ...(f.type === 'file' ? { etag: f.etag, mime: f.mime } : {}) });
  const children = (folder: string) => [...files.values()].filter(f => f.path !== '/' && parent(f.path) === norm(folder));
  const under = (folder: string) => [...files.values()].filter(f => norm(f.path).startsWith(norm(folder) === '/' ? '/' : `${norm(folder)}/`));
  const rootFor = (p: string) => [...roots].sort((a, b) => b.path.length - a.path.length).find(r => r.path === '/' || norm(p) === r.path || norm(p).startsWith(`${r.path}/`));
  const writable = (p: string) => rootFor(p)?.writable !== false;
  const changed = (action: string, path: string, newPath?: string) => options.onChange?.({ type: 'fs:changed', action, path, ...(newPath ? { newPath } : {}) });
  const sorted = (rows: FakeFile[], sort: string, dir: string) => {
    const s = dir === 'desc' ? -1 : 1;
    const key = (f: FakeFile): string | number => (sort === 'size' ? f.size ?? 0 : sort === 'modified' ? f.modified ?? '' : sort === 'type' ? extOf(base(f.path)) : base(f.path).toLowerCase());
    return [...rows].sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      const ka = key(a); const kb = key(b);
      const byKey = (ka < kb ? -1 : ka > kb ? 1 : 0) * s;
      if (byKey) return byKey;
      return base(a.path).toLowerCase() < base(b.path).toLowerCase() ? -1 : base(a.path).toLowerCase() > base(b.path).toLowerCase() ? 1 : 0;
    });
  };
  /** `a.txt` -> `a (2).txt`, `.env` -> `.env (2)`, `archive.tar.gz` -> `archive.tar (2).gz`, a folder `docs` -> `docs (2)`. */
  const numbered = (folder: string, name: string, isDir: boolean) => {
    const dot = isDir ? -1 : name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let n = 2; n < 10_000; n++) if (!files.has(join(folder, `${stem} (${n})${ext}`))) return `${stem} (${n})${ext}`;
    return name;
  };
  /** Used files at or below `path`: `[{ path, usages }]` (the contract's nesting). */
  const usedFiles = (path: string) => {
    const hit: Array<{ path: string; usages: Usage[] }> = [];
    for (const [p, u] of Object.entries(options.usages ?? {})) if (norm(p) === norm(path) || norm(p).startsWith(`${norm(path) === '/' ? '' : norm(path)}/`)) hit.push({ path: norm(p), usages: u });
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
  const warn = <T extends object>(item: T) => (options.usageUnknown && 'path' in item ? { ...item, warning: 'usage_unknown' } : item);
  /** The batch answer: `{ results }`, status 200 when one item worked, else the first item's. */
  const STATUS: Record<string, number> = { invalid_request: 400, invalid_name: 400, invalid_target: 400, not_a_directory: 400, is_a_directory: 400, forbidden: 403, not_found: 404, exists: 409, in_use: 409, too_large: 413 };
  const batch = (results: Item[]) => {
    const ok = results.some(r => !r.error);
    return json({ results }, ok ? 200 : STATUS[results[0]?.code ?? ''] ?? 400);
  };
  const itemError = (from: string, code: string, error: string, extra: object = {}): Item => ({ from, error, code, ...extra });
  const rangeOf = (header: string | undefined, size: number): 'whole' | 'bad' | { start: number; end: number } => {
    if (!header) return 'whole';
    const m = /^bytes=(\d{1,15})?-(\d{1,15})?$/.exec(header);
    if (!header.startsWith('bytes=')) return 'whole';
    if (!m || (m[1] === undefined && m[2] === undefined) || size === 0) return 'bad';
    if (m[1] === undefined) {
      const n = Number(m[2]);
      return n === 0 ? 'bad' : n >= size ? 'whole' : { start: size - n, end: size - 1 };
    }
    const start = Number(m[1]); const end = m[2] === undefined ? size - 1 : Math.min(Number(m[2]), size - 1);
    return start >= size || (m[2] !== undefined && start > Number(m[2])) ? 'bad' : { start, end };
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
    const needPath = () => (q.path ? null : fail(400, 'invalid_request', 'path is required', { field: 'path' }));

    if (route === '/ticket') {
      if (!options.tickets) return fail(404, 'not_found', 'no route /ticket');
      if (method !== 'POST') return fail(405, 'method_not_allowed', 'POST only');
      const ticket = fakeTicket(++ticketCount);
      tickets.add(ticket);
      return json({ ticket, expiresIn: 300 });
    }

    if (route === '/roots') return options.legacy ? fail(404, 'not_found', 'not found') : json({ items: roots });

    if (route === '/ls' && method === 'GET') {
      const bad = needPath();
      if (bad) return bad;
      if (!files.has(target) && target !== '/') return fail(404, 'not_found', 'not found');
      if (files.get(target)?.type === 'file') return fail(400, 'not_a_directory', 'not a directory');
      if (options.legacy) return json({ entries: children(target).map(entry) });
      const paged = q.page !== undefined;
      const sort = q.sort ?? 'name'; const dir = q.dir ?? 'asc'; const kind = q.kind ?? 'all';
      const page = Number(q.page ?? 1); const size = Number(q.size ?? 20);
      if (!['name', 'size', 'modified', 'type'].includes(sort) || !['asc', 'desc'].includes(dir) || !['all', 'file', 'directory', 'image', 'video', 'audio', 'font', 'document'].includes(kind)
        || (q.hidden !== undefined && !['0', '1'].includes(q.hidden)) || !Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 100) return fail(400, 'invalid_request', 'bad parameter');
      const needle = (q.q ?? '').toLowerCase();
      const showHidden = q.hidden === '1' || (!paged && q.hidden !== '0');
      const rows = sorted(children(target).filter(f => (showHidden || !base(f.path).startsWith('.')) && kindOf(f, kind) && (!needle || base(f.path).toLowerCase().includes(needle))), sort, dir);
      return paged ? json({ items: rows.slice((page - 1) * size, page * size).map(entry), total: rows.length }) : json({ entries: rows.map(entry) });
    }
    if (route === '/search') {
      const bad = needPath();
      if (bad) return bad;
      if (!(q.q ?? '').trim()) return fail(400, 'invalid_request', 'q is required', { field: 'q' });
      if (!files.has(target) && target !== '/') return fail(404, 'not_found', 'not found');
      const needle = q.q.toLowerCase();
      const rows = under(target).filter(f => f.path !== target && base(f.path).toLowerCase().includes(needle)).sort((a, b) => (a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1));
      const size = Number(q.size ?? 20); const page = Number(q.page ?? 1);
      return json({ items: rows.slice((page - 1) * size, page * size).map(f => ({ path: f.path, ...entry(f) })), total: rows.length, truncated: false });
    }
    if (route === '/stat') {
      const bad = needPath();
      if (bad) return bad;
      const f = files.get(target);
      if (!f) return fail(404, 'not_found', 'not found');
      return json({ ...entry(f), created: f.modified }, 200, f.etag ? { ETag: `"${f.etag}"` } : {});
    }
    if (route === '/cat') {
      const bad = needPath();
      if (bad) return bad;
      const f = files.get(target);
      if (!f) return fail(404, 'not_found', 'not found');
      if (f.type === 'directory') return fail(400, 'is_a_directory', 'is a directory');
      const limit = options.maxTextBytes ?? 2 * 1024 * 1024;
      if ((f.size ?? 0) > limit) return fail(413, 'too_large', 'too large', { limit });
      const raw = bytesOf(f);
      let text: string;
      try { text = typeof f.content === 'string' ? f.content : new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { return fail(415, 'not_text', 'not text'); }
      return json({ content: text }, 200, { ETag: `"${f.etag}"` });
    }
    if (route === '/write' && method === 'PUT') {
      const bad = needPath();
      if (bad) return bad;
      if (!writable(target)) return fail(403, 'forbidden', 'read-only');
      if (!validName(base(target))) return fail(400, 'invalid_name', 'invalid name');
      const current = files.get(target);
      if (current?.type === 'directory') return fail(400, 'is_a_directory', 'is a directory');
      const ifMatchRaw = headers['if-match']; const ifNoneRaw = headers['if-none-match'];
      if (ifMatchRaw === undefined && ifNoneRaw === undefined) return fail(428, 'precondition_required', 'send If-Match or If-None-Match');
      if ((ifMatchRaw ?? '').includes(',') || (ifNoneRaw ?? '').includes(',')) return fail(400, 'invalid_request', 'one value only');
      if (ifNoneRaw !== undefined) {
        if (ifNoneRaw !== '*') return fail(400, 'invalid_request', 'If-None-Match takes *');
        if (current) return fail(409, 'exists', 'exists');
      } else {
        const want = ifMatchRaw!.replace(/^W\//, '').replace(/^"|"$/g, '');
        if (!current || (want !== '*' && current.etag !== want)) return fail(412, 'conflict', 'the file changed', { etag: current?.etag ?? null });
      }
      let content: string | Uint8Array;
      if (typeof body === 'object' && body !== null && !(body instanceof Blob) && !(body instanceof Uint8Array)) {
        if (typeof (body as { content?: unknown }).content !== 'string') return fail(400, 'invalid_request', 'content must be a string', { field: 'content' });
        content = (body as { content: string }).content;
      } else content = typeof body === 'string' ? body : '';
      const saved = put({ path: target, type: 'file', content, mime: current?.mime });
      changed('write', target);
      return json({ etag: saved.etag, size: saved.size, modified: saved.modified }, 200, { ETag: `"${saved.etag}"` });
    }
    if (route === '/mkdir' && method === 'POST') {
      const raw = (body as { path?: string } | undefined)?.path;
      if (!raw) return fail(400, 'invalid_request', 'path is required', { field: 'path' });
      const p = norm(raw);
      if (!writable(p)) return fail(403, 'forbidden', 'read-only');
      if (!validName(base(p))) return fail(400, 'invalid_name', 'invalid name');
      if (!files.has(p)) { put({ path: p, type: 'directory' }); changed('mkdir', p); }
      return json({ path: raw });
    }
    if (route === '/rename' && method === 'POST') {
      const { path: from, name } = body as { path?: string; name?: unknown };
      if (!from || typeof name !== 'string') return fail(400, 'invalid_request', 'path and name are required');
      if (!validName(name)) return fail(400, 'invalid_name', 'invalid name');
      if (!files.has(norm(from))) return fail(404, 'not_found', 'not found');
      if (!writable(from)) return fail(403, 'forbidden', 'read-only');
      const to = join(parent(from), name);
      if (norm(to) === norm(from)) return json({ path: to });
      if (files.has(to)) return fail(409, 'exists', 'exists');
      moveTree(norm(from), to);
      changed('move', norm(from), to);
      return json(warn({ path: to }));
    }
    if ((route === '/move' || route === '/copy') && method === 'POST') {
      const { from, to, overwrite } = (body ?? {}) as { from?: unknown; to?: string; overwrite?: boolean };
      if (!Array.isArray(from) || from.length === 0 || from.some(x => typeof x !== 'string') || !to) return fail(400, 'invalid_request', 'from (a list) and to are required');
      if (!files.has(norm(to)) && norm(to) !== '/') return fail(404, 'not_found', 'target folder not found');
      if (files.get(norm(to))?.type === 'file') return fail(400, 'not_a_directory', 'not a directory');
      if (!writable(to)) return fail(403, 'forbidden', 'read-only');
      const results: Item[] = (from as string[]).map(src => {
        const source = norm(src);
        if (source === '/') return itemError(src, 'invalid_target', 'invalid target');
        const f = files.get(source);
        if (!f) return itemError(src, 'not_found', 'not found');
        const inside = norm(to) === source || norm(to).startsWith(`${source}/`);
        if (inside && (route === '/copy' || f.type === 'directory')) return itemError(src, 'invalid_target', 'invalid target');
        let dest = join(to, base(source));
        if (route === '/move') {
          if (dest === source) return warn({ from: src, path: dest });
          if (files.has(dest)) {
            if (!overwrite) return itemError(src, 'exists', 'exists');
            removeTree(dest);
          }
          moveTree(source, dest);
          changed('move', source, dest);
        } else {
          if (files.has(dest)) {
            if (overwrite && dest !== source) removeTree(dest);
            else dest = join(to, numbered(to, base(source), f.type === 'directory'));
          }
          for (const c of [f, ...under(source)]) put({ ...c, path: dest + c.path.slice(source.length), etag: undefined });
          changed('copy', source, dest);
        }
        return warn({ from: src, path: dest });
      });
      return batch(results);
    }
    if (route === '/rm') {
      const paths: unknown = method === 'POST' ? (body as { paths?: unknown } | undefined)?.paths : q.path ? [q.path] : undefined;
      if (!Array.isArray(paths) || paths.length === 0 || paths.some(x => typeof x !== 'string')) return fail(400, 'invalid_request', 'path(s) required');
      const flag = (v: unknown, dflt: boolean) => (v === undefined ? dflt : v === true || v === '1' || v === 'true');
      const src = method === 'POST' ? (body as Record<string, unknown>) : q;
      const recursive = flag(src.recursive, true); const force = flag(src.force, false);
      const results: Item[] = (paths as string[]).map(p => {
        const at = norm(p);
        const f = files.get(at);
        if (!f) return itemError(p, 'not_found', 'not found');
        if (!writable(at)) return itemError(p, 'forbidden', 'read-only');
        if (f.type === 'directory' && !recursive && children(at).length) return itemError(p, 'is_a_directory', 'folder is not empty');
        const used = usedFiles(at);
        if (used.length && !force) return itemError(p, 'in_use', 'in use', { usages: used });
        removeTree(at);
        changed('delete', at);
        return warn({ from: p, path: p, deleted: true });
      });
      if (method === 'DELETE') {
        const r = results[0];
        return r.error ? fail(STATUS[r.code!] ?? 400, r.code!, r.error, r.usages ? { usages: r.usages } : {}) : json({ deleted: r.path, ...(r.warning ? { warning: r.warning } : {}) });
      }
      return batch(results);
    }
    if (route === '/usage' && method === 'POST') {
      const paths = (body as { paths?: string[] } | undefined)?.paths;
      if (!Array.isArray(paths)) return fail(400, 'invalid_request', 'paths required');
      for (const p of paths) if (!files.has(norm(p))) return fail(404, 'not_found', 'not found');
      return json({ items: paths.map(p => ({ path: p, usages: usedFiles(p).flatMap(u => u.usages) })), ...(options.usageUnknown ? { warning: 'usage_unknown' } : {}) });
    }
    if (route === '/upload' && method === 'POST') {
      const form = body as FormData;
      const folder = norm(String(form.get('path') ?? ''));
      const uploads = form.getAll('file') as File[];
      if (!form.get('path') || uploads.length === 0) return fail(400, 'invalid_request', 'path and file are required');
      if (!writable(folder)) return fail(403, 'forbidden', 'read-only');
      const legacy = uploads.length === 1 && !form.has('conflict') && !form.has('relativePath');
      const read = (file: File) => new Promise<Uint8Array>((resolve, reject) => {
        // FileReader works for the Files of jsdom too, where `Response(file)` reads "[object File]"
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
      });
      if (legacy) {
        const saved = put({ path: folder, type: 'file', content: await read(uploads[0]), mime: uploads[0].type || undefined });
        changed('upload', folder);
        return json({ path: folder, size: saved.size });
      }
      if (!files.has(folder) && folder !== '/') return fail(404, 'not_found', 'target folder not found');
      if (files.get(folder)?.type === 'file') return fail(400, 'not_a_directory', 'not a directory');
      const conflict = String(form.get('conflict') ?? 'fail');
      if (!['fail', 'replace', 'rename'].includes(conflict)) return fail(400, 'invalid_request', 'bad conflict');
      const rels = form.getAll('relativePath').map(String);
      if (rels.length && rels.length !== uploads.length) return fail(400, 'invalid_request', 'relativePath once per file');
      const results: Item[] = [];
      for (const [i, file] of uploads.entries()) {
        const rel = rels[i] ?? file.name;
        const segments = rel.split('/');
        if (rel.includes('\\') || segments.some(seg => !validName(seg))) { results.push(itemError(rel, 'invalid_name', 'invalid name')); continue; }
        const dest = segments.length > 1 ? join(folder, segments.slice(0, -1).join('/')) : folder;
        let name = segments[segments.length - 1];
        if (files.has(join(dest, name))) {
          if (conflict === 'fail') { results.push(itemError(rel, 'exists', 'exists')); continue; }
          if (conflict === 'rename') name = numbered(dest, name, false);
        }
        const saved = put({ path: join(dest, name), type: 'file', content: await read(file), mime: file.type || undefined });
        changed('upload', saved.path);
        results.push(warn({ from: rel, path: saved.path, size: saved.size, etag: saved.etag }));
      }
      return batch(results);
    }
    if (route === '/download') {
      const bad = needPath();
      if (bad) return bad;
      // A ticket counts only with inline=1 (and on this route); a wrong one is 401
      if (options.tickets && q.ticket !== undefined && q.inline === '1' && !tickets.has(q.ticket)) return fail(401, 'invalid_ticket', 'invalid ticket');
      const f = files.get(target);
      if (!f) return fail(404, 'not_found', 'not found');
      if (f.type === 'directory') return fail(400, 'is_a_directory', 'is a directory');
      const raw = bytesOf(f);
      const disposition: Record<string, string> = q.inline === '1'
        ? { 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
        : { 'Content-Disposition': `attachment; filename="${base(target)}"` };
      const common = { ETag: `"${f.etag}"`, 'Accept-Ranges': 'bytes', 'Content-Type': f.mime!.startsWith('text/') ? `${f.mime}; charset=utf-8` : f.mime!, ...disposition };
      const range = rangeOf(headers.range, raw.length);
      if (range === 'bad') return new Response(JSON.stringify({ error: 'range not satisfiable', code: 'range_not_satisfiable' }), { status: 416, headers: { 'Content-Range': `bytes */${raw.length}`, 'Content-Type': 'application/json' } });
      if (range === 'whole') return new Response(raw as BlobPart, { headers: common });
      return new Response(raw.slice(range.start, range.end + 1) as BlobPart, { status: 206, headers: { ...common, 'Content-Range': `bytes ${range.start}-${range.end}/${raw.length}` } });
    }
    if (route === '/zip' && method === 'POST') {
      const { paths } = body as { paths: string[] };
      return new Response(new Blob([`zip of ${paths.join(',')}`], { type: 'application/zip' }), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="files.zip"' } });
    }
    return fail(404, 'not_found', `no route ${route}`);
  }

  return {
    /** The `fetch` of a Console context. */
    fetch: handle,
    requests,
    /** Adds or replaces a file as if someone else saved it (an `fs:changed` follows). */
    put: (f: FakeFile) => { const saved = put(f); changed('write', saved.path); return saved; },
    get: (path: string) => files.get(norm(path)),
    has: (path: string) => files.has(norm(path)),
    list: () => [...files.keys()].sort(),
    remove: (path: string) => { removeTree(path); changed('delete', norm(path)); },
  };
}

export type FakeFileServer = ReturnType<typeof fakeFileServer>;
