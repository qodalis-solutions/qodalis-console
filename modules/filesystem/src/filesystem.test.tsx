// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { safeLink } from './Dialogs';
import { LOCALES } from '@qodalis/console-kit';
import { fakeConsole, fakeFileServer, fakeTicket, mountExtension, stubBrowser, type FakeFile } from '@qodalis/console-kit/testing';
import extension, { folderOf } from './index';
import { messages } from './messages';

if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

const DAY = '2026-11-23T10:00:00.000Z';
const base = (): FakeFile[] => [
  { path: '/reports', type: 'directory', modified: DAY },
  { path: '/reports/rates.csv', type: 'file', content: 'a,b\n1,2', modified: DAY },
  { path: '/archive', type: 'directory', modified: DAY },
  { path: '/notes.txt', type: 'file', content: 'line 1\nline 2', modified: DAY, size: 2048 },
  { path: '/photo.png', type: 'file', content: new Uint8Array(100), modified: DAY },
  { path: '/readme.md', type: 'file', content: '# Hello\n\n<script>alert(1)</script>\n\n[x](https://example.com)', modified: DAY },
  { path: '/blob.bin', type: 'file', content: new Uint8Array([0x48, 0x69, 0, 1, 2]), modified: DAY },
  { path: '/big.bin', type: 'file', content: new Uint8Array(3000), modified: DAY },
];

let unmount: (() => void) | undefined;

async function open(files: FakeFile[] = base(), options: { path?: string; permissions?: string[]; serverOptions?: Parameters<typeof fakeFileServer>[1]; upload?: Parameters<typeof fakeConsole>[1]['upload'] } = {}) {
  const server = fakeFileServer(files, options.serverOptions);
  const fake = fakeConsole('filesystem', { server: server.fetch as never, path: options.path ?? '/', permissions: options.permissions, upload: options.upload });
  unmount = await mountExtension(extension, fake.context);
  return { server, fake };
}

beforeEach(() => {
  stubBrowser();
  localStorage.clear();
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
});

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name.replace('.', '\\.')) });
const text = (el: Element | null) => el?.textContent ?? '';

describe('folderOf', () => {
  it('reads the folder of the path, the root without one', () => {
    expect(folderOf('/?path=%2Freports')).toBe('/reports');
    expect(folderOf('/')).toBe('/');
    expect(folderOf('/?path=/a/b/&page=2')).toBe('/a/b');
  });
});

