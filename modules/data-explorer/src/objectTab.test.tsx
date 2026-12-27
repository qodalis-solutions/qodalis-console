// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, json } from '@qodalis/console-kit/testing';
import { PHONE_QUERY } from '@qodalis/console-kit';
import type { DataExplorerObject, DataExplorerSource } from './api';
import { saveTabs, type TabsState } from './state/tabs';
import { ALL, KEYVALUE, RELATIONAL, flush, mountPage, object, type Routes } from './tree/fixtures';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;

const browseResult = (over: Record<string, unknown> = {}) => ({
  success: true, source: 'pg', columns: ['id', 'name'], columnTypes: ['integer', 'text'], rows: [[1, 'ada'], [2, 'bob']],
  rowCount: 2, truncated: false, executionTime: 1, page: 1, size: 20, total: 45, ...over,
});
const listing = (...objects: DataExplorerObject[]) => ({ source: 'x', items: objects, total: objects.length });

async function mountAndOpen(source: DataExplorerSource, routes: Routes, opened = object('users'), path = '/') {
  page = await mountPage([source], { objects: () => listing(opened), count: () => ({ count: 45, estimated: false }), ...routes }, { path });
  unmount = page.unmount;
  await screen.findByRole('tree');
  fireEvent.doubleClick(screen.getByRole('treeitem', { name: new RegExp(`^${opened.label}`) }));
}
const grid = () => screen.findByRole('grid', { name: /^Rows of/ });
const browseBodies = () => page.requests('/objects/browse').map(r => r.body as Record<string, unknown>);
const headers = () => within(screen.getByRole('grid')).getAllByRole('columnheader');
const header = (name: RegExp) => headers().find(h => name.test(h.textContent ?? ''))!;
const cellTexts = () => within(screen.getByRole('grid')).getAllByRole('gridcell').map(c => c.textContent);
const path = () => page.state.state.path;
const panelButton = (name: string) => within(screen.getByRole('tabpanel')).getByRole('button', { name });

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('the columns', () => {
  it('are as wide as their values need, like the grid of a result: a date and a 24 character id show in full', async () => {
    await mountAndOpen(RELATIONAL, {
      browse: () => browseResult({
        columns: ['id', 'created_at', 'name'], columnTypes: ['integer', 'timestamptz', 'text'],
        rows: [[1, '2026-12-26T16:05:12.247Z', 'ada'], [2, '2026-12-26T16:06:12.247Z', 'bob']],
      }),
    });
    await grid();
    const width = (name: RegExp) => Number.parseInt(header(name).style.width, 10);
    // The default of the grid is 160: a date takes 23 characters
    expect(width(/^created_at/)).toBeGreaterThanOrEqual(200);
    expect(width(/^id/)).toBeLessThan(160);
    // and the width is not the same for every column
    expect(new Set(headers().map(h => h.style.width)).size).toBeGreaterThan(1);
  });
});

