// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension, type ConsoleExtensionContext } from '@qodalis/console-kit';
import extension, { folderOf } from './index';
import { pathIn, uploadFile } from './api';
import { messages } from './messages';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const FOLDERS: Record<string, Array<{ name: string; type: 'file' | 'directory'; size: number; modified: string }>> = {
  '/': [
    { name: 'reports', type: 'directory', size: 0, modified: '2026-11-23T10:00:00.000Z' },
    { name: 'notes.txt', type: 'file', size: 2048, modified: '2026-11-23T10:00:00.000Z' },
  ],
  '/reports': [{ name: 'rates.csv', type: 'file', size: 5, modified: '2026-11-23T10:00:00.000Z' }],
  // 45 files, unordered: 3 pages of 20
  '/big': Array.from({ length: 45 }, (_, i) => ({ name: `file-${String(44 - i).padStart(2, '0')}.txt`, type: 'file' as const, size: 1, modified: '2026-11-23T10:00:00.000Z' })),
};

/** An older server: answers the whole folder as `{ entries }`, whatever the query. */
let oldServer = false;

let requests: Array<{ path: string; init?: RequestInit }>;
let host: HTMLDivElement;
let unmount: (() => void) | void;
let path: string;
let pathListeners: Set<(p: string) => void>;
let eventListeners: Map<string, Set<(e: Record<string, unknown>) => void>>;

/** Answers a request before the defaults when it returns one (a held promise, a failure). */
let override: ((path: string) => Promise<Response> | Response | undefined) | null = null;

function fetcher(p: string, init?: RequestInit): Promise<Response> {
  requests.push({ path: p, init });
  const answer = override?.(new URL(p, 'http://host').pathname);
  if (answer) return Promise.resolve(answer);
  const url = new URL(p, 'http://host');
  const folder = url.searchParams.get('path') ?? '/';
  if (url.pathname === '/api/qcli/fs/ls') {
    if (!FOLDERS[folder]) return Promise.resolve(json({ error: 'not found' }, 404));
    if (oldServer) return Promise.resolve(json({ entries: FOLDERS[folder] }));
    // Like the Node server: q filters on the name, directories first, then by name, then the page
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const size = Number(url.searchParams.get('size') ?? 20);
    const page = Number(url.searchParams.get('page') ?? 1);
    const found = FOLDERS[folder]
      .filter((e) => e.name.toLowerCase().includes(q))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
    return Promise.resolve(json({ items: found.slice((page - 1) * size, page * size), total: found.length }));
  }
  if (url.pathname === '/api/qcli/fs/cat') return Promise.resolve(json({ content: 'line 1\nline 2' }));
  if (url.pathname === '/api/qcli/fs/upload') return Promise.resolve(json({ path: '/x', size: 1 }));
  if (url.pathname === '/api/qcli/fs/mkdir') return Promise.resolve(json({}));
  if (url.pathname === '/api/qcli/fs/rm') return Promise.resolve(json({}));
  return Promise.resolve(json({ error: 'not found' }, 404));
}

function context(): ConsoleExtensionContext {
  return {
    extension: { id: 'filesystem', title: 'Filesystem', entry: '/x.js' },
    apiBase: '',
    fetch: async (p, init) => fetcher(p, init),
    user: { id: '1', name: 'root' },
    permissions: ['*'],
    hasPermission: () => true,
    theme: 'light',
    onThemeChange: () => () => {},
    language: 'en',
    onLanguageChange: () => () => {},
    get path() { return path; },
    navigate: (to) => {
      path = to;
      pathListeners.forEach((fn) => fn(to));
    },
    onPathChange: (fn) => {
      pathListeners.add(fn);
      return () => void pathListeners.delete(fn);
    },
    onServerEvent: (pattern, listener) => {
      const set = eventListeners.get(pattern) ?? new Set();
      set.add(listener);
      eventListeners.set(pattern, set);
      return () => void set.delete(listener);
    },
    notify: () => {},
    confirm: async () => true,
    consoleVersion: 'test',
    dashboardVersion: 'test',
    apiVersion: 1,
  };
}

async function mount() {
  await act(async () => {
    unmount = await (extension as ConsoleExtension).mount(host, context());
  });
}

beforeEach(() => {
  oldServer = false;
  override = null;
  requests = [];
  path = '/';
  pathListeners = new Set();
  eventListeners = new Map();
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => {
    if (typeof unmount === 'function') unmount();
  });
  host.remove();
  vi.useRealTimers();
});

