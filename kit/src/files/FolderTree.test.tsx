// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeFileServer, type FakeFile } from '../testing';
import { FolderTree, ancestorsOf, type FolderTreeProps } from './FolderTree';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const FILES: FakeFile[] = [
  { path: '/a/b/c', type: 'directory' }, { path: '/a/b2', type: 'directory' }, { path: '/z', type: 'directory' }, { path: '/a/file.txt', type: 'file', content: 'x' },
];
const ROOTS = [{ path: '/', name: '/', writable: true }];

function mount(extra: Partial<FolderTreeProps> = {}, server = fakeFileServer(FILES)) {
  const onSelect = (path: string) => { selected.push(path); };
  const selected: string[] = [];
  const props: FolderTreeProps = { fetch: server.fetch, roots: ROOTS, selected: '/', onSelect, label: 'Folders', ...extra };
  const utils = render(<FolderTree {...props} />);
  return { ...utils, server, selected, rerender: (next: Partial<FolderTreeProps>) => utils.rerender(<FolderTree {...props} {...next} />) };
}
const item = (name: string) => screen.getByRole('treeitem', { name });

describe('ancestorsOf', () => {
  it('lists the folders from the top down', () => {
    expect(ancestorsOf('/a/b/c')).toEqual(['/', '/a', '/a/b', '/a/b/c']);
    expect(ancestorsOf('/')).toEqual(['/']);
  });
});

describe('FolderTree', () => {
  it('a refresh lists again every chunk shown, so a folder opened with "more" keeps its length', async () => {
    const many: FakeFile[] = Array.from({ length: 130 }, (_, i) => ({ path: `/f${String(i).padStart(3, '0')}`, type: 'directory' as const }));
    const server = fakeFileServer(many);
    const { rerender } = mount({}, server);
    await waitFor(() => expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(100));
    fireEvent.click(screen.getByRole('treeitem', { name: /30 more|more/i }));
    await waitFor(() => expect(screen.getByRole('treeitem', { name: 'f129' })).toBeTruthy());
    server.put({ path: '/f130', type: 'directory' });
    rerender({ refreshKey: 1 });
    await waitFor(() => expect(screen.getByRole('treeitem', { name: 'f130' })).toBeTruthy());
    expect(screen.getByRole('treeitem', { name: 'f129' })).toBeTruthy();
    const pages = server.requests.filter(r => r.path === '/api/qd/fs/ls' && r.query.path === '/').map(r => r.query.page);
    expect(pages.slice(-2)).toEqual(['1', '2']);
  });

  it('lists the first level of the roots (folders only) and each deeper level when it is opened', async () => {
    const { server } = mount();
    await waitFor(() => expect(screen.getByRole('treeitem', { name: 'a' })).toBeTruthy());
    expect(screen.queryByRole('treeitem', { name: 'file.txt' })).toBeNull();
    expect(server.requests.find(r => r.path === '/api/qd/fs/ls')!.query.kind).toBe('directory');
    expect(screen.queryByRole('treeitem', { name: 'b' })).toBeNull();
    fireEvent.keyDown(item('a'), { key: 'ArrowRight' });
    await waitFor(() => expect(item('b')).toBeTruthy());
    expect(item('b2')).toBeTruthy();
  });

  it('selects the folder that is clicked', async () => {
    const { selected } = mount();
    await waitFor(() => item('z'));
    fireEvent.click(item('z'));
    expect(selected).toEqual(['/z']);
  });

  it('opens the way to a folder to reveal', async () => {
    mount({ reveal: '/a/b/c', selected: '/a/b/c' });
    await waitFor(() => expect(item('c').getAttribute('aria-selected')).toBe('true'));
  });

  it('remembers which folders are open', async () => {
    const first = mount();
    await waitFor(() => item('a'));
    fireEvent.keyDown(item('a'), { key: 'ArrowRight' });
    await waitFor(() => item('b'));
    first.unmount();
    mount();
    await waitFor(() => expect(item('b')).toBeTruthy());
  });

  it('lists the loaded folders again when the refresh key changes', async () => {
    const { server, rerender } = mount();
    await waitFor(() => item('a'));
    server.put({ path: '/new', type: 'directory' });
    rerender({ refreshKey: 1 });
    await waitFor(() => expect(item('new')).toBeTruthy());
  });

  it('keeps showing a folder’s children while it is listed again', async () => {
    const { rerender } = mount();
    await waitFor(() => item('a'));
    fireEvent.keyDown(item('a'), { key: 'ArrowRight' });
    await waitFor(() => item('b'));
    rerender({ refreshKey: 1 });
    expect(item('b')).toBeTruthy();
  });

  it('offers "more folders" past 100 and loads the next chunk', async () => {
    const many: FakeFile[] = Array.from({ length: 130 }, (_, i) => ({ path: `/d${String(i).padStart(3, '0')}`, type: 'directory' as const }));
    mount({}, fakeFileServer(many));
    const more = await screen.findByRole('treeitem', { name: '30 more folders…' });
    fireEvent.click(more);
    await waitFor(() => expect(item('d129')).toBeTruthy());
    expect(screen.queryByRole('treeitem', { name: /more folders/ })).toBeNull();
  });

  it('shows several roots as the top nodes', async () => {
    const server = fakeFileServer([{ path: '/data/x', type: 'directory' }, { path: '/media/y', type: 'directory' }]);
    mount({ roots: [{ path: '/data', name: 'Data', writable: true }, { path: '/media', name: 'Media', writable: false }], selected: '/data' }, server);
    await waitFor(() => expect(item('x')).toBeTruthy());
    expect(item('Data')).toBeTruthy();
    expect(item('Media')).toBeTruthy();
    expect(item('y')).toBeTruthy();
  });
});