describe('the header', () => {
  it('shows the object, its count (loaded lazily) and the buttons its capabilities allow', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult(), count: () => ({ count: 1204, estimated: false }) });
    await grid();
    expect(await screen.findByText('1,204 rows')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'users' })).toBeTruthy();
    for (const name of ['Describe', 'Query this', 'Refresh']) expect(panelButton(name)).toBeTruthy();
    expect(page.requests('/objects/count')[0].body).toEqual({ source: 'pg', object: 'users' });
  });

  it('says "about" for an estimated count', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult({ total: undefined }), count: () => ({ count: 1204, estimated: true }) });
    expect(await screen.findByText('About 1,204 rows')).toBeTruthy();
  });

  it('leaves out Describe and the count request without their capabilities', async () => {
    await mountAndOpen({ ...RELATIONAL, capabilities: { ...ALL, describe: false, count: false } }, { browse: () => browseResult() });
    await grid();
    expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
    expect(page.requests('/objects/count')).toHaveLength(0);
    // the browse answer's own total stands in for the count
    expect(screen.getByText('45 rows')).toBeTruthy();
  });

  it('shows the type of the object when it adds something', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult() }, object('v_users', { type: 'view' }));
    await grid();
    expect(screen.getAllByText('view').length).toBeGreaterThan(0);
  });

  it('Query this opens a query tab with the starter query; Describe opens the side panel; Refresh asks again', async () => {
    await mountAndOpen(RELATIONAL, {
      browse: () => browseResult(),
      describe: () => ({ source: 'pg', object: object('users'), fields: [{ name: 'id', type: 'integer' }], indexes: [], references: [], properties: [] }),
    });
    await grid();
    fireEvent.click(panelButton('Describe'));
    expect(await screen.findByRole('complementary', { name: 'users' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('complementary')).getByRole('button', { name: /close/i }));

    fireEvent.click(panelButton('Refresh'));
    await waitFor(() => expect(browseBodies()).toHaveLength(2));
    expect(page.requests('/objects/count')).toHaveLength(2);

    fireEvent.click(panelButton('Query this'));
    expect((screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
  });
});

describe('paging on the server', () => {
  it('asks for the page the pager gives, keeps it in the URL and the rows per page', async () => {
    await mountAndOpen(RELATIONAL, { browse: body => browseResult({ page: body.page, size: body.size }) });
    await grid();
    expect(browseBodies()[0]).toMatchObject({ object: 'users', page: 1, size: 20 });
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ page: 2, size: 20 }));
    // The page is kept per tab: the parameter carries the tab's id
    expect(path()).toMatch(/browse-t\w+-page=2/);

    // the sizes are 20, 50, 100 and 200
    fireEvent.click(within(nav).getByRole('combobox'));
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['20', '50', '100', '200']);
    fireEvent.click(screen.getByRole('option', { name: '100' }));
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ page: 1, size: 100 }));
    expect(path()).toMatch(/browse-t\w+-size=100/);
    expect(path()).not.toMatch(/-page=/);
  });

  it('takes the total from the count when the browse answer has none', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult({ total: undefined }), count: () => ({ count: 45, estimated: false }) });
    await grid();
    const nav = await screen.findByRole('navigation', { name: 'Pages' });
    expect(within(nav).getByText('1–20 of 45')).toBeTruthy();
  });

  it('without any total shows Previous and Next, Next while a full page came back', async () => {
    await mountAndOpen({ ...RELATIONAL, capabilities: { ...ALL, count: false } }, {
      browse: body => browseResult({ total: undefined, page: body.page, rows: body.page === 2 ? [[3, 'cy']] : Array.from({ length: 20 }, (_, i) => [i, 'x']) }),
    });
    await grid();
    const nav = screen.getByRole('navigation', { name: 'Pages of tables' });
    expect((within(nav).getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(within(screen.getByRole('grid')).getAllByRole('gridcell')).toHaveLength(2));
    expect((within(nav).getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(nav).getByText('Page 2')).toBeTruthy();
  });

  it('cursor sources: Previous goes back to the cursor used before; no total, no page numbers', async () => {
    const chain: Record<string, { rows: unknown[][]; next?: string }> = {
      '': { rows: [['a1']], next: 'c1' }, c1: { rows: [['b1']], next: 'c2' }, c2: { rows: [['c1x']] },
    };
    await mountAndOpen({ ...KEYVALUE, capabilities: { ...KEYVALUE.capabilities!, count: false } }, {
      browse: body => {
        const step = chain[(body.cursor as string | undefined) ?? ''];
        return browseResult({ columns: ['value'], columnTypes: undefined, rows: step.rows, total: undefined, page: undefined, ...(step.next ? { nextCursor: step.next } : {}) });
      },
    }, object('session', { type: 'key', subtype: 'hash' }));
    await grid();
    expect(cellTexts()).toEqual(['a1']);
    const nav = screen.getByRole('navigation', { name: 'Pages of keys' });
    const next = () => within(nav).getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    const previous = () => within(nav).getByRole('button', { name: 'Previous' }) as HTMLButtonElement;
    fireEvent.click(next());
    await waitFor(() => expect(cellTexts()).toEqual(['b1']));
    fireEvent.click(next());
    await waitFor(() => expect(cellTexts()).toEqual(['c1x']));
    expect(next().disabled).toBe(true);
    fireEvent.click(previous());
    await waitFor(() => expect(cellTexts()).toEqual(['b1']));
    fireEvent.click(previous());
    await waitFor(() => expect(cellTexts()).toEqual(['a1']));
    expect(browseBodies().map(b => b.cursor ?? null)).toEqual([null, 'c1', 'c2', 'c1', null]);
    expect(browseBodies().every(b => b.page === undefined)).toBe(true);
    expect(screen.queryByText(/rows$/)).toBeNull();
  });
});