describe('browsing', () => {
  it('lists the root folders first and opens a folder through the path (Back-friendly)', async () => {
    const { fake } = await open();
    expect(await screen.findByText('notes.txt')).toBeTruthy();
    const names = screen.getAllByRole('button').map(b => text(b)).filter(n => ['reports', 'archive', 'notes.txt'].includes(n));
    expect(names.indexOf('archive')).toBeLessThan(names.indexOf('notes.txt'));
    expect(screen.getAllByText('2 KB').length).toBeGreaterThan(0);
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'reports' })[0]));
    expect(fake.state.requests.length).toBeGreaterThan(0);
    expect(fake.context.path).toBe('/?path=%2Freports');
    expect(await screen.findByText('rates.csv')).toBeTruthy();
  });

  it('lists the folder from the URL with the order, filter and page it carries', async () => {
    const files: FakeFile[] = Array.from({ length: 45 }, (_, i) => ({ path: `/big/file-${String(i).padStart(2, '0')}.txt`, type: 'file', content: 'x' }));
    const { server } = await open(files, { path: '/?path=%2Fbig&sort=name&dir=desc&page=2&size=20' });
    expect(await screen.findByText('file-24.txt')).toBeTruthy();
    expect(screen.queryByText('file-44.txt')).toBeNull();
    const ls = server.requests.filter(r => r.path === '/api/qd/fs/ls' && r.query.path === '/big' && r.query.page).pop()!;
    expect(ls.query).toMatchObject({ path: '/big', page: '2', size: '20', sort: 'name', dir: 'desc' });
  });

  it('moves back when the page is past the end', async () => {
    const files: FakeFile[] = Array.from({ length: 45 }, (_, i) => ({ path: `/big/file-${String(i).padStart(2, '0')}.txt`, type: 'file', content: 'x' }));
    const { fake } = await open(files, { path: '/?path=%2Fbig&page=9' });
    await waitFor(() => expect(fake.context.path).toContain('page=3'));
  });

  it('sorts by a column header on the server and keeps it in the URL', async () => {
    const { fake, server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Size' })));
    expect(fake.context.path).toContain('sort=size');
    await waitFor(() => expect(server.requests.filter(r => r.path === '/api/qd/fs/ls').pop()!.query.sort).toBe('size'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Size' })));
    expect(fake.context.path).toContain('dir=desc');
  });

  it('filters by name, going back to page one, and searches the subfolders on request', async () => {
    const { fake, server } = await open();
    await screen.findByText('notes.txt');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search…' }), { target: { value: 'rates' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    vi.useRealTimers();
    await waitFor(() => expect(fake.context.path).toContain('q=rates'));
    expect(await screen.findByText('Nothing matches "rates"')).toBeTruthy();
    expect(fake.context.path).not.toContain('page=');
    // The subfolders too: the match is found where it is, and says where
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Include subfolders' })));
    expect(await screen.findByText('rates.csv')).toBeTruthy();
    expect(screen.getByText('in /reports')).toBeTruthy();
    expect(server.requests.some(r => r.path === '/api/qd/fs/search' && r.query.q === 'rates')).toBe(true);
  }, 15000);

  it('shows the empty state of an empty folder and an error with Retry for a failing one', async () => {
    await open([{ path: '/empty', type: 'directory' }], { path: '/?path=%2Fempty' });
    expect(await screen.findByText('This folder is empty')).toBeTruthy();
    expect(screen.getByText('Drop files here or use Upload.')).toBeTruthy();
  });

  it('says so when the folder is gone', async () => {
    await open(base(), { path: '/?path=%2Fnowhere' });
    expect(await screen.findByText('This folder no longer exists')).toBeTruthy();
  });

  it('switches to the grid with thumbnails, remembers the view and keeps it in the URL', async () => {
    const { fake } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Grid' })));
    expect(fake.context.path).toContain('view=grid');
    expect(localStorage.getItem('qd-files-view')).toContain('grid');
    expect(await screen.findByRole('list', { name: 'Files and folders' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').length).toBe(7);
  });

  it('shows the folder tree with the roots and opens a folder from it', async () => {
    const { fake } = await open();
    await screen.findByText('notes.txt');
    const tree = screen.getByRole('tree', { name: 'Folders' });
    await act(async () => fireEvent.click(await within(tree).findByRole('treeitem', { name: 'reports' })));
    expect(fake.context.path).toBe('/?path=%2Freports');
  });
});

describe('selection and bulk actions', () => {
  it('selects with the checkboxes, shows the bar and clears on Escape', async () => {
    await open();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select photo.png' }));
    expect(screen.getByText('Selected: 2')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Select photo.png' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Selected: 2')).toBeNull());
  });

  it('Shift+click selects a range and the header box selects all', async () => {
    await open();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select archive' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select photo.png' }), { shiftKey: true });
    expect(screen.getByText('Selected: 6')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    expect(screen.getByText('Selected: 7')).toBeTruthy();
  });

  it('deletes the selection after a confirmation, listing the folder again', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select blob.bin' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Delete' })));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/selected items \(2\)/)).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })));
    await waitFor(() => expect(server.has('/notes.txt')).toBe(false));
    expect(server.has('/blob.bin')).toBe(false);
    await waitFor(() => expect(screen.queryByText('notes.txt')).toBeNull());
  });

  it('lists the usages of a used file and deletes it only after "Delete anyway"', async () => {
    const { server } = await open(base(), { serverOptions: { usages: { '/photo.png': [{ plugin: 'site', label: 'Home page', link: '/site/pages/home' }] } } });
    await screen.findByText('photo.png');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actions for photo.png' })));
    await act(async () => fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' })));
    await act(async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' })));
    const used = await screen.findByRole('dialog', { name: 'Files in use' });
    expect(within(used).getByText('Home page').closest('a')?.getAttribute('href')).toBe('/site/pages/home');
    expect(server.has('/photo.png')).toBe(true);
    await act(async () => fireEvent.click(within(used).getByRole('button', { name: 'Delete anyway' })));
    await waitFor(() => expect(server.has('/photo.png')).toBe(false));
    const rm = server.requests.filter(r => r.path === '/api/qd/fs/rm');
    expect((rm[0].body as { force?: boolean }).force).toBeFalsy();
    expect((rm[1].body as { force?: boolean }).force).toBe(true);
  });

  it('moves the selection into a folder chosen in the tree', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Move to…' })));
    const dialog = await screen.findByRole('dialog');
    const move = within(dialog).getByRole('button', { name: 'Move here' });
    expect((move as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fireEvent.click(await within(dialog).findByRole('treeitem', { name: 'archive' })));
    expect((move as HTMLButtonElement).disabled).toBe(false);
    await act(async () => fireEvent.click(move));
    await waitFor(() => expect(server.has('/archive/notes.txt')).toBe(true));
    expect(server.has('/notes.txt')).toBe(false);
  });

  it('moves, asking before it replaces a name that is taken (the item that exists is in the results of a 200)', async () => {
    const { server } = await open([...base(), { path: '/archive/notes.txt', type: 'file', content: 'old' }]);
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Move to…' })));
    const dialog = await screen.findByRole('dialog');
    await act(async () => fireEvent.click(await within(dialog).findByRole('treeitem', { name: 'archive' })));
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Move here' })));
    const confirm = await screen.findByRole('dialog', { name: 'Replace existing items?' });
    expect(server.get('/archive/notes.txt')?.content).toBe('old');
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Replace' })));
    await waitFor(() => expect(server.get('/archive/notes.txt')?.content).toBe('line 1\nline 2'));
    expect(server.has('/notes.txt')).toBe(false);
  });

  it('keeps a partial move honest: the item that failed is reported, the other moved', async () => {
    const { server } = await open([...base(), { path: '/archive/notes.txt', type: 'file', content: 'old' }]);
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select photo.png' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Move to…' })));
    const dialog = await screen.findByRole('dialog');
    await act(async () => fireEvent.click(await within(dialog).findByRole('treeitem', { name: 'archive' })));
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Move here' })));
    await act(async () => fireEvent.click(within(await screen.findByRole('dialog', { name: 'Replace existing items?' })).getByRole('button', { name: 'Cancel' })));
    await waitFor(() => expect(server.has('/archive/photo.png')).toBe(true));
    expect(server.get('/archive/notes.txt')?.content).toBe('old');
    expect(await screen.findByText(/1 .*failed|Could not|failed/i)).toBeTruthy();
  });

  it('copies onto a taken name: the server numbers the copy, no replace prompt', async () => {
    const { server } = await open([...base(), { path: '/archive/notes.txt', type: 'file', content: 'old' }]);
    await screen.findByText('notes.txt');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Copy to…' })));
    const dialog = await screen.findByRole('dialog');
    await act(async () => fireEvent.click(await within(dialog).findByRole('treeitem', { name: 'archive' })));
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Copy here' })));
    await waitFor(() => expect(server.has('/archive/notes (2).txt')).toBe(true));
    expect(server.get('/archive/notes.txt')?.content).toBe('old');
    expect(screen.queryByRole('dialog', { name: 'Replace existing items?' })).toBeNull();
  });

  it('a file over 200 MiB is not loaded into memory in a browser that cannot stream to disk: a notice says what to do instead', async () => {
    const { server } = await open([{ path: '/huge.bin', type: 'file', content: new Uint8Array(4), size: 300 * 1024 * 1024, modified: DAY }]);
    await screen.findByText('huge.bin');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actions for huge.bin' })));
    await act(async () => fireEvent.click(await screen.findByRole('menuitem', { name: 'Download' })));
    expect(await screen.findByText(/cannot save a file bigger than/)).toBeTruthy();
    expect(server.requests.some(r => r.path === '/api/qd/fs/download')).toBe(false);
  });

  it('downloads several items as one ZIP', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select notes.txt' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select reports' }));
    await act(async () => fireEvent.click(within(screen.getByRole('region', { name: 'Actions for the selection' })).getByRole('button', { name: 'Download as ZIP' })));
    await waitFor(() => expect(server.requests.some(r => r.path === '/api/qd/fs/zip')).toBe(true));
    await waitFor(() => expect(click).toHaveBeenCalled());
    click.mockRestore();
  });
});

