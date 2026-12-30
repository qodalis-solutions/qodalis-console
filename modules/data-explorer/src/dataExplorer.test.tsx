// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainCodeEditor, chooseOption } from '@qodalis/console-kit/testing';
import { LOCALES, type ConsoleExtension, type ConsoleExtensionContext, type CodeEditorProps, type PageContextValue } from '@qodalis/console-kit';
import extension, { sourceOf } from './index';
import { messages } from './messages';
import { emptyTab, loadTabs, saveTabs } from './state/tabs';

// CodeMirror is covered by the kit's tests; here the editor is a text area that records its props
const editorProps: CodeEditorProps[] = [];
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => {
    editorProps.push(props);
    return <PlainCodeEditor {...props} />;
  },
}));

const SOURCES = [
  {
    name: 'demo-sqlite',
    description: 'Demo SQLite database',
    language: 'sql',
    defaultOutputFormat: 'table',
    templates: [{ name: 'list_tables', query: "SELECT name FROM sqlite_master WHERE type='table';" }],
    parameters: [],
    readOnly: true,
    canExport: true,
    dialect: 'sqlite',
  },
  { name: 'cache', description: 'Redis', language: 'redis', defaultOutputFormat: 'json', templates: [], parameters: [], readOnly: false },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const table = (name: string) => ({ name, type: 'table', columns: [{ name: 'id', type: 'INTEGER', nullable: false, primaryKey: true }] });
let tables = [table('users')];
/** An older server: answers the whole schema as `{ source, tables }` whatever the query. */
let oldSchema = false;

let fetcher: (path: string, init?: RequestInit) => Promise<Response>;
let host: HTMLDivElement;
let unmount: (() => void) | void;
let path: string;
let pathListeners: Set<(p: string) => void>;

function server(execute: (body: { source: string; query: string; parameters?: Record<string, unknown> }) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/data-explorer/sources')) return json(SOURCES);
    if (url.includes('/data-explorer/schema')) {
      if (oldSchema) return json({ source: 'demo-sqlite', tables });
      // Like the Node server: q filters on the table name, by name, then the page
      const query = new URL(url, 'http://host').searchParams;
      const q = (query.get('q') ?? '').toLowerCase();
      const size = Number(query.get('size') ?? 20);
      const page = Number(query.get('page') ?? 1);
      const found = tables.filter(t => t.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
      return json({ source: 'demo-sqlite', items: found.slice((page - 1) * size, page * size), total: found.length });
    }
    if (url.endsWith('/data-explorer/execute')) return execute(JSON.parse(String(init?.body)));
    return json({ error: 'not found' }, 404);
  });
  fetcher = fetchMock;
  return fetchMock;
}

/** What the page published with `usePageContext`. */
let published: PageContextValue | undefined;

function context(): ConsoleExtensionContext {
  return {
    extension: { id: 'data-explorer', title: 'Data explorer', entry: '/x.js' },
    apiBase: '',
    fetch: (p, init) => fetcher(p, init),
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
    onServerEvent: () => () => {},
    notify: () => {},
    confirm: async () => true,
    consoleVersion: 'test',
    apiVersion: 1,
    page: () => ({ route: '/x/data-explorer', ...(published ? { page: published } : {}) }),
    setPage: value => { published = value; },
  };
}

async function renderPage() {
  await act(async () => {
    unmount = await (extension as ConsoleExtension).mount(host, context());
  });
}

beforeEach(() => {
  localStorage.clear();
  tables = [table('users')];
  oldSchema = false;
  editorProps.length = 0;
  path = '/';
  pathListeners = new Set();
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => {
    if (typeof unmount === 'function') unmount();
  });
  host.remove();
});