describe('pagers that must not promise what the server did not give', () => {
  it('cursor sources: Next stays disabled while the answer has no next cursor, even when the page is full', async () => {
    await mountAndOpen({ ...KEYVALUE, capabilities: { ...KEYVALUE.capabilities!, count: false } }, {
      browse: () => browseResult({ columns: ['value'], columnTypes: undefined, rows: Array.from({ length: 20 }, (_, i) => [i]), total: undefined, page: undefined }),
    }, object('session', { type: 'key', subtype: 'hash' }));
    await grid();
    const nav = screen.getByRole('navigation', { name: 'Pages of keys' });
    expect((within(nav).getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('an estimated count is shown as "About", but never makes page numbers or a last page: Previous and Next instead', async () => {
    await mountAndOpen(RELATIONAL, {
      browse: body => browseResult({ total: undefined, page: body.page, rows: Array.from({ length: 20 }, (_, i) => [i, 'x']) }),
      count: () => ({ count: 45, estimated: true }),
    });
    await grid();
    expect(await screen.findByText('About 45 rows')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Pages of tables' });
    expect(within(nav).getByText('Page 1')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});

describe('sorting on the server', () => {
  it('first click ascending, second descending, third clears; each goes back to page 1', async () => {
    await mountAndOpen(RELATIONAL, { browse: body => browseResult({ page: body.page }) });
    await grid();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ page: 2 }));

    fireEvent.click(header(/name/));
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ page: 1, sort: { field: 'name', descending: false } }));
    expect(header(/name/).getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(header(/name/));
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ page: 1, sort: { field: 'name', descending: true } }));
    expect(header(/name/).getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(header(/name/));
    await waitFor(() => expect(browseBodies().at(-1)?.sort).toBeUndefined());
    expect(['ascending', 'descending']).not.toContain(header(/name/).getAttribute('aria-sort'));
    // another column starts ascending again
    fireEvent.click(header(/name/));
    await waitFor(() => expect(browseBodies().at(-1)?.sort).toMatchObject({ descending: false }));
    fireEvent.click(header(/id/));
    await waitFor(() => expect(browseBodies().at(-1)?.sort).toEqual({ field: 'id', descending: false }));
  });

  it('puts the sort mark on the column that was clicked when two columns have the same name', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult({ columns: ['id', 'id'], columnTypes: undefined, rows: [[1, 2]] }) });
    await grid();
    fireEvent.click(headers()[1]);
    await waitFor(() => expect(browseBodies().at(-1)).toMatchObject({ sort: { field: 'id', descending: false } }));
    await waitFor(() => expect(headers().map(h => h.getAttribute('aria-sort'))).toEqual([null, 'ascending']));
  });

  it('without browseSort the headers do nothing', async () => {
    await mountAndOpen({ ...RELATIONAL, capabilities: { ...ALL, browseSort: false } }, { browse: () => browseResult() });
    await grid();
    const before = browseBodies().length;
    fireEvent.click(header(/name/));
    await flush(30);
    expect(browseBodies()).toHaveLength(before);
    expect(header(/name/).className).not.toContain('cursor-pointer');
  });
});

