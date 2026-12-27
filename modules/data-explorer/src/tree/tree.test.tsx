// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, chooseOption, json } from '@qodalis/console-kit/testing';
import type { DataExplorerObject, DataExplorerObjectDetails, DataExplorerSource } from '../api';
import { ALL, DOCUMENT, KEYVALUE, RELATIONAL, SEARCH, flush, mountPage, object, source, type Routes } from './fixtures';

// CodeMirror is covered by the kit's tests; here the editor is a text area
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

let unmount: (() => void) | undefined;
type Mounted = Awaited<ReturnType<typeof mountPage>>;
let page: Mounted;

async function mount(sources: DataExplorerSource[], routes: Routes, options?: { path?: string; language?: string }) {
  page = await mountPage(sources, routes, options);
  unmount = page.unmount;
  await screen.findByRole('tablist');
}

beforeEach(() => {
  localStorage.clear();
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

const page_ = (items: DataExplorerObject[], extra: Record<string, unknown> = { total: items.length }) => ({ source: 'x', items, ...extra });
const item = (name: string | RegExp) => screen.getByRole('treeitem', { name });
const items = () => screen.queryAllByRole('treeitem').map(el => el.textContent ?? '');
const details = (name: string, extra: Partial<DataExplorerObjectDetails> = {}): DataExplorerObjectDetails => ({
  source: 'x', object: object(name), fields: [], indexes: [], references: [], properties: [], ...extra,
});
const openNode = (name: string | RegExp) => fireEvent.keyDown(item(name), { key: 'ArrowRight' });
const menuOf = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
const menuItems = () => screen.getAllByRole('menuitem').map(el => el.textContent);

describe('one tree for every kind', () => {
  it('relational with two schemas: a node per schema, then the tables; the nouns are the source\'s', async () => {
    await mount([RELATIONAL], {
      objects: () => page_([
        object('users', { namespace: 'public' }), object('orders', { namespace: 'public' }),
        object('reporting.sales', { namespace: 'reporting', label: 'sales' }),
      ]),
    });
    await screen.findByRole('tree', { name: 'Browse tables' });
    expect(items()).toEqual(['public2', 'orders', 'users', 'reporting1', 'sales']);
    expect(screen.getByRole('searchbox', { name: 'Search tables' })).toBeTruthy();
    expect(screen.getByText('3 tables')).toBeTruthy();
    expect(screen.getByText('Tables')).toBeTruthy();
  });

  it('relational with two schemas: groups open, default schema first, others alphabetical, labels not qualified names', async () => {
    await mount([RELATIONAL], {
      objects: () => page_([
        object('sales.orders', { namespace: 'sales', label: 'orders' }),
        object('audit.log', { namespace: 'audit', label: 'log' }),
        object('users', { namespace: 'public' }),
      ]),
    });
    await screen.findByRole('tree', { name: 'Browse tables' });
    expect(items()).toEqual(['public1', 'users', 'audit1', 'log', 'sales1', 'orders']);
  });

  it('the default schema of SQL Server is dbo; otherwise the first object\'s', async () => {
    const objs = () => page_([object('b.x', { namespace: 'b', label: 'x' }), object('a.y', { namespace: 'a', label: 'y' }), object('dbo.z', { namespace: 'dbo', label: 'z' })]);
    await mount([{ ...RELATIONAL, dialect: 'mssql' }], { objects: objs });
    await screen.findByRole('tree');
    expect(items().filter(i => /\d$/.test(i))).toEqual(['dbo1', 'a1', 'b1']);
    act(() => unmount?.());
    await mount([{ ...RELATIONAL, dialect: 'mysql' }], { objects: objs });
    await screen.findByRole('tree');
    expect(items().filter(i => /\d$/.test(i))).toEqual(['b1', 'a1', 'dbo1']);
  });

  it('inside a schema: tables first, then views, each alphabetical, a badge for what is not a table', async () => {
    await mount([RELATIONAL], {
      objects: () => page_([
        object('v_b', { namespace: 'public', type: 'view' }), object('zeta', { namespace: 'public' }), object('alpha', { namespace: 'public' }),
        object('v_a', { namespace: 'public', type: 'view' }), object('other.t', { namespace: 'other', label: 't' }),
      ]),
    });
    await screen.findByRole('tree');
    expect(items().slice(0, 5)).toEqual(['public4', 'alpha', 'zeta', 'v_aview', 'v_bview']);
  });

  it('more than five schemas start closed; a group the person closes stays closed', async () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map(n => object(`${n}.t`, { namespace: n, label: 't' }));
    await mount([RELATIONAL], { objects: () => page_(many) });
    await screen.findByRole('tree');
    expect(items()).toEqual(['a1', 'b1', 'c1', 'd1', 'e1', 'f1']);
    act(() => unmount?.());
    await mount([RELATIONAL], { objects: () => page_(many.slice(0, 2)) });
    await screen.findByRole('tree');
    expect(items()).toEqual(['a1', 't', 'b1', 't']);
    fireEvent.keyDown(item(/^a/), { key: 'ArrowLeft' });
    expect(items()).toEqual(['a1', 'b1', 't']);
  });

  it('the search filters across schemas', async () => {
    await mount([RELATIONAL], {
      objects: url => {
        const q = url.searchParams.get('q');
        return page_(q ? [object('users', { namespace: 'public' }), object('sales.users', { namespace: 'sales', label: 'users' })] : [object('a', { namespace: 'public' }), object('sales.b', { namespace: 'sales', label: 'b' })]);
      },
    });
    await screen.findByRole('tree');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search tables' }), { target: { value: 'users' } });
    await waitFor(() => expect(items()).toEqual(['public1', 'users', 'sales1', 'users']), { timeout: 3000 });
  });

  it('relational with one schema: the tables at the top, no schema node', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('users', { namespace: 'public' }), object('orders', { namespace: 'public' })]) });
    await screen.findByRole('tree');
    expect(items()).toEqual(['users', 'orders']);
  });

  it('document: the collections at the top, in the source\'s words', async () => {
    await mount([DOCUMENT], { objects: () => page_([object('orders', { type: 'collection' }), object('customers', { type: 'collection', rows: 1204 })]) });
    await screen.findByRole('tree', { name: 'Browse collections' });
    expect(items()).toEqual(['orders', 'customers1.2K']);
    expect(screen.getByText('2 collections')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search collections' })).toBeTruthy();
  });

  it('keyvalue: the keys grouped by the text before the first colon; keys without one at the top; a type badge', async () => {
    await mount([KEYVALUE], {
      objects: () => page_([
        object('user:1', { type: 'key', subtype: 'hash' }), object('user:2', { type: 'key', subtype: 'hash' }),
        object('session:9', { type: 'key', subtype: 'string' }), object('plain', { type: 'key', subtype: 'list' }),
      ], { nextCursor: undefined }),
    });
    await screen.findByRole('tree', { name: 'Browse keys' });
    expect(items()).toEqual(['user2', 'session1', 'plainlist']);
    openNode(/^user$|^user\s*2$/);
    expect(items()).toEqual(['user2', 'user:1hash', 'user:2hash', 'session1', 'plainlist']);
    expect(screen.getByRole('searchbox', { name: 'Search keys' })).toBeTruthy();
    // a key has no fields to open
    expect(item(/user:1/).getAttribute('aria-expanded')).toBeNull();
  });

  it('search: the indexes at the top; the type badge only when it adds something', async () => {
    await mount([SEARCH], { objects: () => page_([object('logs', { type: 'index' }), object('logs-view', { type: 'view' })]) });
    await screen.findByRole('tree', { name: 'Browse indexes' });
    expect(items()).toEqual(['logs', 'logs-viewview']);
    expect(screen.getByRole('searchbox', { name: 'Search indexes' })).toBeTruthy();
  });

  it('speaks the Console\'s language with the source\'s nouns (German)', async () => {
    await mount([RELATIONAL, KEYVALUE], { objects: () => page_([object('users')]) }, { language: 'de' });
    await screen.findByRole('tree', { name: 'Tabellen durchsuchen' });
    expect(screen.getByRole('searchbox', { name: 'Tabellen suchen' })).toBeTruthy();
    expect(screen.getByText('1 Tabelle')).toBeTruthy();
  });

  it('speaks the Console\'s language with the source\'s nouns (Russian plurals, Japanese)', async () => {
    await mount([RELATIONAL], { objects: () => page_(Array.from({ length: 5 }, (_, i) => object(`t${i}`))) }, { language: 'ru' });
    await screen.findByRole('tree', { name: 'Обзор: таблицы' });
    expect(screen.getByText('5 таблиц')).toBeTruthy();
    act(() => unmount?.());
    document.body.innerHTML = '';
    localStorage.clear();
    await mount([DOCUMENT], { objects: () => page_([object('a', { type: 'collection' })]) }, { language: 'ja' });
    await screen.findByRole('tree', { name: 'コレクションを参照' });
  });
});

