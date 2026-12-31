// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeFileServer, type FakeFile } from '../testing';
import { FilePicker, type FilePickerProps } from './FilePicker';
import { stubBrowser } from './testSetup';
import type { PickedFile } from './types';

beforeEach(stubBrowser);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FILES: FakeFile[] = [
  { path: '/pics', type: 'directory' },
  { path: '/docs', type: 'directory' },
  { path: '/pics/cat.png', type: 'file', size: 2048, content: new Uint8Array(2048) },
  { path: '/pics/dog.jpg', type: 'file', size: 4096, content: new Uint8Array(4096) },
  { path: '/pics/clip.mp4', type: 'file', size: 9000, content: new Uint8Array(10) },
  { path: '/docs/readme.md', type: 'file', content: '# hi' },
  { path: '/top.txt', type: 'file', content: 'top' },
];

function mount(props: Partial<FilePickerProps> = {}, files: FakeFile[] = FILES, server = fakeFileServer(files)) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const utils = render(<FilePicker open onClose={onClose} onPick={onPick} fetch={server.fetch} canWrite {...props} />);
  return { ...utils, server, onPick, onClose };
}

const dialog = () => screen.getByRole('dialog');
const options = () => within(screen.getByRole('listbox', { name: 'Files' })).getAllByRole('option');
const names = () => options().map(o => o.getAttribute('aria-label'));
const ready = async () => { await screen.findByRole('listbox', { name: 'Files' }); };