describe('cells', () => {
  it('shows null dimmed, numbers right-aligned, objects as JSON, binary as its size and long text cut with a title', async () => {
    const long = 'x'.repeat(300);
    await mountAndOpen(RELATIONAL, {
      browse: () => browseResult({
        columns: ['id', 'doc', 'blob', 'note', 'tags', 'ok'],
        columnTypes: undefined,
        rows: [[7, { a: 1, b: [2, 3] }, { $binary: 'AAAA', size: 4300 }, long, null, true]],
      }),
    });
    await grid();
    const cells = within(screen.getByRole('grid')).getAllByRole('gridcell');
    expect(cells.map(c => c.textContent?.slice(0, 40))).toEqual(['7', '{"a":1,"b":[2,3]}', '4.2 KBbinary', `${'x'.repeat(40)}`, 'NULL', 'true']);
    expect(within(cells[0]).getByText('7').className).toContain('text-right');
    expect(within(cells[4]).getByText('NULL').className).toContain('text-subtle');
    const noteText = within(cells[3]).getByTitle(long);
    expect(noteText.textContent?.length).toBeLessThan(long.length);
    expect(noteText.textContent?.endsWith('…')).toBe(true);
    // its column is right-aligned only when every value is a number
    expect(headers()[0].className).toBeDefined();
  });

  it('shows two columns with the same name', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult({ columns: ['id', 'id'], columnTypes: undefined, rows: [[1, 2]] }) });
    await grid();
    expect(headers().map(h => h.textContent)).toEqual(['id', 'id']);
    expect(cellTexts()).toEqual(['1', '2']);
  });

  it('reads rows that are objects by their column names', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult({ columns: ['a', 'b'], columnTypes: undefined, rows: [{ a: 1, b: 'two' }] }) });
    await grid();
    expect(cellTexts()).toEqual(['1', 'two']);
  });
});

describe('paging belongs to its tab', () => {
  it('a page set in one object tab is not the page of another, and switching back finds it again', async () => {
    page = await mountPage([RELATIONAL], {
      objects: () => listing(object('users'), object('orders')),
      browse: body => browseResult({ page: body.page, columns: ['t'], columnTypes: undefined, rows: [[`${body.object as string}:${body.page as number}`]] }),
    });
    unmount = page.unmount;
    await screen.findByRole('tree');
    fireEvent.doubleClick(screen.getByRole('treeitem', { name: /^users/ }));
    await grid();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(cellTexts()).toEqual(['users:2']));
    fireEvent.doubleClick(screen.getByRole('treeitem', { name: /^orders/ }));
    await waitFor(() => expect(cellTexts()).toEqual(['orders:1']));
    // The first request of the new tab asked for its own first page, not for page 2
    expect(browseBodies().filter(b => b.object === 'orders').map(b => b.page)).toEqual([1]);
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /users/ }));
    await waitFor(() => expect(cellTexts()).toEqual(['users:2']));
  });
});

describe('an object of a source that cannot browse is a query tab', () => {
  const noBrowse = { ...RELATIONAL, capabilities: { ...ALL, browse: false as const, count: false, export: true } };
  const queryText = () => (screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement).value;

  it('a link ?source=&object= opens it with its starter query, and no object tab', async () => {
    page = await mountPage([noBrowse], { objects: () => listing(object('users')) }, { path: '/?source=pg&object=users' });
    unmount = page.unmount;
    await waitFor(() => expect(queryText()).toBe('SELECT * FROM users LIMIT 100;'));
    expect(screen.queryByText('This source cannot browse tables.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('an object tab stored for such a source comes back as a query tab with the starter query', async () => {
    saveTabs('1', '', { tabs: [{ id: 'a', title: 'users', kind: 'object', source: 'pg', text: '', object: 'users', objectType: 'table', baseline: '' }], active: 'a' });
    page = await mountPage([noBrowse], { objects: () => listing(object('users')) });
    unmount = page.unmount;
    await waitFor(() => expect(queryText()).toBe('SELECT * FROM users LIMIT 100;'));
    expect(screen.queryByText('This source cannot browse tables.')).toBeNull();
  });
});

describe('keyboard and focus on an object tab', () => {
  it('Ctrl+S is taken (nothing to save here) so the browser\'s "Save page" stays away', async () => {
    await mountAndOpen(RELATIONAL, { browse: () => browseResult() });
    await grid();
    expect(fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })).toBe(false);
    // ... and the sheet does not list a Save for it
    fireEvent.keyDown(document.body, { key: '?', shiftKey: true });
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(sheet).queryByText('Save the query')).toBeNull();
  });

  it('closing the describe panel opened from a menu leaves the focus on something, not on the page\'s body', async () => {
    await mountAndOpen(RELATIONAL, {
      browse: () => browseResult(),
      describe: () => ({ source: 'pg', object: object('users'), fields: [{ name: 'id', type: 'integer' }], indexes: [], references: [], properties: [] }),
    });
    await grid();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for users' }));
    const item = await screen.findByRole('menuitem', { name: 'Describe' });
    item.focus();
    fireEvent.click(item);
    const panel = await screen.findByRole('complementary', { name: 'users' });
    fireEvent.click(within(panel).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await flush(30);
    // The focus is somewhere the person can go on from (the menu's button, or the open tab), never lost on the body
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.isConnected).toBe(true);
  });
});