describe('data explorer page', () => {
  it('publishes the source of the active tab as the page context, and the other one after the source is changed', async () => {
    server(() => json({ success: true, source: 'x', executionTime: 1, columns: [], rows: [], rowCount: 0, truncated: false, error: null }));
    await renderPage();
    await screen.findByRole('navigation', { name: 'Sources' });
    await waitFor(() => expect(published).toMatchObject({ plugin: 'data-explorer', kind: 'source', id: 'demo-sqlite', title: 'demo-sqlite', data: { language: 'sql', dialect: 'sqlite', readOnly: true } }));
    await chooseOption('Source', 'cache');
    await waitFor(() => expect(published?.id).toBe('cache'));
    act(() => {
      if (typeof unmount === 'function') unmount();
    });
    unmount = undefined;
    expect(published).toBeUndefined();
  });

  it('lists sources with their badges and runs a template', async () => {
    const queries: string[] = [];
    server(body => {
      queries.push(body.query);
      return json({ success: true, source: body.source, executionTime: 7, columns: ['name'], rows: [['users'], ['orders']], rowCount: 2, truncated: true, error: null });
    });
    await renderPage();

    const nav = await screen.findByRole('navigation', { name: 'Sources' });
    expect(within(nav).getByText('demo-sqlite')).toBeTruthy();
    expect(within(nav).getByText('Read-only')).toBeTruthy();
    expect(within(nav).getByText('Export allowed')).toBeTruthy();
    // The picker shows the badges of the active tab's source: the other source is writable
    await chooseOption('Source', 'cache');
    expect(within(screen.getByRole('navigation', { name: 'Sources' })).getByText('Writes allowed')).toBeTruthy();
    await chooseOption('Source', 'demo-sqlite');

    // Nothing to run until there is a query
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: 'Templates' }));
    fireEvent.click(screen.getByRole('option', { name: /list_tables/ }));
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('orders')).toBeTruthy();
    expect(screen.getByText('2 rows')).toBeTruthy();
    expect(screen.getByText('7 ms')).toBeTruthy();
    expect(screen.getByText('Truncated')).toBeTruthy();
    expect(queries).toEqual(["SELECT name FROM sqlite_master WHERE type='table';"]);
  });

  const OK = () => json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null });
  const runButton = () => screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement;
  /** The names the panel shows, as written in the query (`:max`). */
  const names = () => [...document.querySelectorAll('[data-param-row] > div > button')].map(el => el.textContent);
  /** The value control of a parameter (by its name). */
  const value = (name: string) => screen.getByLabelText(name);
  /** What each row's Type select shows. */
  const typesShown = () => screen.getAllByRole('combobox', { name: /^Type: / }).map(el => el.closest('[data-select-root]')?.querySelector('[data-select-value]')?.textContent ?? '');
  const typeOf = (name: string) => screen.getByRole('combobox', { name: `Type: ${name}` });
  async function pickType(name: string, option: string) {
    fireEvent.click(typeOf(name));
    fireEvent.click(screen.getByRole('option', { name: option }));
    await act(async () => {});
  }
  async function openParameters(query: string) {
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: query } });
    { const b = await screen.findByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
  }

  it('shows the dialect of a source and sends each parameter typed as the panel says', async () => {
    const bodies: { query: string; parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    const nav = await screen.findByRole('navigation', { name: 'Sources' });
    expect(within(nav).getByText('sqlite')).toBeTruthy();

    // every name starts as Auto, in order of first appearance, once each
    await openParameters('SELECT * FROM t WHERE a = @name AND b = @user_id AND c = @is_on AND d = @created_at AND e IN (@ids) AND f = @name AND g = @x AND h = @y');
    expect(names()).toEqual(['@name', '@user_id', '@is_on', '@created_at', '@ids', '@x', '@y']);
    expect(typesShown()).toEqual(Array(7).fill('Auto'));

    fireEvent.change(value('name'), { target: { value: 'abc' } });
    await pickType('user_id', 'Integer');
    fireEvent.change(value('user_id'), { target: { value: '42' } });
    await pickType('is_on', 'Boolean');
    fireEvent.click(screen.getByRole('switch', { name: 'is_on' }));
    await pickType('created_at', 'Date and time');
    fireEvent.change(value('created_at'), { target: { value: '2026-01-31T23:00' } });
    // the list: comma-separated, with an item type
    await pickType('ids', 'List');
    await pickType('x', 'Null');
    await pickType('y', 'Number');
    fireEvent.click(screen.getByRole('combobox', { name: 'Item type' }));
    fireEvent.click(screen.getByRole('option', { name: 'Integer' }));
    await act(async () => {});
    fireEvent.change(value('ids'), { target: { value: '7, 8' } });
    fireEvent.change(value('y'), { target: { value: '1.5' } });
    // null has no field, only a muted NULL
    expect(screen.queryByLabelText('x')).toBeNull();
    expect(screen.getByText('NULL')).toBeTruthy();

    // The editor completes @names from the text
    expect(editorProps[editorProps.length - 1].parameters).toEqual(['name', 'user_id', 'is_on', 'created_at', 'ids', 'x', 'y']);
    expect(runButton().disabled).toBe(false);
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({
      name: 'abc', user_id: 42, is_on: true, created_at: new Date(2026, 0, 31, 23, 0).toISOString(), ids: [7, 8], x: null, y: 1.5,
    });
    expect(bodies[0].parameters!.created_at).toMatch(/^2026-.*Z$/);

    // A name that leaves the text takes its row away and is not sent; typing it again brings the value back
    const query = screen.getByLabelText('Query');
    fireEvent.change(query, { target: { value: 'SELECT * FROM t WHERE a = @name AND c = @is_on' } });
    expect(names()).toEqual(['@name', '@is_on']);
    fireEvent.click(runButton());
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].parameters).toEqual({ name: 'abc', is_on: true });
    fireEvent.change(query, { target: { value: 'SELECT * FROM t WHERE a = @name AND c = @is_on AND b = :user_id' } });
    expect(names()).toEqual(['@name', '@is_on', ':user_id']);
    expect(typesShown()).toEqual(['Auto', 'Boolean', 'Integer']);
    expect((value('user_id') as HTMLInputElement).value).toBe('42');
  });

  it('gives every row the same name and type widths, so the value fields line up', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('SELECT @a, @longer_name, @c');
    await pickType('c', 'Date and time');
    const buttons = screen.getAllByRole('button', { name: /^Select @/ });
    expect(buttons).toHaveLength(3);
    expect(new Set(buttons.map(b => b.style.width)).size).toBe(1);
    const types = screen.getAllByRole('combobox', { name: /^Type:/ });
    expect(new Set(types.map(c => c.closest('span[style]')?.getAttribute('style'))).size).toBe(1);
  });

  it('sends a date as YYYY-MM-DD and a text that looks like a number as text', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @d, @t');
    await pickType('d', 'Date');
    fireEvent.change(value('d'), { target: { value: '2026-01-31' } });
    await pickType('t', 'Text');
    fireEvent.change(value('t'), { target: { value: '42' } });
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({ d: '2026-01-31', t: '42' });
  });

  it('Auto sends a plain number as a number, true/false as a boolean and the rest as text, and says what it inferred', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @n, @b, @s, @z');
    fireEvent.change(value('n'), { target: { value: '5' } });
    fireEvent.change(value('b'), { target: { value: 'true' } });
    fireEvent.change(value('s'), { target: { value: 'abc' } });
    fireEvent.change(value('z'), { target: { value: '007' } });
    const hint = (name: string) => value(name).parentElement?.querySelector('span[aria-hidden]')?.textContent;
    expect([hint('n'), hint('b'), hint('s'), hint('z')]).toEqual(['number', 'boolean', 'text', 'text']);
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({ n: 5, b: true, s: 'abc', z: '007' });
  });

  it('marks an invalid value on its row and disables Run until it is fixed (integers reject decimals)', async () => {
    const bodies: unknown[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @limit');
    await pickType('limit', 'Integer');
    // empty: missing (marked, Run does not call the server), not an error
    expect(value('limit').getAttribute('aria-invalid')).toBe('true');
    expect(value('limit').getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(value('limit'), { target: { value: '1.5' } });
    expect(value('limit').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Not a whole number');
    expect(value('limit').getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    expect(runButton().disabled).toBe(true);
    expect(runButton().title).toBe('Fix: limit');
    fireEvent.change(value('limit'), { target: { value: '15' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(value('limit').getAttribute('aria-invalid')).toBeNull();
    expect(runButton().disabled).toBe(false);
    // a list with an item the item type rejects
    await pickType('limit', 'List');
    fireEvent.click(screen.getByRole('combobox', { name: 'Item type' }));
    fireEvent.click(screen.getByRole('option', { name: 'Number' }));
    await act(async () => {});
    fireEvent.change(value('limit'), { target: { value: 'abc' } });
    expect(screen.getByRole('alert').textContent).toBe('Invalid item: abc');
    expect(runButton().disabled).toBe(true);
    expect(bodies).toHaveLength(0);
  });

  it('an empty text is a value only when the empty-text option is ticked', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @note');
    // Auto: no option, empty means missing
    expect(screen.queryByLabelText('Empty text')).toBeNull();
    fireEvent.click(runButton());
    expect(bodies).toHaveLength(0);
    await pickType('note', 'Text');
    fireEvent.click(screen.getByLabelText('Empty text'));
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({ note: '' });
    // typing hides the option, clearing the text makes the value missing again
    fireEvent.change(value('note'), { target: { value: 'x' } });
    expect(screen.queryByLabelText('Empty text')).toBeNull();
    fireEvent.change(value('note'), { target: { value: '' } });
    expect((screen.getByLabelText('Empty text') as HTMLInputElement).checked).toBe(false);
  });

  it('keeps the types and values per source and query text for the next run', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    const query = 'SELECT * FROM t WHERE a = @limit AND b = @who';
    await openParameters(query);
    await pickType('limit', 'Integer');
    fireEvent.change(value('limit'), { target: { value: '10' } });
    await pickType('who', 'Number');
    fireEvent.change(value('who'), { target: { value: '2.5' } });
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    // Kept per server and user (a shared browser profile does not show one person's values to another)
    const stored = Object.keys(localStorage).filter(k => k.startsWith('qodalis-console.data-explorer.parameters.'));
    expect(stored).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(stored[0])!)).toBeTruthy();

    // A new page (a reload) gets them back with the tab
    document.body.innerHTML = '';
    act(() => { if (typeof unmount === 'function') unmount(); });
    host.remove();
    host = document.createElement('div');
    document.body.appendChild(host);
    await renderPage();
    await openParameters(query);
    expect(names()).toEqual(['@limit', '@who']);
    expect(typesShown()).toEqual(['Integer', 'Number']);
    expect((value('limit') as HTMLInputElement).value).toBe('10');
    expect((value('who') as HTMLInputElement).value).toBe('2.5');
    // The new name gets a fresh Auto row
    fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'SELECT @other' } });
    expect(typesShown()).toEqual(['Auto']);
  });

  it('shows no row for a half-typed name that left the text (@m, @mi on the way to @min), and nothing of it is sent', async () => {
    server(() => OK());
    await renderPage();
    const query = await screen.findByLabelText('Query');
    for (const text of ['SELECT * FROM t WHERE a >= @m', 'SELECT * FROM t WHERE a >= @mi', 'SELECT * FROM t WHERE a >= @min']) fireEvent.change(query, { target: { value: text } });
    expect(names()).toEqual(['@min']);
    fireEvent.change(value('min'), { target: { value: '5' } });
    // the value is remembered for the tab: typing the name again brings it back
    fireEvent.change(query, { target: { value: 'SELECT 1' } });
    expect(names()).toEqual([]);
    fireEvent.change(query, { target: { value: 'SELECT @min' } });
    expect((value('min') as HTMLInputElement).value).toBe('5');
  });

  it('opens the panel by itself for :name, sends it as @name, and does not run while a parameter has no value', async () => {
    const bodies: { query: string; parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    const query = await screen.findByLabelText('Query');
    // no panel without a parameter
    expect(screen.queryByRole('region', { name: 'Parameters' })).toBeNull();
    fireEvent.change(query, { target: { value: 'select id from customers where id <= :max and n::int > 0' } });
    // one row for :max (the cast is not a parameter), open without a click
    await waitFor(() => expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('true'));
    expect(names()).toEqual([':max']);
    // Run without a value: nothing is sent, the missing one is named and its field has the focus
    fireEvent.click(runButton());
    expect((await screen.findByRole('alert', { name: '' })).textContent).toContain('max');
    expect(bodies).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(value('max')));
    // With a value (Enter in the field runs): the server gets @max and the value
    fireEvent.change(value('max'), { target: { value: '3' } });
    fireEvent.keyDown(value('max'), { key: 'Enter' });
    await screen.findByText('1 row');
    expect(bodies[0].query).toBe('select id from customers where id <= @max and n::int > 0');
    expect(bodies[0].parameters).toEqual({ max: 3 });
    // a name that goes away takes its row with it: the panel is empty, and says how to write one
    fireEvent.change(query, { target: { value: 'select 1' } });
    expect(names()).toEqual([]);
    expect(screen.getByText(/Write @name in the query/)).toBeTruthy();
  });

  const view = (name: 'Form' | 'Raw' | 'Preview') => fireEvent.click(screen.getByRole('button', { name }));
  const rawBox = () => screen.getByLabelText('Parameters as JSON') as HTMLTextAreaElement;
  const setRaw = (text: string) => fireEvent.change(rawBox(), { target: { value: text } });

  it('summarises the values when collapsed, with a missing one as ? and the count in a badge', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('SELECT :max, :since, :other');
    fireEvent.change(value('max'), { target: { value: '5' } });
    await pickType('since', 'Date');
    fireEvent.change(value('since'), { target: { value: '2026-01-01' } });
    expect(screen.getByRole('button', { name: /Parameters/ }).textContent).toContain('3');
    fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
    // collapsed, the header with the values stays above the bar
    const toggle = screen.getByRole('button', { name: /Parameters/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('max = 5 · since = 2026-01-01 · other = ?');
    expect(toggle.querySelector('.truncate .text-warning')?.textContent).toContain('other = ?');
    // a manual collapse is remembered for the tab
    expect(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('qodalis-console.data-explorer.parameters-open'))!)!)).toBeTruthy();
  });

  it('shows the rows in the order of the text and follows it when the names are reordered, added or removed', async () => {
    server(() => OK());
    await renderPage();
    const query = await screen.findByLabelText('Query');
    fireEvent.change(query, { target: { value: 'select :b, :a' } });
    expect(names()).toEqual([':b', ':a']);
    fireEvent.change(value('a'), { target: { value: '1' } });
    fireEvent.change(query, { target: { value: 'select @a, :b, :c' } });
    expect(names()).toEqual(['@a', ':b', ':c']);
    expect((value('a') as HTMLInputElement).value).toBe('1');
    fireEvent.change(query, { target: { value: 'select :c' } });
    expect(names()).toEqual([':c']);
  });

  it('Enter in a value runs, Escape goes back to the editor, Tab goes to the next value, and a click on the name selects it in the editor', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('select :a, :b');
    fireEvent.change(value('a'), { target: { value: '1' } });
    fireEvent.change(value('b'), { target: { value: '2' } });
    value('a').focus();
    fireEvent.keyDown(value('a'), { key: 'Tab' });
    expect(document.activeElement).toBe(value('b'));
    fireEvent.keyDown(value('b'), { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByLabelText('Query'));
    fireEvent.click(screen.getByRole('button', { name: 'Select :b in the query' }));
    const editor = screen.getByLabelText('Query') as HTMLTextAreaElement;
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe(':b');
    fireEvent.keyDown(value('a'), { key: 'Enter' });
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({ a: 1, b: 2 });
  });

  it('marks a missing value on its row (accent, required hint, described by a text) and announces it', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('select :a');
    const field = value('a');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe('This parameter needs a value');
    expect(field.closest('[data-param-row]')?.className).toContain('border-warning');
    expect(field.parentElement?.textContent).toContain('required');
    expect(screen.getByRole('region', { name: 'Parameters' })).toBeTruthy();
    fireEvent.change(field, { target: { value: '1' } });
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  describe('layout by the width of the query pane', () => {
    const observers: { callback: ResizeObserverCallback; target?: Element }[] = [];
    const original = globalThis.ResizeObserver;
    beforeEach(() => {
      observers.length = 0;
      globalThis.ResizeObserver = class {
        entry: { callback: ResizeObserverCallback; target?: Element };
        constructor(callback: ResizeObserverCallback) { this.entry = { callback }; observers.push(this.entry); }
        observe(target: Element) { this.entry.target = target; }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    });
    afterEach(() => { globalThis.ResizeObserver = original; });
    const resize = (width: number) => act(() => {
      for (const o of observers) o.callback([{ contentRect: { width }, target: o.target } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    });

    it('sits in a column beside the editor from 840 px, below it on a narrower pane, and below again when collapsed', async () => {
      server(() => OK());
      await renderPage();
      await openParameters('select :a');
      const region = () => screen.getByRole('region', { name: 'Parameters' });
      const beside = () => region().parentElement?.className.includes('w-80') === true;
      resize(839);
      expect(beside()).toBe(false);
      resize(840);
      expect(beside()).toBe(true);
      resize(1400);
      expect(beside()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
      expect(beside()).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
      resize(500);
      expect(beside()).toBe(false);
    });
  });

  describe('Preview: what is really sent', () => {
    /** The text of a read-only editor of the preview. */
    const shown = (label: string) => (screen.getByLabelText(label) as HTMLTextAreaElement).value;

    it('is the statement and the parameters of the request that Run posts, for several type mixes', async () => {
      const posted: { query: string; parameters?: Record<string, unknown> }[] = [];
      server(body => { posted.push(body); return OK(); });
      await renderPage();
      await openParameters('select :a, :b, @c, :d, :e, :f where x in (:g) and h = :h');
      view('Preview');
      // nothing has a value yet: no fake value, a marker line for each and a note that it will not be sent
      expect(shown('Parameters as sent')).toContain('// a: no value yet');
      expect(within(screen.getByRole('region', { name: 'Parameters' })).getByRole('status').textContent).toContain('The query is not sent until these have a value: a, b, c, d, e, f, g, h');
      view('Form');
      fireEvent.change(value('a'), { target: { value: '5' } });
      fireEvent.change(value('b'), { target: { value: 'A%' } });
      fireEvent.change(value('c'), { target: { value: '9007199254740993' } });
      await pickType('d', 'Date and time');
      fireEvent.change(value('d'), { target: { value: '2026-01-31T23:00' } });
      await pickType('e', 'Null');
      await pickType('f', 'Boolean');
      fireEvent.click(screen.getByRole('switch', { name: 'f' }));
      await pickType('g', 'List');
      fireEvent.click(screen.getByRole('combobox', { name: 'Item type' }));
      fireEvent.click(screen.getByRole('option', { name: 'Integer' }));
      await act(async () => {});
      fireEvent.change(value('g'), { target: { value: '1, 2, 3' } });
      await pickType('h', 'Text');
      fireEvent.click(screen.getByLabelText('Empty text'));
      view('Preview');
      expect(within(screen.getByRole('region', { name: 'Parameters' })).queryByRole('status')).toBeNull();
      const preview = { statement: shown('Statement as sent'), parameters: shown('Parameters as sent') };
      expect(preview.statement).toBe('select @a, @b, @c, @d, @e, @f where x in (@g) and h = @h');
      fireEvent.click(runButton());
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(preview.statement).toBe(posted[0].query);
      expect(preview.parameters).toBe(JSON.stringify(posted[0].parameters, null, 2));
      expect(posted[0].parameters).toEqual({ a: 5, b: 'A%', c: '9007199254740993', d: new Date(2026, 0, 31, 23, 0).toISOString(), e: null, f: true, g: [1, 2, 3], h: '' });
      // it follows the values live
      view('Form');
      fireEvent.change(value('a'), { target: { value: 'seven' } });
      view('Preview');
      expect(shown('Parameters as sent')).toContain('"a": "seven"');
      fireEvent.click(runButton());
      await waitFor(() => expect(posted).toHaveLength(2));
      expect(shown('Parameters as sent')).toBe(JSON.stringify(posted[1].parameters, null, 2));
    });

    it('follows what Run sends: the selected text when there is a selection', async () => {
      server(() => OK());
      await renderPage();
      await openParameters('select :a from t where :b');
      view('Preview');
      expect(screen.getByText('Run sends the whole text.')).toBeTruthy();
      const editor = screen.getByLabelText('Query') as HTMLTextAreaElement;
      editor.setSelectionRange(7, 9);
      fireEvent.select(editor);
      expect(screen.getByText('Run sends the selected text.')).toBeTruthy();
      expect(shown('Statement as sent')).toBe('@a');
    });

    it('copies the parameters', async () => {
      server(() => OK());
      await renderPage();
      const written: string[] = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { written.push(t); } } });
      await openParameters('select :a');
      fireEvent.change(value('a'), { target: { value: '1' } });
      view('Preview');
      fireEvent.click(screen.getByRole('button', { name: 'Copy the parameters' }));
      await waitFor(() => expect(written).toEqual(['{\n  "a": 1\n}']));
    });
  });

  describe('Raw: the parameters as a JSON document', () => {
    it('is the form in another shape: form changes appear in it at once, in the order of the query, with the sent types', async () => {
      server(() => OK());
      await renderPage();
      await openParameters('select :max, :pattern, :since, :ids, :flag, :note');
      view('Raw');
      expect(rawBox().value).toContain('"max": null /* missing */');
      view('Form');
      fireEvent.change(value('max'), { target: { value: '5' } });
      fireEvent.change(value('pattern'), { target: { value: 'A%' } });
      await pickType('since', 'Date');
      fireEvent.change(value('since'), { target: { value: '2026-01-01' } });
      await pickType('ids', 'List');
      fireEvent.click(screen.getByRole('combobox', { name: 'Item type' }));
      fireEvent.click(screen.getByRole('option', { name: 'Integer' }));
      await act(async () => {});
      fireEvent.change(value('ids'), { target: { value: '1, 2, 3' } });
      await pickType('flag', 'Boolean');
      fireEvent.click(screen.getByRole('switch', { name: 'flag' }));
      await pickType('note', 'Null');
      view('Raw');
      expect(Object.keys(JSON.parse(rawBox().value))).toEqual(['max', 'pattern', 'since', 'ids', 'flag', 'note']);
      expect(JSON.parse(rawBox().value)).toEqual({ max: 5, pattern: 'A%', since: '2026-01-01', ids: [1, 2, 3], flag: true, note: null });
    });

    it('a valid edit updates the form values and types; a string stays Text; a 64-bit integer stays exact', async () => {
      const posted: { parameters?: Record<string, unknown> }[] = [];
      server(body => { posted.push(body); return OK(); });
      await renderPage();
      await openParameters('select :max, :pattern, :ids, :flag, :note, :big, :str, :empty');
      view('Raw');
      setRaw('{ "max": 5, "pattern": "A%", "ids": [1, 2, 3], "flag": true, "note": null, "big": 9007199254740993, "str": "5", "empty": "" }');
      view('Form');
      expect(typesShown()).toEqual(['Number', 'Text', 'List', 'Boolean', 'Null', 'Auto', 'Text', 'Text']);
      expect((value('max') as HTMLInputElement).value).toBe('5');
      expect((value('ids') as HTMLInputElement).value).toBe('1, 2, 3');
      expect((value('big') as HTMLInputElement).value).toBe('9007199254740993');
      expect((screen.getByLabelText('Empty text') as HTMLInputElement).checked).toBe(true);
      fireEvent.click(runButton());
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0].parameters).toEqual({ max: 5, pattern: 'A%', ids: [1, 2, 3], flag: true, note: null, big: '9007199254740993', str: '5', empty: '' });
      // the document is not reformatted by the edit
      view('Raw');
      expect(rawBox().value).toContain('"big": 9007199254740993, "str": "5"');
    });

    it('invalid JSON keeps the form as it was, shows the error with its place, blocks Run, and nothing typed is thrown away', async () => {
      const posted: unknown[] = [];
      server(body => { posted.push(body); return OK(); });
      await renderPage();
      await openParameters('select :a');
      fireEvent.change(value('a'), { target: { value: '1' } });
      view('Raw');
      const broken = '{\n  "a": 2,\n  "b": }';
      setRaw(broken);
      expect(screen.getByRole('alert').textContent).toBe('Line 3, column 8: Unexpected "}"');
      expect(runButton().disabled).toBe(true);
      expect(runButton().title).toContain('Fix the JSON first');
      expect(rawBox().value).toBe(broken);
      view('Form');
      expect((value('a') as HTMLInputElement).value).toBe('1');
      // the form still runs: Run is blocked only while Raw is the view
      expect(runButton().disabled).toBe(false);
      view('Raw');
      expect(rawBox().value).toBe(broken);
      setRaw('{ "a": 2 }');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(runButton().disabled).toBe(false);
      fireEvent.click(runButton());
      await waitFor(() => expect(posted).toHaveLength(1));
      expect((posted[0] as { parameters: unknown }).parameters).toEqual({ a: 2 });
    });

    it('keeps keys the query does not use (flagged, not sent) and flags missing ones, with a button that adds them as placeholders', async () => {
      const posted: { parameters?: Record<string, unknown> }[] = [];
      server(body => { posted.push(body); return OK(); });
      await renderPage();
      await openParameters('select :a, :b');
      view('Raw');
      setRaw('{ "a": 1, "extra": [1, {"x": 2}] }');
      expect(screen.getByText('Not used by the query, not sent: extra')).toBeTruthy();
      expect(screen.getByText('No value yet: b')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Add missing keys' }));
      expect(rawBox().value).toContain('"b": null /* missing */');
      expect(rawBox().value).toContain('"extra": [1, {"x": 2}]');
      expect(screen.queryByRole('button', { name: 'Add missing keys' })).toBeNull();
      // the placeholder is not a null: the value is still missing, and Run asks for it
      expect(screen.getByText('No value yet: b')).toBeTruthy();
      setRaw('{ "a": 1, "b": null }');
      fireEvent.click(runButton());
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0].parameters).toEqual({ a: 1, b: null });
    });

    it('a value that cannot be a parameter (an object) blocks Run and is kept', async () => {
      server(() => OK());
      await renderPage();
      await openParameters('select :a');
      view('Raw');
      setRaw('{ "a": {"x": 1} }');
      expect(screen.getByRole('alert').textContent).toContain('A parameter cannot have this value: a');
      expect(runButton().disabled).toBe(true);
      expect(rawBox().value).toBe('{ "a": {"x": 1} }');
    });

    it('Enter in the document does not run; Ctrl+Enter does; a pasted object works', async () => {
      const posted: unknown[] = [];
      server(body => { posted.push(body); return OK(); });
      await renderPage();
      await openParameters('select :a');
      view('Raw');
      setRaw('{ "a": 3 }');
      fireEvent.keyDown(rawBox(), { key: 'Enter' });
      expect(posted).toHaveLength(0);
      fireEvent.keyDown(rawBox(), { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(posted).toHaveLength(1));
    });

    it('a new name in the query appears in the document as a missing placeholder, a removed one leaves it', async () => {
      server(() => OK());
      await renderPage();
      const query = await screen.findByLabelText('Query');
      fireEvent.change(query, { target: { value: 'select :a' } });
      view('Raw');
      fireEvent.change(query, { target: { value: 'select :a, :b' } });
      expect(rawBox().value).toContain('"b": null /* missing */');
      // a name that left the query leaves the document too (what is remembered for it is invisible)
      fireEvent.change(query, { target: { value: 'select :b' } });
      expect(rawBox().value).not.toContain('"a"');
      expect(screen.queryByText(/Not used by the query/)).toBeNull();
    });
  });

  it('remembers the chosen view per tab', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('select :a');
    const pressed = () => ['Form', 'Raw', 'Preview'].filter(n => screen.getByRole('button', { name: n }).getAttribute('aria-pressed') === 'true');
    expect(pressed()).toEqual(['Form']);
    view('Preview');
    expect(pressed()).toEqual(['Preview']);
    // another tab starts on the form, and the first one is as it was left
    fireEvent.click(screen.getByRole('button', { name: /New tab/ }));
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select :b' } });
    expect(pressed()).toEqual(['Form']);
    view('Raw');
    fireEvent.click(screen.getByRole('tab', { name: /Query 1/ }));
    await waitFor(() => expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('select :a'));
    expect(pressed()).toEqual(['Preview']);
    fireEvent.click(screen.getByRole('tab', { name: /Query 2/ }));
    await waitFor(() => expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('select :b'));
    expect(pressed()).toEqual(['Raw']);
  });

  describe('the Parameters toggle, the empty state and the hint', () => {
    const bar = () => screen.getByRole('button', { name: 'Show parameters' });
    const text = () => screen.getByLabelText('Query') as HTMLTextAreaElement;

    it('is always in the bar for a source with parameters and absent for one without', async () => {
      server(() => OK());
      await renderPage();
      expect(bar().textContent).toBe('Parameters');
      expect(bar().getAttribute('aria-pressed')).toBe('false');
      await chooseOption('Source', 'cache');
      expect(screen.queryByRole('button', { name: 'Show parameters' })).toBeNull();
    });

    it('opens an empty state that teaches @name, with an example and an Insert parameter button that selects the name', async () => {
      server(() => OK());
      await renderPage();
      fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select * from t where id = ' } });
      fireEvent.click(bar());
      expect(bar().getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByText('Write @name in the query to use a parameter. Its value is sent separately, never pasted into the text.')).toBeTruthy();
      expect(screen.getByText('WHERE id = @id')).toBeTruthy();
      text().setSelectionRange(text().value.length, text().value.length);
      fireEvent.click(screen.getByRole('button', { name: 'Insert parameter' }));
      await waitFor(() => expect(text().value).toBe('select * from t where id = @name'));
      await waitFor(() => expect(text().value.slice(text().selectionStart, text().selectionEnd)).toBe('name'));
      expect(names()).toEqual(['@name']);
    });

    it('shows the count and a warning when a value is missing, and the panel toggles from the button', async () => {
      server(() => OK());
      await renderPage();
      fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select @a, @b' } });
      expect(bar().textContent).toContain('2');
      expect(screen.getByText('A parameter has no value')).toBeTruthy();
      expect(bar().getAttribute('aria-describedby')).toBeTruthy();
      fireEvent.change(value('a'), { target: { value: '1' } });
      fireEvent.change(value('b'), { target: { value: '2' } });
      expect(screen.queryByText('A parameter has no value')).toBeNull();
      // the button collapses it to the header line (values visible), and opens it again
      fireEvent.click(bar());
      expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('false');
      expect(screen.getByRole('button', { name: /Parameters/ }).textContent).toContain('a = 1 · b = 2');
      fireEvent.click(bar());
      expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('true');
    });

    it('opens by itself the first time a parameter appears, respects a manual collapse, and Run with a missing value expands it and focuses the field', async () => {
      const bodies: unknown[] = [];
      server(body => { bodies.push(body); return OK(); });
      await renderPage();
      const query = await screen.findByLabelText('Query');
      expect(screen.queryByRole('region', { name: 'Parameters' })).toBeNull();
      fireEvent.change(query, { target: { value: 'select @a' } });
      expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
      fireEvent.change(query, { target: { value: 'select @a, @b' } });
      expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('false');
      expect(screen.getByRole('button', { name: /Parameters/ }).textContent).toContain('a = ? · b = ?');
      fireEvent.click(runButton());
      expect(bodies).toHaveLength(0);
      await waitFor(() => expect(screen.getByRole('button', { name: /Parameters/ }).getAttribute('aria-expanded')).toBe('true'));
      await waitFor(() => expect(document.activeElement).toBe(value('a')));
    });

    it('shows the hint once: it goes away when dismissed, and never comes back', async () => {
      server(() => OK());
      await renderPage();
      await screen.findByLabelText('Query');
      expect(screen.getByRole('note').textContent).toContain('Use @name for values you want to change between runs');
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(screen.queryByRole('note')).toBeNull();
      act(() => unmount?.());
      host.remove(); host = document.createElement('div'); document.body.appendChild(host);
      await renderPage();
      await screen.findByLabelText('Query');
      expect(screen.queryByRole('note')).toBeNull();
    });

    it('the hint is not shown after a parameter was used', async () => {
      server(() => OK());
      await renderPage();
      fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select @a' } });
      // a half-typed name is not a use
      fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'select 1' } });
      expect(localStorage.getItem('qodalis-console.data-explorer.parameters-hint')).toBeNull();
      fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'select @a' } });
      fireEvent.change(value('a'), { target: { value: '1' } });
      fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'select 1' } });
      expect(screen.queryByRole('note')).toBeNull();
      expect(localStorage.getItem('qodalis-console.data-explorer.parameters-hint')).toBe('1');
    });

    it('Alt+P shows or hides the panel (it is in the shortcut sheet)', async () => {
      server(() => OK());
      await renderPage();
      await screen.findByLabelText('Query');
      fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', altKey: true });
      expect(bar().getAttribute('aria-pressed')).toBe('true');
      fireEvent.keyDown(document.body, { key: '?' });
      expect(await screen.findByText('Show or hide the parameters')).toBeTruthy();
    });
  });

  it('the label shows the placeholder as it is written, and one name with both prefixes is one parameter; Preview shows the rewrite', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('select :max, @min, :min');
    expect(names()).toEqual([':max', '@min']);
    view('Preview');
    expect(screen.getByText(':name is sent as @name.')).toBeTruthy();
    expect((screen.getByLabelText('Statement as sent') as HTMLTextAreaElement).value).toBe('select @max, @min, @min');
  });

  it('typing @ offers the names of the text and the ones the tab remembers', async () => {
    server(() => OK());
    await renderPage();
    await openParameters('select @a, @b');
    fireEvent.change(value('a'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'select @b' } });
    expect(editorProps[editorProps.length - 1].parameters).toEqual(['b', 'a']);
  });

  describe('names typed letter by letter', () => {
    const STORE = () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('qodalis-console.data-explorer.tabs'))!)!);
    const storedRows = () => (STORE().tabs[0].parameters ?? []) as { name: string }[];
    const typeSlowly = (query: HTMLElement, text: string) => { for (let i = 1; i <= text.length; i++) fireEvent.change(query, { target: { value: text.slice(0, i) } }); };

    it('leaves nothing behind in the Raw document or in the stored rows', async () => {
      server(() => OK());
      await renderPage();
      const query = await screen.findByLabelText('Query');
      typeSlowly(query, 'select * from sales.orders as d where d.total > @');
      fireEvent.change(query, { target: { value: 'select * from sales.orders as d where d.total > @t' } });
      view('Raw');
      for (const text of ['@to', '@tot', '@tota', '@total']) fireEvent.change(query, { target: { value: `select * from sales.orders as d where d.total > ${text} limit 100;` } });
      expect(Object.keys(JSON.parse(rawBox().value.replace(/\/\*.*?\*\//g, '')))).toEqual(['total']);
      expect(screen.queryByText(/Not used by the query/)).toBeNull();
      expect(rawBox().value).toBe('{\n  "total": null /* missing */\n}');
      await act(async () => { await new Promise(r => setTimeout(r, 400)); });
      expect(storedRows()).toEqual([]);
    });

    it('a value given on the way moves to the name as it is typed on, and a rename moves it too', async () => {
      server(() => OK());
      await renderPage();
      const query = await screen.findByLabelText('Query');
      fireEvent.change(query, { target: { value: 'where d.total > @t' } });
      fireEvent.change(value('t'), { target: { value: '7' } });
      for (const text of ['@to', '@tot', '@tota', '@total']) fireEvent.change(query, { target: { value: `where d.total > ${text}` } });
      expect(names()).toEqual(['@total']);
      expect((value('total') as HTMLInputElement).value).toBe('7');
      view('Raw');
      expect(JSON.parse(rawBox().value)).toEqual({ total: 7 });
      // a rename in the text
      fireEvent.change(query, { target: { value: 'where d.total > @amount' } });
      expect(JSON.parse(rawBox().value)).toEqual({ amount: 7 });
      await act(async () => { await new Promise(r => setTimeout(r, 400)); });
      expect(storedRowNames()).toEqual(['amount']);
      // two names change at once: nothing moves, the old one is only remembered
      fireEvent.change(query, { target: { value: 'where @x = @y' } });
      expect(JSON.parse(rawBox().value.replace(/\/\*.*?\*\//g, ''))).toEqual({ x: null, y: null });
      fireEvent.change(query, { target: { value: 'where d.total > @amount' } });
      expect((JSON.parse(rawBox().value))).toEqual({ amount: 7 });
    });

    const storedRowNames = () => storedRows().map(r => r.name);

    it('what the person typed in the Raw editor stays as typed (flagged), what the form wrote goes with its name', async () => {
      server(() => OK());
      await renderPage();
      const query = await screen.findByLabelText('Query');
      fireEvent.change(query, { target: { value: 'select @a' } });
      view('Raw');
      setRaw('{ "a": 1, "mine": [1, 2] }');
      expect(screen.getByText('Not used by the query, not sent: mine')).toBeTruthy();
      fireEvent.change(query, { target: { value: 'select @a, @b' } });
      fireEvent.change(query, { target: { value: 'select @a' } });
      expect(rawBox().value).toContain('"mine": [1, 2]');
      expect(rawBox().value).not.toContain('"b"');
    });

    it('a stored tab with remembered names that never had a value heals on load', async () => {
      server(() => OK());
      const polluted = [{ name: 'tota', type: 'auto', value: '' }, { name: 'to', type: 'auto', value: '' }, { name: 'total', type: 'number', value: '1' }];
      saveTabs('1', '', { tabs: [{ ...emptyTab('t1', 'Query 1', 'demo-sqlite'), text: 'select @total', parameters: polluted as never }], active: 't1' });
      await renderPage();
      await screen.findByLabelText('Query');
      view('Raw');
      expect(JSON.parse(rawBox().value)).toEqual({ total: 1 });
      expect(screen.queryByText(/Not used by the query/)).toBeNull();
      // the load drops them (what the tab loads is what a reload gets)
      expect(loadTabs('1', '', 'demo-sqlite', { id: 'x', title: 'x' }).tabs[0].parameters?.map(r => r.name)).toEqual(['total']);
    });
  });

  it('does not send a text over 100,000 characters and says what the server would', async () => {
    const bodies: unknown[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: `select ${'x'.repeat(100_001)}` } });
    fireEvent.click(runButton());
    expect((await screen.findByRole('alert')).textContent).toContain('The query is longer than 100,000 characters');
    expect(bodies).toHaveLength(0);
  });

  it('sends no parameters for a query without any', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => {
      bodies.push(body);
      return json({ success: true, source: body.source, executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null });
    });
    await renderPage();
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('1 row');
    expect('parameters' in bodies[0]).toBe(false);
  });

  it('shows a write refused by a read-only source', async () => {
    server(body => json({
      success: false, source: body.source, executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
      error: 'read_only: the source only allows reads (DELETE)', errorCode: 'read_only',
    }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'DELETE FROM users' } });
    fireEvent.keyDown(screen.getByLabelText('Query'), { key: 'Enter', ctrlKey: true });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('This source is read-only')).toBeTruthy();
    expect(within(alert).getByText('read_only: the source only allows reads (DELETE)')).toBeTruthy();
  });

  it('explains a query refused for using a masked column', async () => {
    server(body => json({
      success: false, source: body.source, executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
      error: "Masked column 'email' can only be selected by its own name", errorCode: 'masked_column',
    }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT email AS e FROM users' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Masked column')).toBeTruthy();
    expect(within(alert).getByText(/Select them by their own name or with SELECT \*/)).toBeTruthy();
    expect(within(alert).getByText("Masked column 'email' can only be selected by its own name")).toBeTruthy();
  });

  it('shows permission and rate limit refusals (403/429)', async () => {
    let status = 403;
    server(() => json({ error: status === 403 ? 'forbidden: missing permission data:demo' : 'Too many queries: at most 1 per 60 s' }, status));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(within(await screen.findByRole('alert')).getByText('Not allowed')).toBeTruthy();

    status = 429;
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('Too many queries')).toBeTruthy();
  });

  it('keeps the text in its tab when the source changes, and browses the schema', async () => {
    server(() => json({}));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    await chooseOption('Source', 'cache');
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT 1');
    await chooseOption('Source', 'demo-sqlite');
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT 1');

    // The schema of the active source sits in the left pane
    fireEvent.click(await screen.findByRole('button', { name: 'Query this table' }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
  });

  it('a table picked from the legacy list never replaces the text of a tab that has some: it opens in a new tab', async () => {
    server(() => json({}));
    await renderPage();
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Query this table' }));
    const tabNames = within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => t.textContent?.replace('Unsaved changes', ''));
    expect(tabNames).toEqual(['Query 1', 'Query 2']);
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Query 1/ }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT 1');
    // In an empty tab it fills it
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Query this table' }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab')).toHaveLength(3);
  });

  it('puts a result that answers after a switch on its own source', async () => {
    let answer: (r: Response) => void = () => {};
    server(() => new Promise<Response>(resolve => { answer = resolve; }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await chooseOption('Source', 'cache');
    answer(json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null }));

    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
    expect(screen.queryByText('1 row')).toBeNull();
    await chooseOption('Source', 'demo-sqlite');
    expect(await screen.findByText('1 row')).toBeTruthy();
  });

  it('edits SQL in the dialect of the source, completing names from its schema', async () => {
    server(() => json({}));
    await renderPage();

    const editor = await screen.findByLabelText('Query');
    // The editor (lazy) for the SQL source; the schema is loaded for completion without opening the panel
    await waitFor(() => expect(editorProps[editorProps.length - 1].dialect).toBe('sqlite'));
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].sqlSchema ?? {})).toEqual(['users']));

    expect(editor.getAttribute('data-language')).toBe('sql');

    // Redis has its own language and no SQL options
    await chooseOption('Source', 'cache');
    expect(screen.getByLabelText('Query').getAttribute('data-language')).toBe('redis');
    expect(editorProps[editorProps.length - 1].dialect).toBeUndefined();
  });

  it('shows the query as the server ran it and puts it in the editor', async () => {
    server(body => json({
      success: true, source: body.source, executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null,
      executedQuery: 'select * from "Users"',
    }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select * from Users' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('Ran as:')).toBeTruthy();
    expect(screen.getByText('select * from "Users"')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this query' }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('select * from "Users"');
  });

  it('keeps the chosen source in the path', async () => {
    server(() => json({}));
    await renderPage();
    await screen.findByLabelText('Query');
    await chooseOption('Source', 'cache');
    expect(path).toMatch(/^\/\?source=cache&tab=\w+$/);
    expect(sourceOf(path)).toBe('cache');
  });

  it('shows the executed query of a failed query, and no note without one', async () => {
    let executedQuery: string | undefined = 'select * from "Users"';
    server(body => json({
      success: false, source: body.source, executionTime: 0, columns: null, rows: [], rowCount: 0, truncated: false,
      error: 'relation "Users" does not exist', executedQuery,
    }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select * from Users' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('The query failed')).toBeTruthy();
    expect(screen.getByText('select * from "Users"')).toBeTruthy();

    executedQuery = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(screen.queryByText('Ran as:')).toBeNull());
  });
});

describe('data explorer messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const en = Object.keys(messages.dataExplorer.en);
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const { code } of LOCALES.filter((l) => l.code !== 'en')) {
      const own = messages.dataExplorer[code as Exclude<typeof code, 'en'>] ?? {};
      const missing = en.filter((key) => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
      expect({ code, missing }).toEqual({ code, missing: [] });
    }
  });
});

