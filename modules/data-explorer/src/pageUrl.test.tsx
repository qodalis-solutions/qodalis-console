// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor } from '@qodalis/console-kit/testing';
import { emptyTab, loadTabs, saveTabs, tabsStorageKey, type Tab } from './state/tabs';
import { ALL, RELATIONAL, flush, mountPage, object, source } from './tree/fixtures';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

let unmount: (() => void) | undefined;
const cleanups: (() => void)[] = [];
let page: Awaited<ReturnType<typeof mountPage>>;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  act(() => {
    unmount?.();
    while (cleanups.length) cleanups.pop()!();
  });
  unmount = undefined;
  document.body.innerHTML = '';
});

const OTHER = source('other', { dialect: 'postgres', kind: 'relational', capabilities: ALL, readOnly: true });
const listing = (...names: string[]) => ({ source: 'x', items: names.map(n => object(n)), total: names.length });
const tab = (id: string, src: string, over: Partial<Tab> = {}): Tab => ({ ...emptyTab(id, `Tab ${id}`, src), ...over });
const tabNames = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => (t.textContent ?? '').replace('Unsaved changes', ''));
const path = () => page.state.state.path;
const notices = () => page.state.state.notices.map(n => n.message);

describe('a link is read once, as an intent (the reviewer\'s I2 case)', () => {
  it('?source=A&object=x with the stored active tab on source B opens x on A, not on B, and does not touch B', async () => {
    saveTabs('1', '', { tabs: [tab('b1', 'other')], active: 'b1' });
    page = await mountPage([OTHER, RELATIONAL], { objects: url => (url.searchParams.get('source') === 'pg' ? listing('users') : listing()), browse: () => ({ success: true, source: 'pg', columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 1, size: 20, page: 1, total: 1 }), count: () => ({ count: 1, estimated: false }) }, { path: '/?source=pg&object=users' });
    unmount = page.unmount;
    await screen.findByRole('grid', { name: /^Rows of/ });
    // The object was looked up on pg, never on the stored tab's source
    const lookups = page.requests('/data-explorer/objects').map(r => new URL(r.path, 'http://s').searchParams).filter(q => q.get('q') === 'users');
    expect(lookups.map(q => q.get('source'))).toEqual(['pg']);
    expect(notices()).toEqual([]);
    expect(page.requests('/objects/browse').map(r => (r.body as { source: string }).source)).toEqual(['pg']);
    // The object tab is on pg and is the active one; the stored tab of B is still there
    expect(tabNames()).toEqual(['Tab b1', 'users']);
    await waitFor(() => expect(path()).toMatch(/^\/\?source=pg&tab=\w+$/));
    expect(path()).not.toContain('object=');
  });

  it('a source the server does not have gives one notice and no orphan tab, however often the page opens', async () => {
    page = await mountPage([RELATIONAL], {}, { path: '/?source=gone&query=select+1' });
    unmount = page.unmount;
    await flush();
    expect(notices()).toEqual(['The link names a source this server does not have: gone.']);
    expect(tabNames()).toEqual(['Query 1']);
    await waitFor(() => expect(path()).toMatch(/^\/\?source=pg&tab=\w+$/));
  });

  it('?source=&query= opens the text in a new tab once: the URL then forgets it, so a reload does not open it again', async () => {
    page = await mountPage([RELATIONAL], {}, { path: '/?source=pg&query=SELECT+42' });
    unmount = page.unmount;
    await waitFor(() => expect(tabNames()).toEqual(['Query 1', 'Query 2']));
    expect((screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT 42');
    await waitFor(() => expect(path()).not.toContain('query='));
    await flush(350);
    act(() => unmount?.());
    page = await mountPage([RELATIONAL], {}, { path: page.state.state.path });
    unmount = page.unmount;
    expect(tabNames()).toEqual(['Query 1', 'Query 2']);
  });

  it('the URL is written from the state: switching tabs and sources changes it, and it is never read back to move the tabs', async () => {
    saveTabs('1', '', { tabs: [tab('a', 'pg'), tab('b', 'other')], active: 'a' });
    page = await mountPage([RELATIONAL, OTHER]);
    unmount = page.unmount;
    await waitFor(() => expect(path()).toBe('/?source=pg&tab=a'));
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Tab b/ }));
    await waitFor(() => expect(path()).toBe('/?source=other&tab=b'));
    // Another tab's paging parameters are dropped from the URL
    act(() => page.state.context.navigate('/?source=other&tab=b&browse-zz-page=3&rows-b-page=2'));
    await waitFor(() => expect(path()).toBe('/?source=other&tab=b&rows-b-page=2'));
  });
});