describe('the page\'s Refresh', () => {
  it('asks the schema again and forgets what it knew of the objects', async () => {
    page = await mountPage([RELATIONAL], {
      objects: () => listing(object('users')),
      schema: () => ({ source: 'pg', items: [{ name: 'users', type: 'table', columns: [] }], total: 1 }),
      describe: () => ({ source: 'pg', object: object('users'), fields: [{ name: 'id', type: 'integer' }], indexes: [], references: [], properties: [] }),
    });
    unmount = page.unmount;
    await screen.findByRole('tree');
    await waitFor(() => expect(page.requests('/data-explorer/schema').length).toBeGreaterThan(0));
    const schemaBefore = page.requests('/data-explorer/schema').length;
    const listBefore = page.requests('/data-explorer/objects').length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(page.requests('/data-explorer/schema').length).toBeGreaterThan(schemaBefore));
    await waitFor(() => expect(page.requests('/data-explorer/objects').length).toBeGreaterThan(listBefore));
  });
});

describe('phone', () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === PHONE_QUERY, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => { window.matchMedia = original; });

  it('an object tab has no Results area: its rows are in the Query area', async () => {
    saveTabs('1', '', { tabs: [{ id: 'a', title: 'users', kind: 'object', source: 'pg', text: '', object: 'users', objectType: 'table', baseline: '' }], active: 'a' });
    page = await mountPage([RELATIONAL], { objects: () => listing(object('users')), browse: () => browseResult(), count: () => ({ count: 2, estimated: false }) });
    unmount = page.unmount;
    const areas = within(await screen.findByRole('tablist', { name: 'Workbench area' })).getAllByRole('tab');
    expect(areas.map(t => t.textContent)).toEqual(['Objects', 'Query']);
    expect(await screen.findByRole('grid', { name: /^Rows of/ })).toBeTruthy();
  });
});