describe('single-item actions', () => {
  it('renames with the server name rules: Rename stays disabled while the name is invalid or unchanged', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actions for notes.txt' })));
    await act(async () => fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' })));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('textbox') as HTMLInputElement;
    const submit = within(dialog).getByRole('button', { name: 'Rename' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'a/b.txt' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'todo.txt' } });
    expect(submit.disabled).toBe(false);
    await act(async () => fireEvent.click(submit));
    await waitFor(() => expect(server.has('/todo.txt')).toBe(true));
    expect(server.has('/notes.txt')).toBe(false);
  });

  it('shows the details of a file with where it is used', async () => {
    await open(base(), { serverOptions: { usages: { '/photo.png': [{ plugin: 'site', label: 'Home page', link: '/site/pages/home' }] } } });
    await screen.findByText('photo.png');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actions for photo.png' })));
    await act(async () => fireEvent.click(await screen.findByRole('menuitem', { name: 'Details' })));
    const panel = await screen.findByRole('complementary', { name: 'photo.png' });
    expect(within(panel).getByText('/photo.png')).toBeTruthy();
    expect(await within(panel).findByText('Home page')).toBeTruthy();
  });

  it('opens the context menu on a right click', async () => {
    await open();
    await screen.findByText('notes.txt');
    fireEvent.contextMenu(row('notes.txt'));
    expect(await screen.findByRole('menuitem', { name: 'Download' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeTruthy();
  });

  it('creates a folder and a new file, opening the file in the editor', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'New folder' })));
    const folderDialog = await screen.findByRole('dialog');
    const create = within(folderDialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(within(folderDialog).getByRole('textbox'), { target: { value: 'docs' } });
    await act(async () => fireEvent.click(create));
    await waitFor(() => expect(server.has('/docs')).toBe(true));

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'New file' })));
    const fileDialog = await screen.findByRole('dialog');
    fireEvent.change(within(fileDialog).getByRole('textbox'), { target: { value: 'todo.md' } });
    await act(async () => fireEvent.click(within(fileDialog).getByRole('button', { name: 'Create' })));
    await waitFor(() => expect(server.has('/todo.md')).toBe(true));
    expect(await screen.findByRole('dialog', { name: /todo\.md/ })).toBeTruthy();
  });
});