describe('FilePicker', () => {
  it('shows the notice it is given above the files, and none otherwise', async () => {
    mount({ notice: 'This file becomes public.' });
    await ready();
    expect(within(dialog()).getByTestId('file-picker-notice').textContent).toBe('This file becomes public.');
    cleanup();
    mount();
    await ready();
    expect(screen.queryByTestId('file-picker-notice')).toBeNull();
  });

  it('renders nothing while closed and opens at the first root with folders first', async () => {
    const closed = mount({ open: false });
    expect(screen.queryByRole('dialog')).toBeNull();
    closed.unmount();
    mount();
    await ready();
    expect(names()).toEqual(['Open folder docs', 'Open folder pics', 'top.txt, 3 B']);
    expect(screen.getByRole('dialog', { name: 'Choose a file' })).toBeTruthy();
    expect(screen.getByRole('tree', { name: 'Folders' })).toBeTruthy();
  });

  it('opens a folder with a click, shows the way in the location bar and goes up', async () => {
    mount();
    await ready();
    fireEvent.click(screen.getByRole('option', { name: 'Open folder pics' }));
    await waitFor(() => expect(names()).toContain('cat.png, 2 KB'));
    const nav = screen.getByRole('navigation', { name: 'Location' });
    expect(within(nav).getByRole('button', { name: 'pics' }).getAttribute('aria-current')).toBe('location');
    fireEvent.click(within(nav).getByRole('button', { name: 'Up one level' }));
    await waitFor(() => expect(names()).toContain('top.txt, 3 B'));
  });

  it('Choose stays disabled until a file is selected; then it gives back the file’s details', async () => {
    const { onPick, server } = mount({ startPath: '/pics' });
    await ready();
    const choose = screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement;
    expect(choose.disabled).toBe(true);
    fireEvent.click(screen.getByRole('option', { name: 'cat.png, 2 KB' }));
    expect(choose.disabled).toBe(false);
    fireEvent.click(choose);
    expect(onPick).toHaveBeenCalledWith([{ path: '/pics/cat.png', name: 'cat.png', size: 2048, mime: 'image/png', etag: server.get('/pics/cat.png')!.etag }] satisfies PickedFile[]);
  });

  it('a double click (or Enter) chooses the file at once when only one is wanted', async () => {
    const { onPick } = mount({ startPath: '/pics' });
    await ready();
    fireEvent.doubleClick(screen.getByRole('option', { name: 'dog.jpg, 4 KB' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0][0].path).toBe('/pics/dog.jpg');
  });

  it('single choice replaces the selection; multiple keeps several, also across folders, and counts them', async () => {
    const single = mount({ startPath: '/pics' });
    await ready();
    fireEvent.click(screen.getByRole('option', { name: 'cat.png, 2 KB' }));
    fireEvent.click(screen.getByRole('option', { name: 'dog.jpg, 4 KB' }));
    expect(screen.getByRole('option', { name: 'cat.png, 2 KB' }).getAttribute('aria-selected')).toBe('false');
    single.unmount();

    const { onPick } = mount({ startPath: '/pics', multiple: true });
    await ready();
    expect(screen.getByRole('listbox', { name: 'Files' }).getAttribute('aria-multiselectable')).toBe('true');
    fireEvent.click(screen.getByRole('option', { name: 'cat.png, 2 KB' }));
    fireEvent.click(screen.getByRole('option', { name: 'dog.jpg, 4 KB' }));
    const nav = screen.getByRole('navigation', { name: 'Location' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Up one level' }));
    await waitFor(() => expect(names()).toContain('top.txt, 3 B'));
    fireEvent.click(screen.getByRole('option', { name: 'top.txt, 3 B' }));
    expect(screen.getByText('3 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose 3 files' }));
    expect(onPick.mock.calls[0][0].map((f: PickedFile) => f.path).sort()).toEqual(['/pics/cat.png', '/pics/dog.jpg', '/top.txt']);
  });

  it('preselects the files already chosen and opens their folder', async () => {
    mount({ value: ['/pics/dog.jpg'] });
    await ready();
    await waitFor(() => expect(screen.getByRole('option', { name: 'dog.jpg, 4 KB' }).getAttribute('aria-selected')).toBe('true'));
  });

  describe('kind and accept', () => {
    it('asks the server for the kind and dims what accept does not allow', async () => {
      const { server } = mount({ startPath: '/pics', kind: 'image', accept: ['.png'] });
      await ready();
      expect(server.requests.some(r => r.path === '/api/qd/fs/ls' && r.query.kind === 'image')).toBe(true);
      const jpg = screen.getByRole('option', { name: 'dog.jpg, 4 KB' });
      expect(jpg.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(jpg);
      expect((screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.doubleClick(jpg);
    });

    it('shows a friendly empty state when nothing in the folder fits', async () => {
      mount({ startPath: '/docs', kind: 'image' });
      expect(await screen.findByText('No matching files in this folder')).toBeTruthy();
    });
  });

  it('searches the folder and everything below it, and says where each result is', async () => {
    const { server } = mount();
    await ready();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search in this folder and below' }), { target: { value: 'cat' } });
    await waitFor(() => expect(server.requests.some(r => r.path === '/api/qd/fs/search' && r.query.q === 'cat')).toBe(true));
    await waitFor(() => expect(names()).toEqual(['cat.png, 2 KB']));
    expect(within(screen.getByRole('option')).getByText('in /pics')).toBeTruthy();
  });

  it('says so when a search finds nothing', async () => {
    mount();
    await ready();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search in this folder and below' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('Nothing matches “zzz”')).toBeTruthy();
  });

  it('pages a big folder (page and size go to the server) and keeps the rows while the next page loads', async () => {
    const many: FakeFile[] = Array.from({ length: 60 }, (_, i) => ({ path: `/big/f${String(i).padStart(2, '0')}.txt`, type: 'file' as const, content: 'x' }));
    const { server } = mount({ startPath: '/big' }, many);
    await ready();
    expect(options()).toHaveLength(24);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(server.requests.some(r => r.path === '/api/qd/fs/ls' && r.query.page === '2' && r.query.size === '24')).toBe(true));
    await waitFor(() => expect(names()[0]).toBe('f24.txt, 1 B'));
  });

  it('sorts by the chosen column and direction', async () => {
    const { server } = mount({ startPath: '/pics' });
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Ascending' }));
    await waitFor(() => expect(server.requests.some(r => r.query.dir === 'desc')).toBe(true));
    await waitFor(() => expect(names()[0]).toBe('dog.jpg, 4 KB'));
  });

  it('switches between the grid and the list, and remembers it', async () => {
    mount({ startPath: '/pics' });
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('qd-files-picker-view')).toBe('list');
    localStorage.removeItem('qd-files-picker-view');
  });

  describe('keyboard', () => {
    it('arrows move the focus, Enter opens a folder or chooses, Space selects, Escape closes', async () => {
      const { onClose, onPick } = mount({ startPath: '/' });
      await ready();
      const first = options()[0];
      first.focus();
      fireEvent.keyDown(first, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(options()[1]);
      fireEvent.keyDown(options()[1], { key: 'End' });
      expect(document.activeElement).toBe(options()[2]);
      fireEvent.keyDown(options()[2], { key: ' ' });
      expect(options()[2].getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(options()[2], { key: 'Enter' });
      expect(onPick).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(options()[0], { key: 'Enter' });
      await waitFor(() => expect(names()).toEqual(['readme.md, 4 B']));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalled();
    });

    it('only one option is in the tab order (roving focus)', async () => {
      mount();
      await ready();
      expect(options().filter(o => o.tabIndex === 0)).toHaveLength(1);
    });

    it('focus goes back to the opener when the dialog closes', async () => {
      function Harness() {
        const [open, setOpen] = useState(false);
        const server = useState(() => fakeFileServer(FILES))[0];
        return (<><button onClick={() => setOpen(true)}>Open picker</button><FilePicker open={open} onClose={() => setOpen(false)} onPick={() => setOpen(false)} fetch={server.fetch} /></>);
      }
      render(<Harness />);
      const opener = screen.getByRole('button', { name: 'Open picker' });
      opener.focus();
      fireEvent.click(opener);
      await ready();
      expect(dialog().contains(document.activeElement)).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.activeElement).toBe(opener);
    });
  });

  describe('upload and new folder', () => {
    it('uploads picked files into the open folder, never overwriting, and selects them', async () => {
      const { server } = mount({ startPath: '/pics', kind: 'any' });
      await ready();
      const input = within(dialog()).getByLabelText('Upload') as HTMLInputElement;
      const file = new File(['abc'], 'cat.png', { type: 'image/png' });
      await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
      await waitFor(() => expect(screen.getByText('Uploaded 1 file')).toBeTruthy());
      const upload = server.requests.find(r => r.path === '/api/qd/fs/upload')!;
      expect((upload.body as FormData).get('conflict')).toBe('rename');
      expect((upload.body as FormData).get('path')).toBe('/pics');
      expect(server.has('/pics/cat (2).png')).toBe(true);
      await waitFor(() => expect(screen.getByRole('option', { name: /cat \(2\)\.png/ }).getAttribute('aria-selected')).toBe('true'));
    });

    it('shows the bytes sent of the file on its way and cancels it on request', async () => {
      let aborted = false;
      const upload = vi.fn((_path: string, _body: FormData, options?: { onProgress?: (l: number, t: number) => void; signal?: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
        options?.onProgress?.(1, 4);
        options?.signal?.addEventListener('abort', () => { aborted = true; reject(new DOMException('Aborted', 'AbortError')); });
      }));
      mount({ startPath: '/pics', kind: 'any', upload });
      await ready();
      const input = within(dialog()).getByLabelText('Upload') as HTMLInputElement;
      await act(async () => { fireEvent.change(input, { target: { files: [new File(['abcd'], 'cat.png', { type: 'image/png' })] } }); });
      const bar = await screen.findByRole('progressbar', { name: 'cat.png' });
      expect(bar.getAttribute('aria-valuenow')).toBe('25');
      expect(screen.getByText(/1 B \/ 4 B/)).toBeTruthy();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' })));
      await waitFor(() => expect(aborted).toBe(true));
      await waitFor(() => expect(screen.getByText('cat.png: Cancelled')).toBeTruthy());
    });

    it('refuses a type outside the kind before sending anything', async () => {
      const { server } = mount({ startPath: '/pics', kind: 'image' });
      await ready();
      const input = within(dialog()).getByLabelText('Upload') as HTMLInputElement;
      await act(async () => { fireEvent.change(input, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } }); });
      expect(await screen.findByText('notes.txt is not an accepted type')).toBeTruthy();
      expect(server.requests.some(r => r.path === '/api/qd/fs/upload')).toBe(false);
    });

    it('uploads files dropped on the folder and shows the drop target while dragging', async () => {
      const { server } = mount({ startPath: '/pics' });
      await ready();
      const area = screen.getByRole('listbox', { name: 'Files' }).closest('section')!;
      const file = new File(['x'], 'new.png', { type: 'image/png' });
      const dataTransfer = { types: ['Files'], files: [file] };
      fireEvent.dragEnter(area, { dataTransfer });
      expect(screen.getByText('Drop files to upload to pics')).toBeTruthy();
      await act(async () => { fireEvent.drop(area, { dataTransfer }); });
      await waitFor(() => expect(server.has('/pics/new.png')).toBe(true));
      expect(screen.queryByText('Drop files to upload to pics')).toBeNull();
    });

    it('a failed upload is listed with its reason', async () => {
      const server = fakeFileServer(FILES);
      const original = server.fetch;
      server.fetch = (path, init) => (path.includes('/upload') ? Promise.resolve(new Response(JSON.stringify({ error: 'disk full', code: 'internal' }), { status: 500 })) : original(path, init));
      mount({ startPath: '/pics' }, FILES, server);
      await ready();
      await act(async () => { fireEvent.change(within(dialog()).getByLabelText('Upload'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } }); });
      expect(await screen.findByText('a.png: disk full')).toBeTruthy();
    });

    it('read-only users can choose but not upload or create folders', async () => {
      mount({ startPath: '/pics', canWrite: false });
      await ready();
      expect(screen.queryByLabelText('Upload')).toBeNull();
      expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
      expect(screen.getByText('This storage is read-only: you can choose files but not upload.')).toBeTruthy();
    });

    it('a read-only root hides upload even for writers', async () => {
      const server = fakeFileServer(FILES, { roots: [{ path: '/', name: 'Archive', writable: false }] });
      mount({ startPath: '/pics' }, FILES, server);
      await ready();
      expect(screen.queryByLabelText('Upload')).toBeNull();
    });

    it('creates a folder: Create is disabled while the name is blank or invalid', async () => {
      const { server } = mount({ startPath: '/pics' });
      await ready();
      fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
      const form = screen.getAllByRole('dialog').at(-1)!;
      const create = within(form).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
      expect(create.disabled).toBe(true);
      const input = within(form).getByRole('textbox', { name: /Folder name/ });
      fireEvent.change(input, { target: { value: 'bad/name' } });
      expect(create.disabled).toBe(true);
      fireEvent.change(input, { target: { value: 'summer' } });
      expect(create.disabled).toBe(false);
      fireEvent.click(create);
      await waitFor(() => expect(server.has('/pics/summer')).toBe(true));
      expect(await screen.findByRole('option', { name: 'Open folder summer' })).toBeTruthy();
    });
  });

  it('shows the failure of a listing with Retry', async () => {
    const server = fakeFileServer(FILES);
    const original = server.fetch;
    let broken = true;
    server.fetch = (path, init) => (broken && path.includes('/ls') ? Promise.resolve(new Response('{"error":"boom"}', { status: 500 })) : original(path, init));
    mount({}, FILES, server);
    expect(await screen.findByText('Could not list this folder')).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' }).at(-1)!);
    await ready();
  });

  it('shows the tree’s roots when the server has several, and opens a folder from the tree', async () => {
    const server = fakeFileServer([{ path: '/data/a', type: 'directory' }, { path: '/data/a/x.txt', type: 'file', content: 'x' }, { path: '/media/p.png', type: 'file', content: new Uint8Array(4) }], {
      roots: [{ path: '/data', name: 'Data', writable: true }, { path: '/media', name: 'Media', writable: false }],
    });
    mount({}, [], server);
    await ready();
    const tree = screen.getByRole('tree', { name: 'Folders' });
    expect(within(tree).getByRole('treeitem', { name: 'Data' })).toBeTruthy();
    expect(within(tree).getByRole('treeitem', { name: 'Media' })).toBeTruthy();
    fireEvent.click(within(tree).getByRole('treeitem', { name: 'Media' }));
    await waitFor(() => expect(names()).toEqual(['p.png, 4 B']));
  });

  it('shows the root of the location bar once: no separator right after a root named /', async () => {
    mount({ startPath: '/pics' });
    await ready();
    const nav = screen.getByRole('navigation', { name: 'Location' });
    expect(nav.textContent).not.toMatch(/\/\s*\/|\/\/\s*pics/);
    expect(within(nav).getAllByRole('button').map(b => b.textContent)).toContain('pics');
  });
});