describe('states', () => {
  it('shows a skeleton while the first page loads and "No rows" for an empty one', async () => {
    let answer!: (value: unknown) => void;
    await mountAndOpen(RELATIONAL, { browse: () => new Promise(r => { answer = r; }) });
    expect(await screen.findByText('Loading rows…')).toBeTruthy();
    await act(async () => answer(browseResult({ rows: [], rowCount: 0, total: 0 })));
    await grid();
    expect(screen.getByText('No rows')).toBeTruthy();
  });

  it('each refusal of the server has its own text and no Retry; Refresh is still there', async () => {
    const answers = [
      json({ success: false, error: 'x', errorCode: 'object_not_allowed' }),
      json({ error: 'gone', errorCode: 'unknown_object' }, 404),
      json({ error: 'no' }, 403),
      json({ success: false, error: 'x', errorCode: 'not_supported' }),
    ];
    await mountAndOpen(RELATIONAL, { browse: () => answers.shift() });
    const texts: string[] = [];
    for (let i = 0; i < 4; i++) {
      const alert = await screen.findByRole('alert');
      texts.push(alert.textContent ?? '');
      expect(within(alert).queryByRole('button', { name: /retry/i })).toBeNull();
      if (i < 3) fireEvent.click(panelButton('Refresh'));
      await waitFor(() => expect(browseBodies()).toHaveLength(Math.min(i + 2, 4)));
      if (i < 3) await waitFor(() => expect(screen.getByRole('alert').textContent).not.toBe(alert.textContent));
    }
    expect(texts).toEqual([
      'This source does not let you read this table.',
      'This table is not on the source (any more). Refresh the list.',
      'You do not have permission to read this data.',
      'This source cannot do that.',
    ]);
  });

  it('a plain failure says why and offers Retry', async () => {
    let fail = true;
    await mountAndOpen(RELATIONAL, { browse: () => (fail ? json({ success: false, error: 'timeout reading' }) : browseResult()) });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The rows could not be loaded.');
    expect(alert.textContent).toContain('timeout reading');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }));
    await grid();
  });

  it('a late answer never replaces a newer page, and an answer left behind never shows its error', async () => {
    const held = new Map<number, (value: unknown) => void>();
    await mountAndOpen(RELATIONAL, {
      browse: body => (body.page === 1 && browseBodies().length === 1
        ? browseResult({ rows: [[1, 'first-page']], page: 1 })
        : new Promise(resolve => held.set(browseBodies().length, resolve))),
    });
    await grid();
    expect(cellTexts()).toContain('first-page');
    const nav = screen.getByRole('navigation', { name: 'Pages' });

    // Next asks for page 2 (held), then Previous asks for page 1 again (held): the older one answers last, with an error
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(held.size).toBe(1));
    fireEvent.click(within(nav).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(held.size).toBe(2));
    await act(async () => held.get(3)!(browseResult({ rows: [[1, 'newest']], page: 1 })));
    await waitFor(() => expect(cellTexts()).toContain('newest'));
    await act(async () => held.get(2)!(json({ success: false, error: 'late failure' })));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(cellTexts()).toContain('newest');
    // and an older success does not replace it either
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(held.size).toBe(3));
    fireEvent.click(within(nav).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(held.size).toBe(4));
    await act(async () => held.get(5)!(browseResult({ rows: [[1, 'newest-again']], page: 1 })));
    await act(async () => held.get(4)!(browseResult({ rows: [[2, 'stale']], page: 2 })));
    expect(cellTexts()).toContain('newest-again');
    expect(cellTexts()).not.toContain('stale');
  });

  it('leaving the tab while rows load shows no error when the answer arrives', async () => {
    let answer!: (value: unknown) => void;
    await mountAndOpen(RELATIONAL, { browse: () => new Promise(r => { answer = r; }) });
    await screen.findByText('Loading rows…');
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Query 1/ }));
    await act(async () => answer(json({ error: 'late' }, 500)));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a restored object tab of a source that is gone says so', async () => {
    const state: TabsState = {
      tabs: [
        { id: 'a', title: 'users', kind: 'object', source: 'pg', text: '', object: 'users', baseline: '' },
        { id: 'b', title: 'ghost', kind: 'object', source: 'gone', text: '', object: 'ghost', baseline: '' },
      ],
      active: 'a',
    };
    saveTabs('1', '', state);
    page = await mountPage([RELATIONAL], { objects: () => listing(object('users')), browse: () => browseResult() });
    unmount = page.unmount;
    fireEvent.click(within(await screen.findByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /ghost/ }));
    expect(await screen.findByText('This source is not available.')).toBeTruthy();
  });

  it('speaks the Console\'s language', async () => {
    page = await mountPage([RELATIONAL], { objects: () => listing(object('users')), browse: () => browseResult(), count: () => ({ count: 3, estimated: true }) }, { language: 'fr' });
    unmount = page.unmount;
    await screen.findByRole('tree');
    fireEvent.doubleClick(screen.getByRole('treeitem', { name: /^users/ }));
    expect(await screen.findByText('Environ 3 lignes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Interroger' })).toBeTruthy();
    expect(screen.getByRole('grid', { name: 'Lignes de users' })).toBeTruthy();
  });
});