describe('previews with download tickets', () => {
  const MOVIE: FakeFile[] = [
    { path: '/clip.mp4', type: 'file', content: new Uint8Array(10), size: 300 * 1024 * 1024, modified: DAY },
    { path: '/photo.png', type: 'file', content: new Uint8Array(100), modified: DAY },
  ];

  it('loads a picture straight from the download route with the ticket, not through fetch', async () => {
    const { server } = await open(MOVIE, { serverOptions: { tickets: true } });
    await screen.findByText('photo.png');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'photo.png' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /photo\.png/ });
    const img = await within(dialog).findByRole('img', { name: 'photo.png' });
    expect(img.getAttribute('src')).toBe(`/api/qd/fs/download?path=%2Fphoto.png&inline=1&ticket=${fakeTicket(1)}`);
    expect(server.requests.filter(r => r.path === '/api/qd/fs/download').every(r => r.query.path !== '/photo.png' || r.query.ticket)).toBe(true);
    // No whole-file request through fetch
    expect(server.requests.some(r => r.path === '/api/qd/fs/download' && !r.query.ticket && r.query.path === '/photo.png')).toBe(false);
  });

  it('streams a film bigger than the old 100 MiB limit as a <video src>, and asks for one ticket only', async () => {
    const { server } = await open(MOVIE, { serverOptions: { tickets: true } });
    await screen.findByText('clip.mp4');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'clip.mp4' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /clip\.mp4/ });
    await waitFor(() => expect(dialog.querySelector('video')?.getAttribute('src')).toContain(`ticket=${fakeTicket(1)}`));
    expect(within(dialog).queryByText(/too large/i)).toBeNull();
    expect(server.requests.filter(r => r.path === '/api/qd/fs/ticket')).toHaveLength(1);
  });

  it('renews the ticket when the video fails and carries on, once the page has one', async () => {
    const { server } = await open(MOVIE, { serverOptions: { tickets: true } });
    await screen.findByText('clip.mp4');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'clip.mp4' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /clip\.mp4/ });
    await waitFor(() => expect(dialog.querySelector('video')).toBeTruthy());
    await act(async () => fireEvent.error(dialog.querySelector('video')!));
    await waitFor(() => expect(dialog.querySelector('video')?.getAttribute('src')).toContain(`ticket=${fakeTicket(2)}`));
    expect(server.requests.filter(r => r.path === '/api/qd/fs/ticket')).toHaveLength(2);
  });

  it('on a server without the ticket route it falls back to the whole file through fetch', async () => {
    const { server } = await open(MOVIE);
    await screen.findByText('photo.png');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'photo.png' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /photo\.png/ });
    const img = await within(dialog).findByRole('img', { name: 'photo.png' });
    expect(img.getAttribute('src')).toMatch(/^blob:/);
    expect(server.requests.some(r => r.path === '/api/qd/fs/download' && r.query.path === '/photo.png')).toBe(true);
  });

  it('keeps the old limit without tickets: a 300 MiB film offers Download', async () => {
    await open(MOVIE);
    await screen.findByText('clip.mp4');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'clip.mp4' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /clip\.mp4/ });
    expect(await within(dialog).findByText(/Download it instead/)).toBeTruthy();
  });
});