describe('filesystem page', () => {
  it('lists the root, opens a folder through the path, and reads a file', async () => {
    await mount();
    expect(await screen.findByText('notes.txt')).toBeTruthy();
    expect(screen.getByText('2.0 KB')).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByText('reports')));
    expect(path).toBe('/?path=%2Freports');
    expect(await screen.findByText('rates.csv')).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByText('rates.csv')));
    expect(await screen.findByText('line 2')).toBeTruthy();

    // The breadcrumb's root goes back up
    await act(async () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Path' })).getByTitle('Root directory')));
    expect(path).toBe('/');
    expect(await screen.findByText('notes.txt')).toBeTruthy();
  });

  it('creates a folder and deletes an entry, listing the folder again', async () => {
    await mount();
    await screen.findByText('notes.txt');

    fireEvent.click(screen.getByText('New Folder'));
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'archive' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create' })));
    const mkdir = requests.find((r) => r.path === '/api/qcli/fs/mkdir');
    expect(JSON.parse(String(mkdir?.init?.body))).toEqual({ path: '/archive' });

    const row = screen.getByText('notes.txt').closest('tr')!;
    await act(async () => fireEvent.click(within(row).getByRole('button', { name: 'Delete' })));
    await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })));
    expect(requests.some((r) => r.path === '/api/qcli/fs/rm?path=%2Fnotes.txt' && r.init?.method === 'DELETE')).toBe(true);
    expect(requests.filter((r) => r.path.startsWith('/api/qcli/fs/ls')).length).toBeGreaterThanOrEqual(3);
  });

  it('keeps Create disabled while the folder name is blank, saying why, and enables it once a name is typed', async () => {
    await mount();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByText('New Folder'));

    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toContain('Folder name');
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: '   ' } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'archive' } });
    expect(create.disabled).toBe(false);
    expect(requests.some((r) => r.path === '/api/qcli/fs/mkdir')).toBe(false);
  });

  it('keeps Upload disabled until a file is chosen, then uploads it and disables it again', async () => {
    await mount();
    await screen.findByText('notes.txt');
    const upload = screen.getByRole('button', { name: 'Upload' }) as HTMLButtonElement;
    expect(upload.disabled).toBe(true);
    const input = screen.getByLabelText('Upload') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['EUR,1'], 'rates.csv')] } });
    expect(upload.disabled).toBe(false);
    expect(requests.some((r) => r.path === '/api/qcli/fs/upload')).toBe(false);
    await act(async () => fireEvent.click(upload));
    await waitFor(() => expect(requests.some((r) => r.path === '/api/qcli/fs/upload')).toBe(true));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Upload' }) as HTMLButtonElement).disabled).toBe(true));
  });

  it('creates the folder when Enter is pressed in the name field, and shows a refusal in the dialog', async () => {
    override = (p) => (p === '/api/qcli/fs/mkdir' ? json({ error: 'Path is not allowed' }, 403) : undefined);
    await mount();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByText('New Folder'));
    const input = screen.getByLabelText('Folder name');
    fireEvent.change(input, { target: { value: 'secret' } });
    await act(async () => fireEvent.submit(input.closest('form')!));
    expect(JSON.parse(String(requests.find((r) => r.path === '/api/qcli/fs/mkdir')?.init?.body))).toEqual({ path: '/secret' });
    expect((await screen.findByRole('alert')).textContent).toContain('Path is not allowed');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('lists the folder again when the server reports a change in it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mount();
    await screen.findByText('notes.txt');
    const listed = () => requests.filter((r) => r.path.startsWith('/api/qcli/fs/ls')).length;
    const before = listed();

    const emit = (event: Record<string, unknown>) => eventListeners.get('fs:changed')?.forEach((fn) => fn(event));
    act(() => emit({ type: 'fs:changed', path: '/elsewhere/file.txt' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(listed()).toBe(before);

    act(() => emit({ type: 'fs:changed', path: '/new.txt' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await waitFor(() => expect(listed()).toBe(before + 1));
  });

  it('reads the folder from the path', () => {
    expect(folderOf('/')).toBe('/');
    expect(folderOf('/?path=%2Freports%2F2026')).toBe('/reports/2026');
  });
});

describe('filesystem api', () => {
  it('joins a folder and a name, at the root and below it', () => {
    expect(pathIn('/', 'rates.csv')).toBe('/rates.csv');
    expect(pathIn('/reports', 'rates.csv')).toBe('/reports/rates.csv');
    expect(pathIn('/reports/', 'rates.csv')).toBe('/reports/rates.csv');
  });

  it('uploads the file with its full path, folder and file name, as every server expects', async () => {
    const fetchMock = vi.fn<(p: string, init?: RequestInit) => Promise<Response>>(async () => json({ path: '/reports/rates.csv', size: 5 }));
    await uploadFile(fetchMock, '/reports', new File(['EUR,1'], 'rates.csv'));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/qcli/fs/upload');
    const form = init?.body as FormData;
    expect(form.get('path')).toBe('/reports/rates.csv');
    expect((form.get('file') as File).name).toBe('rates.csv');
  });

  it("reports the server's error of a failed upload", async () => {
    await expect(uploadFile(async () => json({ error: 'path required' }, 400), '/', new File(['x'], 'x.txt'))).rejects.toThrow('path required');
  });
});

describe('filesystem messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const en = Object.keys(messages.filesystem.en);
    for (const { code } of LOCALES.filter((l) => l.code !== 'en')) {
      const own = messages.filesystem[code as Exclude<typeof code, 'en'>] ?? {};
      const missing = en.filter((key) => !(key in own));
      expect({ code, missing }).toEqual({ code, missing: [] });
    }
  });
});

describe('filesystem loading and failures', () => {
  it('shows a table skeleton of the listing\'s columns until the folder arrives', async () => {
    let answer!: (r: Response) => void;
    override = p => (p === '/api/qcli/fs/ls' ? new Promise<Response>(r => { answer = r; }) : undefined);
    await mount();

    const skeleton = screen.getByRole('status');
    expect(skeleton.textContent).toBe('Loading…');
    expect(skeleton.querySelectorAll(':scope > div').length).toBe(7);
    expect(screen.queryByRole('table')).toBeNull();

    await act(async () => answer(json({ entries: FOLDERS['/'] })));
    expect(await screen.findByText('notes.txt')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows a failed listing with Retry, and Retry lists the folder again', async () => {
    let fail = true;
    override = p => (p === '/api/qcli/fs/ls' && fail ? json({ error: 'permission denied' }, 403) : undefined);
    await mount();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('permission denied');
    fail = false;
    await act(async () => fireEvent.click(within(alert).getByRole('button', { name: 'Retry' })));
    expect(await screen.findByText('notes.txt')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a skeleton of the file while its content loads', async () => {
    let answer!: (r: Response) => void;
    override = p => (p === '/api/qcli/fs/cat' ? new Promise<Response>(r => { answer = r; }) : undefined);
    await mount();
    await act(async () => fireEvent.click(await screen.findByText('notes.txt')));

    const preview = screen.getByText('Loading file content…').closest('[role=status]')!;
    expect(preview.querySelectorAll('[aria-hidden="true"]')).toHaveLength(6);

    await act(async () => answer(json({ content: 'hello\nworld' })));
    expect(await screen.findByText('world')).toBeTruthy();
    expect(screen.queryByText('Loading file content…')).toBeNull();
  });
});

describe('filesystem pagination', () => {
  const listings = () => requests.filter((r) => r.path.startsWith('/api/qcli/fs/ls')).map((r) => r.path);
  const last = () => listings().at(-1)!;

  it('asks for the first page, pages with Next and keeps the page in the URL', async () => {
    path = '/?path=%2Fbig';
    await mount();
    expect(await screen.findByText('file-00.txt')).toBeTruthy();
    expect(listings()[0]).toBe('/api/qcli/fs/ls?path=%2Fbig&page=1&size=20');
    expect(screen.queryByText('file-20.txt')).toBeNull();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('file-20.txt')).toBeTruthy();
    expect(path).toContain('page=2');
    expect(last()).toContain('page=2&size=20');
  });

  it('goes back to the first page when the page size changes', async () => {
    path = '/?path=%2Fbig&page=2';
    await mount();
    expect(await screen.findByText('file-20.txt')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i })));
    await act(async () => fireEvent.click(await screen.findByRole('option', { name: '50' })));
    await waitFor(() => expect(path).toContain('size=50'));
    expect(path).not.toContain('page=');
    expect(await screen.findByText('file-44.txt')).toBeTruthy();
    expect(last()).toContain('page=1&size=50');
  });

  it('sends the search as q to the server and returns to the first page', async () => {
    path = '/?path=%2Fbig&page=2';
    await mount();
    await screen.findByText('file-20.txt');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search…' }), { target: { value: 'file-4' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(last()).toContain('q=file-4'));
    expect(last()).toContain('page=1');
    expect(path).toContain('q=file-4');
    expect(path).not.toContain('page=');
    expect(await screen.findByText('file-40.txt')).toBeTruthy();
    expect(screen.queryByText('file-10.txt')).toBeNull();
  });

  it('moves back when the page is past the end', async () => {
    path = '/?path=%2Fbig&page=9';
    await mount();
    expect(await screen.findByText('file-40.txt')).toBeTruthy();
    expect(path).toContain('page=3');
  });

  it('pages the whole folder of an older server in the browser, directories first', async () => {
    oldServer = true;
    path = '/?path=%2Fbig';
    await mount();
    expect(await screen.findByText('file-00.txt')).toBeTruthy();
    expect(screen.queryByText('file-20.txt')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('file-20.txt')).toBeTruthy();
  });

  it('shows no pager when the folder fits one page', async () => {
    await mount();
    await screen.findByText('notes.txt');
    expect(screen.queryByRole('navigation', { name: /pagination/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });
});