describe('older servers', () => {
  it('a source without capabilities keeps the legacy schema list and shows no tree', async () => {
    await mount([source('old', { language: 'sql', dialect: 'sqlite' })], {
      schema: () => ({ source: 'old', tables: [{ name: 'accounts', type: 'table', columns: [{ name: 'id', type: 'int', nullable: false, primaryKey: true }] }] }),
    });
    expect(await screen.findByText('accounts')).toBeTruthy();
    expect(screen.queryByRole('tree')).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Filter tables…' })).toBeTruthy();
    expect(page.requests('/data-explorer/objects')).toHaveLength(0);
  });

  it('a source whose capabilities do not list objects keeps the legacy list too', async () => {
    await mount([{ ...RELATIONAL, capabilities: { ...ALL, objects: false } }], { schema: () => ({ source: 'pg', tables: [{ name: 'legacy_t', type: 'table', columns: [] }] }) });
    expect(await screen.findByText('legacy_t')).toBeTruthy();
    expect(screen.queryByRole('tree')).toBeNull();
  });
});

describe('row actions', () => {
  const only = (caps: Partial<typeof ALL>): DataExplorerSource => ({ ...RELATIONAL, capabilities: { ...ALL, describe: false, browse: false, browseSort: false, count: false, ...caps } });

  it('a source that only lists objects offers Query, Copy name and (in a query tab) Insert name, nothing else', async () => {
    await mount([only({})], { objects: () => page_([object('users')]) });
    await screen.findByRole('tree');
    menuOf('users');
    expect(menuItems()).toEqual(['Query', 'Copy name', 'Insert name into the editor']);
  });

  it('shows each action only with its capability', async () => {
    await mount([only({ browse: 'page', count: true, describe: true })], { objects: () => page_([object('users')]) });
    await screen.findByRole('tree');
    menuOf('users');
    expect(menuItems()).toEqual(['Open table', 'Query', 'Count', 'Describe', 'Copy name', 'Insert name into the editor']);
  });

  it('the labels follow the source\'s words ("Open key")', async () => {
    await mount([KEYVALUE], { objects: () => page_([object('k', { type: 'key' })], { nextCursor: undefined }) });
    await screen.findByRole('tree');
    menuOf('k');
    expect(menuItems()[0]).toBe('Open key');
  });

  it('opens the same actions from the context menu', async () => {
    await mount([only({ count: true })], { objects: () => page_([object('users')]) });
    await screen.findByRole('tree');
    fireEvent.contextMenu(item('users'));
    expect(menuItems()).toEqual(['Query', 'Count', 'Copy name', 'Insert name into the editor']);
  });

  it('Query opens a new tab with the starter query, not run', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('order items')]) });
    await screen.findByRole('tree');
    menuOf('order items');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Query' }));
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab')).toHaveLength(2);
    expect((screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT * FROM "order items" LIMIT 100;');
    expect(page.requests('/data-explorer/execute')).toHaveLength(0);
  });

  it('Insert appends the quoted name to the active query tab; the item is gone while an object tab is active', async () => {
    await mount([RELATIONAL], {
      objects: () => page_([object('order items')]),
      browse: () => ({ success: true, columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 1, size: 20, page: 1, total: 1 }),
      count: () => ({ count: 1, estimated: false }),
    });
    await screen.findByRole('tree');
    fireEvent.change(screen.getByRole('textbox', { name: 'Query' }), { target: { value: 'SELECT * FROM' } });
    menuOf('order items');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Insert name into the editor' }));
    expect((screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT * FROM "order items"');

    fireEvent.doubleClick(item('order items'));
    await screen.findByRole('grid');
    menuOf('order items');
    expect(menuItems()).not.toContain('Insert name into the editor');
  });

  it('Count tells the number in a notice, "about" when estimated', async () => {
    let estimated = false;
    await mount([RELATIONAL], { objects: () => page_([object('users')]), count: () => ({ count: 1204, estimated }) });
    await screen.findByRole('tree');
    menuOf('users');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Count' }));
    await waitFor(() => expect(page.state.state.notices).toEqual([{ message: 'users: 1,204 rows', kind: 'info' }]));
    estimated = true;
    menuOf('users');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Count' }));
    await waitFor(() => expect(page.state.state.notices.at(-1)).toEqual({ message: 'users: About 1,204 rows', kind: 'info' }));
  });

  it('Count says why it failed', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('users')]), count: () => json({ success: false, error: 'no way', errorCode: 'object_not_allowed' }) });
    await screen.findByRole('tree');
    menuOf('users');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Count' }));
    await waitFor(() => expect(page.state.state.notices[0]).toEqual({ message: 'Could not count "users": no way', kind: 'error' }));
  });

  it('Copy name copies the object\'s name and says so', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('reporting.sales', { label: 'sales' })]) });
    await screen.findByRole('tree');
    menuOf('sales');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy name' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('reporting.sales'));
    await waitFor(() => expect(page.state.state.notices[0]).toEqual({ message: 'Copied "reporting.sales".', kind: 'success' }));
  });

  it('Enter or a double click opens the object when the source can browse, else queries it', async () => {
    const browse = () => ({ success: true, columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 1, size: 20, page: 1, total: 1 });
    await mount([RELATIONAL], { objects: () => page_([object('users')]), browse, count: () => ({ count: 1, estimated: false }) });
    await screen.findByRole('tree');
    fireEvent.keyDown(item('users'), { key: 'Enter' });
    await screen.findByRole('grid', { name: 'Rows of users' });
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['Query 1', 'users']);
    act(() => unmount?.());
    document.body.innerHTML = '';
    localStorage.clear();

    await mount([only({})], { objects: () => page_([object('users')]) });
    await screen.findByRole('tree');
    fireEvent.doubleClick(item('users'));
    expect((screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
  });

  it('opening an object that has a tab shows that tab', async () => {
    const browse = () => ({ success: true, columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 1, size: 20, page: 1, total: 1 });
    await mount([RELATIONAL], { objects: () => page_([object('users')]), browse, count: () => ({ count: 1, estimated: false }) });
    await screen.findByRole('tree');
    fireEvent.doubleClick(item('users'));
    await screen.findByRole('grid');
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Query 1/ }));
    fireEvent.doubleClick(item('users'));
    await screen.findByRole('grid');
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab')).toHaveLength(2);
  });
});