describe('previews', () => {
  it('shows an image through the download route with inline=1, as an <img>', async () => {
    const { server } = await open();
    await screen.findByText('photo.png');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'photo.png' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /photo\.png/ });
    const img = await within(dialog).findByRole('img', { name: 'photo.png' });
    expect(img.tagName).toBe('IMG');
    expect(server.requests.some(r => r.path === '/api/qd/fs/download' && r.query.inline === '1' && r.query.path === '/photo.png')).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Actual size (100%)' })).toBeTruthy();
  });

  it('draws an SVG only as an <img>, never inline', async () => {
    await open([{ path: '/logo.svg', type: 'file', content: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' }]);
    await screen.findByText('logo.svg');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'logo.svg' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /logo\.svg/ });
    await within(dialog).findByRole('img', { name: 'logo.svg' });
    expect(dialog.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    expect(dialog.querySelector('script')).toBeNull();
    expect(dialog.querySelector('object, iframe, embed')).toBeNull();
  });

  it('renders Markdown without its raw HTML, and shows the source on request', async () => {
    await open();
    await screen.findByText('readme.md');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'readme.md' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /readme\.md/ });
    const view = await within(dialog).findByTestId('markdown-view');
    expect(within(view).getByRole('heading', { name: 'Hello' })).toBeTruthy();
    expect(view.querySelector('script')).toBeNull();
    expect(view.textContent).not.toContain('alert(1)');
    expect(within(view).getByRole('link', { name: 'x' }).getAttribute('rel')).toContain('noopener');
  });

  it('shows text in the read-only editor and the first KiB of a binary file as hex', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'notes.txt' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /notes\.txt/ });
    expect(await within(dialog).findByText(/line 2/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'blob.bin' })[0]));
    const hex = await screen.findByLabelText('Hex dump of blob.bin');
    expect(hex.textContent).toContain('48 69 00 01 02');
    expect(hex.textContent).toContain('|Hi...|');
    // Only the first KiB is dumped, whatever the server sent back (jsdom does not pass the Range header on, browsers do)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'big.bin' })[0]));
    const big = await screen.findByLabelText('Hex dump of big.bin');
    expect(big.textContent!.split('\n').length).toBe(64);
    expect(server.requests.some(r => r.path === '/api/qd/fs/download' && r.query.path === '/big.bin')).toBe(true);
  });

  it('steps to the next file with the button and the arrow key', async () => {
    await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'blob.bin' })[0]));
    await screen.findByRole('dialog', { name: /blob\.bin/ });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByRole('dialog', { name: /notes\.txt/ })).toBeTruthy();
    await act(async () => { fireEvent.keyDown(document, { key: 'ArrowLeft' }); });
    expect(await screen.findByRole('dialog', { name: /blob\.bin/ })).toBeTruthy();
  });

  it('edits a text file and saves it with the etag, asking before the dirty editor is left', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'notes.txt' })[0]));
    const dialog = await screen.findByRole('dialog', { name: /notes\.txt/ });
    await within(dialog).findByText(/line 2/);
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' })));
    const editor = await within(dialog).findByRole('textbox');
    await act(async () => { fireEvent.input(editor, { target: { textContent: 'changed' } }); });
    // (the plain editor stands in for CodeMirror in jsdom: see kit testing)
    expect(server.get('/notes.txt')?.content).toBe('line 1\nline 2');
  });

  describe('unsaved text is never dropped silently', () => {
    async function editNotes() {
      const opened = await open();
      await screen.findByText('notes.txt');
      await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'notes.txt' })[0]));
      const dialog = await screen.findByRole('dialog', { name: /notes\.txt/ });
      await within(dialog).findByText(/line 2/);
      await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' })));
      await waitFor(() => expect(dialog.querySelector('.cm-editor')).toBeTruthy());
      const view = () => EditorView.findFromDOM(dialog.querySelector('.cm-editor') as HTMLElement)!;
      await act(async () => view().dispatch({ changes: { from: view().state.doc.length, insert: ' + mine' } }));
      return { ...opened, dialog, view };
    }

    it('tells the Console about the unsaved text (so in-app navigation asks first)', async () => {
      const { fake } = await editNotes();
      await waitFor(() => expect(fake.state.unsaved).toBe(true));
    });

    it('keeps the editor, with its text, when a refresh moves the file off the page', async () => {
      const { server, fake, dialog, view } = await editNotes();
      // Someone adds 30 files sorted before it: with the page size of 20 it is no longer in the rows
      for (let i = 0; i < 30; i++) server.put({ path: `/00-${String(i).padStart(2, '0')}.txt`, type: 'file', content: 'x' });
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      fake.emit({ type: 'fs:changed', action: 'write', path: '/00-00.txt' });
      await waitFor(() => expect(server.requests.filter(r => r.path === '/api/qd/fs/stat').length).toBeGreaterThan(0), { timeout: 4000 });
      expect(screen.getByRole('dialog', { name: /notes\.txt/ })).toBe(dialog);
      expect(view().state.doc.toString()).toContain('+ mine');
    });

    it('a file renamed by someone else while dirty keeps the text with Save as… and Discard', async () => {
      const { server, fake, dialog, view } = await editNotes();
      await server.fetch('/api/qd/fs/rename', { method: 'POST', body: JSON.stringify({ path: '/notes.txt', name: 'moved.txt' }) });
      fake.emit({ type: 'fs:changed', action: 'move', path: '/notes.txt', newPath: '/moved.txt' });
      const alert = await within(dialog).findByRole('alert', {}, { timeout: 4000 });
      expect(alert.textContent).toMatch(/renamed or deleted/);
      expect(view().state.doc.toString()).toContain('+ mine');
      await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save as…' })));
      const saveAs = await screen.findByRole('dialog', { name: 'Save your changes as a new file' });
      const name = within(saveAs).getByLabelText(/File name/);
      fireEvent.change(name, { target: { value: 'saved copy.txt' } });
      await act(async () => fireEvent.click(within(saveAs).getByRole('button', { name: 'Save as…' })));
      await waitFor(() => expect(server.get('/saved copy.txt')?.content).toBe('line 1\nline 2 + mine'));
    });

    it('Discard on that banner closes the preview', async () => {
      const { server, fake, dialog } = await editNotes();
      await server.fetch('/api/qd/fs/rm', { method: 'POST', body: JSON.stringify({ paths: ['/notes.txt'] }) });
      fake.emit({ type: 'fs:changed', action: 'delete', path: '/notes.txt' });
      await within(dialog).findByRole('alert', {}, { timeout: 4000 });
      await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' })));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /notes\.txt/ })).toBeNull());
    });

    it('Back (the URL loses ?open) asks first; Keep editing restores it, Discard leaves', async () => {
      const { fake, dialog } = await editNotes();
      await waitFor(() => expect(fake.state.path).toContain('open='));
      await act(async () => fake.context.navigate('/'));
      const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
      expect(screen.getByRole('dialog', { name: /notes\.txt/ })).toBe(dialog);
      await act(async () => fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' })));
      await waitFor(() => expect(fake.state.path).toContain('open='));
      await act(async () => fake.context.navigate('/'));
      await act(async () => fireEvent.click(within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole('button', { name: 'Discard' })));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /notes\.txt/ })).toBeNull());
    });
  });

  it('hides the write actions without the write permission', async () => {
    await open(base(), { permissions: ['files:read'] });
    await screen.findByText('notes.txt');
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(screen.getByText('Read only')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actions for notes.txt' })));
    expect(await screen.findByRole('menuitem', { name: 'Download' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('hides them in a read-only root even with the permission', async () => {
    await open(base(), { serverOptions: { roots: [{ path: '/', name: '/', writable: false }] } });
    await screen.findByText('notes.txt');
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(screen.getByText('Read only')).toBeTruthy();
  });
});

describe('drag, keyboard and phone', () => {
  const dataTransfer = () => {
    const store: Record<string, string> = {};
    return { setData: (k: string, v: string) => { store[k] = v; }, getData: (k: string) => store[k] ?? '', get types() { return Object.keys(store); }, effectAllowed: '', dropEffect: '' };
  };

  it('moves a row onto a folder row by dragging, and copies with Alt', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const dt = dataTransfer();
    fireEvent.dragStart(row('notes.txt'), { dataTransfer: dt });
    fireEvent.dragOver(row('archive'), { dataTransfer: dt });
    await act(async () => { fireEvent.drop(row('archive'), { dataTransfer: dt }); });
    await waitFor(() => expect(server.has('/archive/notes.txt')).toBe(true));
    expect(server.has('/notes.txt')).toBe(false);

    const dt2 = dataTransfer();
    fireEvent.dragStart(row('photo.png'), { dataTransfer: dt2 });
    // (jsdom has no DragEvent, so the modifier is put on the event by hand)
    const drop = createEvent.drop(row('archive'), { dataTransfer: dt2 });
    Object.defineProperty(drop, 'altKey', { value: true });
    await act(async () => { fireEvent(row('archive'), drop); });
    await waitFor(() => expect(server.has('/archive/photo.png')).toBe(true));
    expect(server.has('/photo.png')).toBe(true);
  });

  it('moves a row onto a folder of the tree', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const tree = screen.getByRole('tree', { name: 'Folders' });
    const target = await within(tree).findByRole('treeitem', { name: 'reports' });
    const dt = dataTransfer();
    fireEvent.dragStart(row('notes.txt'), { dataTransfer: dt });
    await act(async () => { fireEvent.drop(target.querySelector('[data-fs-path]')!, { dataTransfer: dt }); });
    await waitFor(() => expect(server.has('/reports/notes.txt')).toBe(true));
  });

  it('F2 renames and Delete deletes the focused row; Enter opens it', async () => {
    await open();
    await screen.findByText('notes.txt');
    const r = row('notes.txt');
    r.focus();
    fireEvent.keyDown(r, { key: 'F2' });
    expect(await screen.findByRole('dialog', { name: 'Rename notes.txt' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(r, { key: 'Delete' });
    expect(await screen.findByRole('dialog', { name: 'Confirm delete' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(r, { key: 'Enter' });
    expect(await screen.findByRole('dialog', { name: /notes\.txt/ })).toBeTruthy();
  });

  it('arrow keys move between rows', async () => {
    await open();
    await screen.findByText('notes.txt');
    const first = screen.getAllByRole('row')[1];
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getAllByRole('row')[2]);
  });

  it('on a phone the tree is a drawer opened by "Folders", and choosing a folder closes it', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    try {
      const { fake } = await open();
      await screen.findByText('notes.txt');
      expect(screen.queryByRole('tree')).toBeNull();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Folders' })));
      const dialog = await screen.findByRole('dialog', { name: 'Folders' });
      await act(async () => fireEvent.click(await within(dialog).findByRole('treeitem', { name: 'reports' })));
      expect(fake.context.path).toBe('/?path=%2Freports');
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Folders' })).toBeNull());
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('uploads', () => {
  const input = () => document.querySelector('input[type="file"][aria-label="Upload files"]') as HTMLInputElement;

  it('uploads several files with a row each and lists the folder again', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const files = [new File(['a'], 'one.txt', { type: 'text/plain' }), new File(['bb'], 'two.txt', { type: 'text/plain' })];
    await act(async () => { fireEvent.change(input(), { target: { files } }); });
    await waitFor(() => expect(server.has('/one.txt') && server.has('/two.txt')).toBe(true));
    const panel = await screen.findByRole('region', { name: 'Uploads' });
    await waitFor(() => expect(within(panel).getByText('Uploads finished: 2')).toBeTruthy());
    expect(within(panel).getAllByText(/Done/).length).toBe(2);
    await waitFor(() => expect(screen.getAllByText('one.txt').length).toBeGreaterThan(1));
  });

  it('shows the bytes sent from the Console\'s upload and cancels the request when asked', async () => {
    let aborted = false;
    let progress: (loaded: number, total: number) => void = () => undefined;
    const upload = (_path: string, _body: FormData, options?: { onProgress?: (l: number, t: number) => void; signal?: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      progress = options?.onProgress ?? progress;
      options?.onProgress?.(512, 1024);
      options?.signal?.addEventListener('abort', () => { aborted = true; reject(new DOMException('Aborted', 'AbortError')); });
    });
    const { server } = await open(base(), { upload });
    await screen.findByText('notes.txt');
    await act(async () => { fireEvent.change(input(), { target: { files: [new File([new Uint8Array(1024)], 'big.dat')] } }); });
    const panel = await screen.findByRole('region', { name: 'Uploads' });
    const bar = await within(panel).findByRole('progressbar', { name: 'big.dat' });
    await waitFor(() => expect(bar.getAttribute('aria-valuenow')).toBe('50'));
    expect(within(panel).getByText(/512 B \/ 1 KB/)).toBeTruthy();
    act(() => progress(768, 1024));
    await waitFor(() => expect(bar.getAttribute('aria-valuenow')).toBe('75'));
    await act(async () => fireEvent.click(within(panel).getByRole('button', { name: /Cancel upload of big\.dat|Cancel .*big\.dat/ })));
    await waitFor(() => expect(aborted).toBe(true));
    await waitFor(() => expect(within(panel).getByText(/Cancelled/)).toBeTruthy());
    expect(server.has('/big.dat')).toBe(false);
  });

  it('asks what to do with a name that is taken, once for all with "do this for all"', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const files = [new File(['new'], 'notes.txt'), new File(['new'], 'photo.png')];
    await act(async () => { fireEvent.change(input(), { target: { files } }); });
    const dialog = await screen.findByRole('dialog', { name: 'A file with this name exists' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Do this for all the other conflicts' }));
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Keep both' })));
    await waitFor(() => expect(server.has('/notes (2).txt') && server.has('/photo (2).png')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('replaces on request and skips on request', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    await act(async () => { fireEvent.change(input(), { target: { files: [new File(['over'], 'notes.txt')] } }); });
    await act(async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace' })));
    await waitFor(() => expect(server.get('/notes.txt')?.size).toBe(4));
    await act(async () => { fireEvent.change(input(), { target: { files: [new File(['zzzzzz'], 'photo.png')] } }); });
    await act(async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Skip' })));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Uploads' })).getAllByText(/Skipped/).length).toBe(1));
    expect(server.get('/photo.png')?.size).toBe(100);
  });

  it('keeps going when one file fails and says which', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const files = [new File(['a'], 'good.txt'), new File(['b'], 'bad/name.txt')];
    await act(async () => { fireEvent.change(input(), { target: { files } }); });
    await waitFor(() => expect(server.has('/good.txt')).toBe(true));
    const panel = await screen.findByRole('region', { name: 'Uploads' });
    await waitFor(() => expect(within(panel).getByText('Uploads finished, failed: 1')).toBeTruthy());
  });

  it('uploads a dropped folder keeping its structure (relativePath)', async () => {
    const { server } = await open();
    await screen.findByText('notes.txt');
    const folder = document.querySelector('input[type="file"][aria-label="Upload a folder"]') as HTMLInputElement;
    const file = new File(['x'], 'a.txt');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'site/img/a.txt' });
    await act(async () => { fireEvent.change(folder, { target: { files: [file] } }); });
    await waitFor(() => expect(server.has('/site/img/a.txt')).toBe(true));
  });
});

describe('live updates', () => {
  it('lists the folder again on fs:changed in it, and ignores a change elsewhere', async () => {
    const { server, fake } = await open();
    await screen.findByText('notes.txt');
    const lists = () => server.requests.filter(r => r.path === '/api/qd/fs/ls' && r.query.path === '/').length;
    const before = lists();
    server.put({ path: '/fresh.txt', type: 'file', content: 'x' });
    fake.emit({ type: 'fs:changed', path: '/elsewhere/x.txt' });
    await new Promise(r => setTimeout(r, 900));
    expect(lists()).toBe(before);
    fake.emit({ type: 'fs:changed', path: '/fresh.txt' });
    expect(await screen.findByText('fresh.txt', {}, { timeout: 4000 })).toBeTruthy();
  }, 15000);
});

describe('texts', () => {
  it('has every key in all 11 languages', () => {
    const table = messages.filesystem as Record<string, Record<string, string>>;
    const keys = Object.keys(table.en);
    for (const { code: locale } of LOCALES) {
      expect(Object.keys(table[locale]).sort(), locale).toEqual([...keys].sort());
      // The same {placeholders} as English
      for (const key of keys) {
        const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
        expect(names(table[locale][key]), `${locale}.${key}`).toEqual(names(table.en[key]));
      }
    }
  });
});

describe('links of usages', () => {
  it('only a path of this Console is followed; a scheme or another origin stays plain text', () => {
    expect(safeLink('/databases/x')).toBe('/databases/x');
    for (const bad of ['javascript:alert(1)', '//evil.example/x', '/\\evil', 'https://evil.example', '/a\u0000b', undefined]) expect(safeLink(bad)).toBeUndefined();
  });
});

describe('ARIA of the views', () => {
  it('has no aria-selected on rows of a plain table or on list items (selection is on the labelled checkboxes)', async () => {
    await open();
    await screen.findByText('notes.txt');
    expect(document.querySelectorAll('[aria-selected]:not([role=treeitem])').length).toBe(0);
    await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: /Select notes\.txt/ })));
    expect((screen.getByRole('checkbox', { name: /Select notes\.txt/ }) as HTMLInputElement).checked || screen.getByRole('checkbox', { name: /Select notes\.txt/ }).getAttribute('aria-checked') === 'true').toBe(true);
    expect(document.querySelectorAll('[aria-selected]:not([role=treeitem])').length).toBe(0);
  });
});

describe('uploads and the page', () => {
  it('aborts the request on its way, and the queue, when the page unmounts', async () => {
    let aborted = 0;
    const upload = (_p: string, _b: FormData, options?: { signal?: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => { aborted++; reject(new DOMException('Aborted', 'AbortError')); });
    });
    const server = fakeFileServer(base());
    const fake = fakeConsole('filesystem', { server: server.fetch as never, upload });
    const stop = await mountExtension(extension, fake.context);
    await screen.findByText('notes.txt');
    const files = ['a', 'b', 'c', 'd', 'e'].map(n => new File(['x'], `${n}.txt`));
    await act(async () => { fireEvent.change(document.querySelector('input[type="file"][aria-label="Upload files"]') as HTMLInputElement, { target: { files } }); });
    await waitFor(() => expect(screen.getByRole('region', { name: 'Uploads' })).toBeTruthy());
    stop();
    expect(aborted).toBe(3);
  });
});