describe('two windows on one storage (I5)', () => {
  const KEY = tabsStorageKey('1', '');
  const mount = async (host: HTMLElement) => {
    const { fakeConsole } = await import('@qodalis/console-kit/testing');
    const extension = (await import('./index')).default;
    const state = fakeConsole('data-explorer', { server: p => (p.endsWith('/data-explorer/sources') ? Response.json([RELATIONAL]) : Response.json({ error: 'nf' }, { status: 404 })) });
    // Mounted into our own host (two windows in one document), unmounted after the test
    await act(async () => {
      const cleanup = await extension.mount(host, state.context);
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    });
    await within(host).findByRole('tablist', { name: 'Query tabs' });
    return within(host);
  };
  const storedText = (id: string) => loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs.find(t => t.id === id)?.text;
  const storageEvent = () => act(() => { window.dispatchEvent(new StorageEvent('storage', { key: KEY })); });

  it('a tab one window added survives the other window\'s writes, and shows up in it', async () => {
    saveTabs('1', '', { tabs: [tab('a', 'pg', { text: 'one', baseline: 'one', updatedAt: '2026-12-26T10:00:00.000Z' }), tab('c', 'pg', { updatedAt: '2026-12-26T10:00:00.000Z' })], active: 'a' });
    const hostA = document.body.appendChild(document.createElement('div'));
    const hostB = document.body.appendChild(document.createElement('div'));
    const a = await mount(hostA);
    const b = await mount(hostB);
    // Window A opens a tab and types a query in it
    fireEvent.click(a.getByRole('button', { name: 'New tab' }));
    fireEvent.change(a.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT mine' } });
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs).toHaveLength(3);
    // Window B has not heard of it yet; its own edit of another tab must not drop it
    fireEvent.click(b.getByRole('tab', { name: /Query 2|Tab c/ }));
    fireEvent.change(b.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT theirs' } });
    await flush(350);
    const stored = loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs;
    expect(stored.some(t => t.text === 'SELECT mine')).toBe(true);
    expect(stored.some(t => t.text === 'SELECT theirs')).toBe(true);
    expect(stored.some(t => t.text === 'one')).toBe(true);
    // The storage event brings window B the tab A added; B stays on its own tab
    storageEvent();
    await waitFor(() => expect(within(hostB).getAllByRole('tab').length).toBeGreaterThanOrEqual(3));
    expect((b.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT theirs');
  });

  it('adopts newer text for a tab it is not editing, and keeps its own text for one it is typing in', async () => {
    saveTabs('1', '', { tabs: [tab('a', 'pg', { text: 'old a', baseline: 'old a', updatedAt: '2026-12-26T10:00:00.000Z' }), tab('c', 'pg', { text: 'old c', baseline: 'old c', updatedAt: '2026-12-26T10:00:00.000Z' })], active: 'a' });
    const host = document.body.appendChild(document.createElement('div'));
    const w = await mount(host);
    fireEvent.change(w.getByRole('textbox', { name: 'Query' }), { target: { value: 'typing here' } });
    // Another window saved newer text for both tabs
    localStorage.setItem(KEY, JSON.stringify({
      tabs: [
        { id: 'a', title: 'Tab a', kind: 'query', source: 'pg', text: 'theirs a', baseline: 'old a', updatedAt: '2099-01-01T00:00:00.000Z' },
        { id: 'c', title: 'Tab c', kind: 'query', source: 'pg', text: 'theirs c', baseline: 'old c', updatedAt: '2099-01-01T00:00:00.000Z' },
      ],
      active: 'c',
    }));
    storageEvent();
    await flush();
    // The tab being typed in keeps its text; the other takes the newer one; and the other window's active tab is not adopted
    expect((w.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('typing here');
    fireEvent.click(w.getByRole('tab', { name: /Tab c/ }));
    expect((w.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('theirs c');
    await flush(350);
    expect(storedText('a')).toBe('typing here');
  });

  it('a tab another window closed goes here too (unless it is the active one), and is not brought back by this window\'s write', async () => {
    saveTabs('1', '', { tabs: [tab('a', 'pg', { updatedAt: '2026-12-26T10:00:00.000Z' }), tab('c', 'pg', { updatedAt: '2026-12-26T10:00:00.000Z' })], active: 'a' });
    const host = document.body.appendChild(document.createElement('div'));
    const w = await mount(host);
    localStorage.setItem(KEY, JSON.stringify({ tabs: [{ id: 'a', title: 'Tab a', kind: 'query', source: 'pg', text: '', baseline: '', updatedAt: '2026-12-26T10:00:00.000Z' }], active: 'a', closed: ['c'] }));
    storageEvent();
    await waitFor(() => expect(within(host).getAllByRole('tab')).toHaveLength(1));
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs.map(t => t.id)).toEqual(['a']);
    void w;
  });
});

describe('storage that fails (M15)', () => {
  it('tells the person once when the browser would not keep the tabs, and saves at once when the page is hidden', async () => {
    page = await mountPage([RELATIONAL]);
    unmount = page.unmount;
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    fireEvent.change(screen.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT 1' } });
    await flush(350);
    // One notice, with a Clear history action, instead of tabs that silently stop being saved
    const full = () => screen.queryAllByText(/storage is full or blocked, so new history entries and your open tabs may not be kept/);
    expect(full()).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT 12' } });
    await flush(350);
    expect(full()).toHaveLength(1);
    setItem.mockRestore();
    localStorage.setItem('qodalis-console.data-explorer.history..1.pg', '[]');
    fireEvent.click(screen.getByRole('button', { name: 'Clear history (all sources)' }));
    expect(full()).toHaveLength(0);
    expect(Object.keys(localStorage).filter(k => k.includes('.history.'))).toEqual([]);

    // A reload within 300 ms of typing does not lose the edit: pagehide saves it
    fireEvent.change(screen.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT 123' } });
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].text).not.toBe('SELECT 123');
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].text).toBe('SELECT 123');
  });
});