describe('data explorer loading and failures', () => {
  /** The default server with `answer` first: a Response, a held promise, or undefined for the default. */
  function serverWith(answer: (url: string) => Response | Promise<Response> | undefined) {
    const base = server(() => new Promise<Response>(() => {}));
    fetcher = async (p, init) => (await answer(String(p))) ?? base(p, init);
  }

  it('shows a skeleton of the sources and the editor until the sources arrive', async () => {
    let answer!: (r: Response) => void;
    serverWith(url => (url.endsWith('/data-explorer/sources') ? new Promise<Response>(r => { answer = r; }) : undefined));
    await renderPage();

    const skeleton = screen.getByRole('status');
    expect(skeleton.textContent).toBe('Loading data sources…');
    expect(skeleton.querySelectorAll('.rounded-xl')).toHaveLength(4);

    await act(async () => answer(json(SOURCES)));
    expect(await screen.findByRole('navigation', { name: 'Sources' })).toBeTruthy();
    expect(screen.queryByText('Loading data sources…')).toBeNull();
  });

  it('without a source (the plugin installed, no source plugin yet): says how to add one, with a link to the marketplace', async () => {
    serverWith(url => (url.endsWith('/data-explorer/sources') ? json([]) : undefined));
    await renderPage();
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('There are no data sources you may use on this server.');
    expect(status.textContent).toContain('install one, then add a data source from this page');
    expect(status.textContent).not.toMatch(/restart/i);
    expect(within(status).getByRole('link', { name: 'Find a source plugin' }).getAttribute('href')).toContain('tab=marketplace&kind=server&q=data-explorer');
    expect(screen.queryByTestId('missing-server-plugin')).toBeNull();
  });

  it('shows failed sources with Retry, and Retry loads them', async () => {
    let fail = true;
    serverWith(url => (url.endsWith('/data-explorer/sources') && fail ? json({ error: 'explorer disabled' }, 500) : undefined));
    await renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('explorer disabled');
    fail = false;
    await act(async () => fireEvent.click(within(alert).getByRole('button', { name: 'Retry' })));
    expect(await screen.findByRole('navigation', { name: 'Sources' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a skeleton of the schema while it loads, a failure with Retry, and the tables after Retry', async () => {
    let answer!: (r: Response) => void;
    let calls = 0;
    serverWith(url => {
      // The panel's page (the editor's completion loads pages of 100)
      if (!url.includes('/data-explorer/schema') || !url.includes('size=20')) return undefined;
      calls++;
      return calls === 1 ? new Promise<Response>(r => { answer = r; }) : undefined;
    });
    await renderPage();
    await screen.findByLabelText('Query');

    expect(screen.getByText('Loading schema…').closest('[role=status]')).toBeTruthy();
    await act(async () => answer(json({ error: 'catalog locked' }, 500)));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The schema could not be loaded: catalog locked');

    await act(async () => fireEvent.click(within(alert).getByRole('button', { name: 'Retry' })));
    expect(await screen.findByRole('button', { name: 'Query this table' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('spins the Run button while the query runs', async () => {
    let answer!: (r: Response) => void;
    server(() => new Promise<Response>(r => { answer = r; }));
    await renderPage();
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    // Run turns into Cancel (here "Stop waiting": a source of an older server can only stop waiting) next to a timer
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop waiting' })).toBeTruthy();
    expect(screen.getByRole('timer').querySelector('svg.animate-spin')).not.toBeNull();

    await act(async () => answer(json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null })));
    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
  });
});

describe('data explorer pagination', () => {
  const schemaCalls = () => (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls.map(c => String(c[0])).filter(u => u.includes('/data-explorer/schema') && u.includes('size=20'));
  const names = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `table_${String(from + i).padStart(2, '0')}`);

  async function openSchema() {
    await renderPage();
    await screen.findByLabelText('Query');
  }

  it('asks the first page of tables, pages with Next and keeps the page in the URL', async () => {
    tables = names(0, 45).map(table);
    server(() => json({}));
    await openSchema();
    expect(await screen.findByText('table_00')).toBeTruthy();
    expect(schemaCalls()[0]).toContain('page=1&size=20');
    expect(screen.queryByText('table_20')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('table_20')).toBeTruthy();
    expect(path).toContain('schemapage=2');
    expect(schemaCalls().at(-1)).toContain('page=2&size=20');
  });

  it('goes back to the first page when the page size changes', async () => {
    tables = names(0, 45).map(table);
    path = '/?schemapage=2';
    server(() => json({}));
    await openSchema();
    expect(await screen.findByText('table_20')).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(path).toContain('schemasize=50'));
    expect(path).not.toContain('schemapage');
    expect(await screen.findByText('table_44')).toBeTruthy();
  });

  it('filters the tables on the server and returns to the first page', async () => {
    tables = names(0, 45).map(table);
    path = '/?schemapage=2';
    server(() => json({}));
    await openSchema();
    await screen.findByText('table_20');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Filter tables…' }), { target: { value: 'table_4' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(schemaCalls().at(-1)).toContain('q=table_4'));
    expect(schemaCalls().at(-1)).toContain('page=1');
    expect(path).toContain('schemaq=table_4');
    expect(path).not.toContain('schemapage');
    expect(await screen.findByText('table_40')).toBeTruthy();
    expect(screen.queryByText('table_10')).toBeNull();
  });

  it('moves back when the page is past the end', async () => {
    tables = names(0, 45).map(table);
    path = '/?schemapage=9';
    server(() => json({}));
    await openSchema();
    expect(await screen.findByText('table_40')).toBeTruthy();
    expect(path).toContain('schemapage=3');
  });

  it('pages and filters the whole schema of an older server in the browser', async () => {
    tables = names(0, 45).map(table);
    oldSchema = true;
    server(() => json({}));
    await openSchema();
    expect(await screen.findByText('table_00')).toBeTruthy();
    expect(screen.queryByText('table_20')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('table_20')).toBeTruthy();
  });

  it('shows no pager when the tables fit one page', async () => {
    server(() => json({}));
    await openSchema();
    await screen.findByText('users');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('loads every table of the source for the editor completion, in pages of 100', async () => {
    tables = names(0, 130).map(table);
    server(() => json({}));
    await renderPage();
    await screen.findByLabelText('Query');
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].sqlSchema ?? {})).toHaveLength(130));
  });

  describe('result rows', () => {
    const many = (n: number) => json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['n'], rows: Array.from({ length: n }, (_, i) => [`row-${String(i).padStart(2, '0')}`]), rowCount: n, truncated: false, error: null });

    async function runQuery() {
      fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT n FROM t' } });
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await screen.findByText('row-00');
    }

    it('pages the loaded rows in the browser and keeps the page in the URL', async () => {
      server(() => many(45));
      await renderPage();
      await runQuery();
      expect(screen.queryByText('row-20')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(await screen.findByText('row-20')).toBeTruthy();
      expect(screen.queryByText('row-00')).toBeNull();
      // Each tab has its own page in the URL
      expect(path).toMatch(/rows-t\w+-page=2/);
    });

    it('goes back to the first page when the page size changes', async () => {
      server(() => many(45));
      await renderPage();
      await runQuery();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText('row-20');
      fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
      fireEvent.click(await screen.findByRole('option', { name: '50' }));
      await waitFor(() => expect(path).toMatch(/rows-t\w+-size=50/));
      expect(path).not.toMatch(/-page=/);
      expect(await screen.findByText('row-44')).toBeTruthy();
    });

    it('starts a new result on its first page', async () => {
      server(() => many(45));
      await renderPage();
      await runQuery();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText('row-20');
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await waitFor(() => expect(path).not.toMatch(/-page=/));
      expect(await screen.findByText('row-00')).toBeTruthy();
    });

    it('moves back when the page is past the end, and shows no pager when the rows fit', async () => {
      saveTabs('1', '', { tabs: [{ ...emptyTab('tx', 'Query 1', 'demo-sqlite') }], active: 'tx' });
      path = '/?rows-tx-page=9';
      server(() => many(45));
      await renderPage();
      fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT n FROM t' } });
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      // A new result opens on its first page
      expect(await screen.findByText('row-00')).toBeTruthy();

      server(() => many(5));
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await waitFor(() => expect(screen.queryByText('row-20')).toBeNull());
      expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    });
  });
});