describe('fields of an object', () => {
  const fields = [
    { name: 'id', type: 'integer', key: 'primary' as const },
    { name: 'email', type: 'text', nullable: true, key: 'unique' as const },
    { name: 'team_id', type: 'integer', key: 'foreign' as const },
  ];

  it('loads them once when the node opens and caches them for the session', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => details('users', { fields }) });
    await screen.findByRole('tree');
    openNode('users');
    await screen.findByRole('treeitem', { name: /email/ });
    expect(items()).toEqual(['users', 'idprimaryinteger', 'emailuniquetext · nullable', 'team_idforeigninteger']);
    fireEvent.keyDown(item('users'), { key: 'ArrowLeft' });
    expect(items()).toEqual(['users']);
    openNode('users');
    expect(items()).toHaveLength(4);
    await flush();
    expect(page.requests('/objects/describe')).toHaveLength(1);
    expect(new URL(page.requests('/objects/describe')[0].path, 'http://x').searchParams.get('object')).toBe('users');
  });

  it('says the fields are loading, then shows them', async () => {
    let answer!: (value: unknown) => void;
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => new Promise(r => { answer = r; }) });
    await screen.findByRole('tree');
    openNode('users');
    expect(await screen.findByText('Loading…')).toBeTruthy();
    await act(async () => answer(details('users', { fields })));
    expect(await screen.findByRole('treeitem', { name: /team_id/ })).toBeTruthy();
  });

  it('a failed load shows a retry row (not a crash) and Retry loads again', async () => {
    let fail = true;
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => (fail ? json({ error: 'boom' }, 500) : details('users', { fields })) });
    await screen.findByRole('tree');
    openNode('users');
    const retry = await screen.findByRole('treeitem', { name: 'The columns could not be loaded. Retry' });
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByRole('treeitem', { name: /email/ })).toBeTruthy();
    expect(page.requests('/objects/describe')).toHaveLength(2);
  });

  it('does not open a node when the source cannot describe', async () => {
    await mount([{ ...RELATIONAL, capabilities: { ...ALL, describe: false } }], { objects: () => page_([object('users')]) });
    await screen.findByRole('tree');
    expect(item('users').getAttribute('aria-expanded')).toBeNull();
  });
});

describe('search and paging of the objects', () => {
  const sized = (count: number) => (url: URL) => {
    const size = Number(url.searchParams.get('size') ?? 20);
    const pageNo = Number(url.searchParams.get('page') ?? 1);
    const names = Array.from({ length: count }, (_, i) => `t${String(i).padStart(2, '0')}`);
    const q = url.searchParams.get('q');
    const found = q ? names.filter(n => n.includes(q)) : names;
    return page_(found.slice((pageNo - 1) * size, pageNo * size).map(n => object(n)), { total: found.length });
  };
  const lastObjectsUrl = () => new URL(page.requests('/data-explorer/objects').at(-1)!.path, 'http://x');
  const path = () => page.state.state.path;

  it('sends the search as q, debounced, resets the page and keeps it in the URL', async () => {
    await mount([RELATIONAL], { objects: sized(45) }, { path: '/?objectspage=2' });
    await screen.findByRole('tree');
    expect(lastObjectsUrl().searchParams.get('page')).toBe('2');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search tables' }), { target: { value: 't4' } });
    expect(page.requests('/data-explorer/objects')).toHaveLength(1);
    await waitFor(() => expect(lastObjectsUrl().searchParams.get('q')).toBe('t4'), { timeout: 2000 });
    expect(lastObjectsUrl().searchParams.get('page')).toBe('1');
    expect(path()).toContain('objectsq=t4');
    expect(path()).not.toContain('objectspage');
    await waitFor(() => expect(items()).toEqual(['t40', 't41', 't42', 't43', 't44']));
    expect(screen.getByText('5 tables')).toBeTruthy();
  });

  it('says when nothing matches the search', async () => {
    await mount([RELATIONAL], { objects: sized(3) }, { path: '/?objectsq=zz' });
    expect(await screen.findByText('No tables match "zz".')).toBeTruthy();
  });

  it('pages on the server: Next asks for the next page, the page is in the URL', async () => {
    await mount([RELATIONAL], { objects: sized(45) });
    await screen.findByRole('tree');
    expect(items()).toHaveLength(20);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastObjectsUrl().searchParams.get('page')).toBe('2'));
    expect(path()).toContain('objectspage=2');
    await waitFor(() => expect(items()[0]).toBe('t20'));
  });

  it('shows no pager for one short page', async () => {
    await mount([RELATIONAL], { objects: sized(5) });
    await screen.findByRole('tree');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('another source starts on its first page, without the search of the one before', async () => {
    await mount([RELATIONAL, { ...RELATIONAL, name: 'other' }], { objects: sized(45) }, { path: '/?objectspage=2&objectsq=t' });
    await screen.findByRole('tree');
    expect(path()).toContain('objectsq=t');
    await chooseOption('Source', 'other');
    await waitFor(() => expect(path()).not.toContain('objectsq'));
    expect(path()).not.toContain('objectspage');
    await waitFor(() => expect(lastObjectsUrl().searchParams.get('page')).toBe('1'));
    expect(lastObjectsUrl().searchParams.get('source')).toBe('other');
    expect(lastObjectsUrl().searchParams.get('q')).toBeNull();
  });

  it('a search typed after another source was picked keeps that source and the search in the URL', async () => {
    await mount([RELATIONAL, { ...RELATIONAL, name: 'other' }], { objects: sized(45) });
    await screen.findByRole('tree');
    await chooseOption('Source', 'other');
    await waitFor(() => expect(new URLSearchParams(path().split('?')[1]).get('source')).toBe('other'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search tables' }), { target: { value: 't4' } });
    await waitFor(() => expect(lastObjectsUrl().searchParams.get('q')).toBe('t4'), { timeout: 2000 });
    // The setter of the search belonged to the first render and wrote the source the page opened with back into the URL,
    // which dropped the search again
    await flush();
    const query = new URLSearchParams(path().split('?')[1]);
    expect(query.get('source')).toBe('other');
    expect(query.get('objectsq')).toBe('t4');
    expect((screen.getByRole('searchbox', { name: 'Search tables' }) as HTMLInputElement).value).toBe('t4');
  });

  it('cursor sources: Previous and Next, the cursors already used are kept, no total shown', async () => {
    const cursors: (string | null)[] = [];
    const chain: Record<string, { items: string[]; next?: string }> = {
      '': { items: ['a1', 'a2'], next: 'c1' }, c1: { items: ['b1', 'b2'], next: 'c2' }, c2: { items: ['c1x'] },
    };
    await mount([KEYVALUE], {
      objects: url => {
        const cursor = url.searchParams.get('cursor');
        cursors.push(cursor);
        const step = chain[cursor ?? ''];
        return { source: 'cache', items: step.items.map(n => object(n, { type: 'key', subtype: 'string' })), ...(step.next ? { nextCursor: step.next } : {}) };
      },
    });
    await screen.findByRole('tree');
    expect(items()).toEqual(['a1string', 'a2string']);
    expect(screen.queryByText(/keys$/)).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Pages of keys' });
    const previous = () => within(nav).getByRole('button', { name: 'Previous' }) as HTMLButtonElement;
    const next = () => within(nav).getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    expect(previous().disabled).toBe(true);

    fireEvent.click(next());
    await waitFor(() => expect(items()[0]).toBe('b1string'));
    fireEvent.click(next());
    await waitFor(() => expect(items()[0]).toBe('c1xstring'));
    expect(next().disabled).toBe(true);
    expect(within(nav).getByText('Page 3')).toBeTruthy();

    fireEvent.click(previous());
    await waitFor(() => expect(items()[0]).toBe('b1string'));
    fireEvent.click(previous());
    await waitFor(() => expect(items()[0]).toBe('a1string'));
    expect(cursors).toEqual([null, 'c1', 'c2', 'c1', null]);
    expect(previous().disabled).toBe(true);
    // none of the requests used a page number
    expect(page.requests('/data-explorer/objects').every(r => !r.path.includes('page='))).toBe(true);
  });

  it('a cursor search starts again from the first cursor', async () => {
    const seen: string[] = [];
    await mount([KEYVALUE], {
      objects: url => {
        seen.push(`${url.searchParams.get('q') ?? ''}|${url.searchParams.get('cursor') ?? ''}`);
        return { source: 'cache', items: [object('k', { type: 'key' })], nextCursor: 'c1' };
      },
    });
    await screen.findByRole('tree');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages of keys' })).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(seen.at(-1)).toBe('|c1'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search keys' }), { target: { value: 'user' } });
    await waitFor(() => expect(seen.at(-1)).toBe('user|'), { timeout: 2000 });
  });

  it('a failed list shows the reason with Retry', async () => {
    let fail = true;
    await mount([RELATIONAL], { objects: () => (fail ? json({ error: 'catalog locked' }, 500) : page_([object('users')])) });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The tables could not be loaded.');
    expect(alert.textContent).toContain('catalog locked');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('treeitem', { name: 'users' })).toBeTruthy();
  });
});

describe('describe panel and the URL', () => {
  const full: DataExplorerObjectDetails = details('users', {
    fields: [
      { name: 'id', type: 'integer', key: 'primary', nullable: false },
      { name: 'password', type: 'text', masked: true, default: "'x'" },
    ],
    indexes: [{ name: 'users_pkey', fields: ['id'], unique: true, primary: true, type: 'btree' }],
    references: [{ name: 'fk_team', fields: ['team_id'], object: 'teams', referencedFields: ['id'] }],
    properties: [{ name: 'Engine', value: 'InnoDB' }],
    sample: { columns: ['id', 'id'], rows: [[1, 2]], rowCount: 1, truncated: false, executionTime: 1 },
  });

  it('Describe opens a side panel with fields, indexes, references, properties and the sample', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => full });
    await screen.findByRole('tree');
    menuOf('users');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Describe' }));
    const panel = await screen.findByRole('complementary', { name: 'users' });
    await within(panel).findByText('users_pkey');
    expect(within(panel).getByText('Columns')).toBeTruthy();
    expect(within(panel).getByText('masked')).toBeTruthy();
    expect(within(panel).getByText('Indexes')).toBeTruthy();
    expect(within(panel).getByText('btree')).toBeTruthy();
    expect(within(panel).getByText('References')).toBeTruthy();
    expect(within(panel).getByText(/team_id → teams \(id\)/)).toBeTruthy();
    expect(within(panel).getByText('Engine')).toBeTruthy();
    expect(within(panel).getByText('Sample')).toBeTruthy();
    // two columns named id: both are shown
    expect(within(within(panel).getByRole('grid')).getAllByRole('columnheader', { name: /id/ })).toHaveLength(2);
  });

  it('leaves out sections that are empty', async () => {
    await mount([DOCUMENT], { objects: () => page_([object('orders', { type: 'collection' })]), describe: () => details('orders', { fields: [{ name: '_id', type: 'objectId' }] }) });
    await screen.findByRole('tree');
    menuOf('orders');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Describe' }));
    const panel = await screen.findByRole('complementary', { name: 'orders' });
    await within(panel).findByText('_id');
    expect(within(panel).getByText('Fields')).toBeTruthy();
    for (const gone of ['Indexes', 'References', 'Properties', 'Sample']) expect(within(panel).queryByText(gone)).toBeNull();
  });

  it('each refusal of the server has its own text; other failures offer Retry', async () => {
    const answers: Response[] = [
      json({ success: false, error: 'no', errorCode: 'object_not_allowed' }, 200),
      json({ error: 'gone', errorCode: 'unknown_object' }, 404),
      json({ error: 'nope' }, 403),
      json({ success: false, error: 'x', errorCode: 'not_supported' }, 200),
    ];
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => answers.shift() });
    await screen.findByRole('tree');
    const texts: string[] = [];
    for (let i = 0; i < 4; i++) {
      menuOf('users');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Describe' }));
      const panel = await screen.findByRole('complementary', { name: 'users' });
      await waitFor(() => expect(within(panel).getByRole('alert')).toBeTruthy());
      texts.push(within(panel).getByRole('alert').textContent ?? '');
      expect(within(panel).queryByRole('button', { name: /retry/i })).toBeNull();
      fireEvent.click(within(panel).getByRole('button', { name: /close/i }));
      await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    }
    expect(texts).toEqual([
      'This source does not let you read this table.',
      'This table is not on the source (any more). Refresh the list.',
      'You do not have permission to read this data.',
      'This source cannot do that.',
    ]);
  });

  it('a plain failure in the panel offers Retry', async () => {
    let fail = true;
    await mount([RELATIONAL], { objects: () => page_([object('users')]), describe: () => (fail ? json({ error: 'boom' }, 500) : full) });
    await screen.findByRole('tree');
    menuOf('users');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Describe' }));
    const panel = await screen.findByRole('complementary', { name: 'users' });
    const alert = await within(panel).findByRole('alert');
    expect(alert.textContent).toContain('The details could not be loaded.');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }));
    expect(await within(panel).findByText('users_pkey')).toBeTruthy();
  });

  it('?source=&object= opens that object\'s tab when the server lists it, and drops the parameter', async () => {
    const browse = () => ({ success: true, columns: ['id'], rows: [[1]], rowCount: 1, truncated: false, executionTime: 1, size: 20, page: 1, total: 1 });
    await mount([RELATIONAL], {
      objects: url => page_(url.searchParams.get('q') === 'users' ? [object('users'), object('users_archive')] : [object('users')]),
      browse, count: () => ({ count: 1, estimated: false }),
    }, { path: '/?source=pg&object=users' });
    await screen.findByRole('grid', { name: 'Rows of users' });
    await waitFor(() => expect(page.state.state.path).not.toContain('object='));
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['Query 1', 'users']);
  });

  it('?object= for an object the server does not list says so', async () => {
    await mount([RELATIONAL], { objects: () => page_([object('users')]) }, { path: '/?source=pg&object=ghost' });
    await waitFor(() => expect(page.state.state.notices).toEqual([{ message: 'The source pg has no table named "ghost".', kind: 'error' }]));
    await waitFor(() => expect(page.state.state.path).not.toContain('object='));
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab')).toHaveLength(1);
  });
});
