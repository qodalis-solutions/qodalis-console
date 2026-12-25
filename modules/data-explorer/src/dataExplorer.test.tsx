// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension, type ConsoleExtensionContext, type SqlEditorProps } from '@qodalis/console-kit';
import extension, { sourceOf } from './index';
import { messages } from './messages';

// CodeMirror is covered by the kit's SqlEditor.test.tsx; here the editor is a text area that records its props
const editorProps: SqlEditorProps[] = [];
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  SqlEditor: (props: SqlEditorProps) => {
    editorProps.push(props);
    return (
      <textarea
        aria-label={props.ariaLabel}
        data-dialect={props.dialect}
        value={props.value}
        onChange={e => props.onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) props.onRun(); }}
      />
    );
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
    dashboardVersion: 'test',
    apiVersion: 1,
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
    expect(within(nav).getByText('Writes allowed')).toBeTruthy();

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
  const names = () => screen.getAllByLabelText('Name').map(el => (el as HTMLInputElement).value);
  /** What each row's Type select shows. */
  const typesShown = () => screen.getAllByRole('combobox', { name: 'Type' }).map(el => el.closest('[data-select-root]')?.querySelector('[data-select-value]')?.textContent ?? '');
  /** Opens the list of the Value chips select, adds the typed items (free values), closes it. */
  async function addItems(...items: string[]) {
    const trigger = screen.getAllByRole('combobox', { name: 'Value' }).find(el => el.getAttribute('aria-haspopup') === 'listbox')!;
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
    for (const item of items) {
      fireEvent.change(document.querySelector('input[aria-autocomplete="list"]')!, { target: { value: item } });
      fireEvent.click(screen.getByRole('option', { name: /Add/ }));
      await act(async () => {});
    }
    fireEvent.keyDown(document.activeElement ?? trigger, { key: 'Escape' });
    await act(async () => {});
  }
  async function openParameters(query: string) {
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: query } });
    fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
  }

  it('shows the dialect of a source and sends each parameter typed as the panel says', async () => {
    const bodies: { query: string; parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    const nav = await screen.findByRole('navigation', { name: 'Sources' });
    expect(within(nav).getByText('sqlite')).toBeTruthy();

    // names guessed once: text, integer (_id), boolean (is_), date and time (_at)
    await openParameters('SELECT * FROM t WHERE a = @name AND b = @user_id AND c = @is_on AND d = @created_at AND e IN (@ids) AND f = @name AND g = @x AND h = @y');
    expect(names()).toEqual(['name', 'user_id', 'is_on', 'created_at', 'ids', 'x', 'y']);
    expect(typesShown()).toEqual(['Text', 'Integer', 'Boolean', 'Date and time', 'Text', 'Text', 'Text']);

    const values = () => screen.getAllByLabelText('Value');
    fireEvent.change(values()[0], { target: { value: 'abc' } });
    fireEvent.change(values()[1], { target: { value: '42' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Value' }));
    fireEvent.change(screen.getByLabelText('Value', { selector: 'input[type="datetime-local"]' }), { target: { value: '2026-01-31T23:00' } });
    expect(screen.getByText(/Time zone: /)).toBeTruthy();

    // the list: change its type, then its items and the item type
    const types = screen.getAllByRole('combobox', { name: 'Type' });
    fireEvent.click(types[4]);
    fireEvent.click(screen.getByRole('option', { name: 'List' }));
    await act(async () => {});
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Item type' })[0]);
    fireEvent.click(screen.getByRole('option', { name: 'Integer' }));
    await act(async () => {});
    await addItems('7', '8');

    // x: null (no input), y: number
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Type' })[5]);
    fireEvent.click(screen.getByRole('option', { name: 'Null' }));
    await act(async () => {});
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Type' })[6]);
    fireEvent.click(screen.getByRole('option', { name: 'Number' }));
    await act(async () => {});
    fireEvent.change(screen.getAllByLabelText('Value').at(-1)!, { target: { value: '1.5' } });

    // The editor completes @names from the rows
    expect(editorProps[editorProps.length - 1].parameters).toEqual(['name', 'user_id', 'is_on', 'created_at', 'ids', 'x', 'y']);
    expect(runButton().disabled).toBe(false);
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({
      name: 'abc', user_id: 42, is_on: true, created_at: new Date(2026, 0, 31, 23, 0).toISOString(), ids: [7, 8], x: null, y: 1.5,
    });
    expect(bodies[0].parameters!.created_at).toMatch(/^2026-.*Z$/);

    // Remove a row, add one by hand
    fireEvent.click(screen.getByRole('button', { name: 'Remove parameter is_on' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }));
    const added = screen.getAllByLabelText('Name');
    fireEvent.change(added[added.length - 1], { target: { value: 'extra' } });
    fireEvent.change(screen.getAllByLabelText('Value').at(-1)!, { target: { value: 'hi' } });
    fireEvent.click(runButton());
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].parameters).toMatchObject({ name: 'abc', user_id: 42, extra: 'hi' });
    expect(bodies[1].parameters).not.toHaveProperty('is_on');
  });

  it('sends a date as YYYY-MM-DD and a text that looks like a number as text', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @d, @t');
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Type' })[0]);
    fireEvent.click(screen.getByRole('option', { name: 'Date' }));
    await act(async () => {});
    fireEvent.change(screen.getAllByLabelText('Value')[0], { target: { value: '2026-01-31' } });
    fireEvent.change(screen.getAllByLabelText('Value')[1], { target: { value: '42' } });
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(bodies[0].parameters).toEqual({ d: '2026-01-31', t: '42' });
  });

  it('shows an invalid value on its row and disables Run until it is fixed (integers reject decimals)', async () => {
    const bodies: unknown[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    await openParameters('SELECT @limit');
    expect(typesShown()).toEqual(['Integer']);
    // empty: required
    expect(runButton().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('A value is required');
    expect(runButton().title).toBe('Fix: limit');
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '1.5' } });
    const field = screen.getByLabelText('Value');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Not a whole number');
    expect(field.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    expect(runButton().disabled).toBe(true);
    fireEvent.change(field, { target: { value: '15' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(runButton().disabled).toBe(false);
    // a list with an item the item type rejects
    fireEvent.click(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(screen.getByRole('option', { name: 'List' }));
    await act(async () => {});
    fireEvent.click(screen.getByRole('combobox', { name: 'Item type' }));
    fireEvent.click(screen.getByRole('option', { name: 'Number' }));
    await act(async () => {});
    await addItems('abc');
    expect(screen.getByRole('alert').textContent).toBe('Invalid item: abc');
    expect(runButton().disabled).toBe(true);
    expect(bodies).toHaveLength(0);
  });

  it('keeps the types and values per source and query text for the next run', async () => {
    const bodies: { parameters?: Record<string, unknown> }[] = [];
    server(body => { bodies.push(body); return OK(); });
    await renderPage();
    const query = 'SELECT * FROM t WHERE a = @limit AND b = @who';
    await openParameters(query);
    fireEvent.change(screen.getAllByLabelText('Value')[0], { target: { value: '10' } });
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Type' })[1]);
    fireEvent.click(screen.getByRole('option', { name: 'Number' }));
    await act(async () => {});
    fireEvent.change(screen.getAllByLabelText('Value')[1], { target: { value: '2.5' } });
    fireEvent.click(runButton());
    await screen.findByText('1 row');
    expect(JSON.parse(localStorage.getItem('qodalis-console.data-explorer.parameters')!)).toBeTruthy();

    // A new page (a reload) with the same query gets them back; another query text does not
    document.body.innerHTML = '';
    act(() => { if (typeof unmount === 'function') unmount(); });
    host.remove();
    host = document.createElement('div');
    document.body.appendChild(host);
    await renderPage();
    await openParameters(query);
    expect(names()).toEqual(['limit', 'who']);
    expect(typesShown()).toEqual(['Integer', 'Number']);
    expect((screen.getAllByLabelText('Value')[0] as HTMLInputElement).value).toBe('10');
    expect((screen.getAllByLabelText('Value')[1] as HTMLInputElement).value).toBe('2.5');
    fireEvent.change(screen.getByLabelText('Query'), { target: { value: 'SELECT @other' } });
    expect(typesShown()).toEqual(['Text']);
  });

  it('does not leave a row for every half-typed name (@m, @mi on the way to @min)', async () => {
    server(() => OK());
    await renderPage();
    const query = await screen.findByLabelText('Query');
    for (const text of ['SELECT * FROM t WHERE a >= @m', 'SELECT * FROM t WHERE a >= @mi', 'SELECT * FROM t WHERE a >= @min']) fireEvent.change(query, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: /Parameters/ }));
    expect(names()).toEqual(['min']);
    // a value typed for it makes the row the reader's: it stays when the query changes
    fireEvent.change(screen.getAllByLabelText('Value')[0], { target: { value: '5' } });
    fireEvent.change(query, { target: { value: 'SELECT 1' } });
    expect(names()).toEqual(['min']);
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

  it('keeps a query per source and browses the schema', async () => {
    server(() => json({}));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: /^cache/ }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /^demo-sqlite/ }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT 1');

    fireEvent.click(screen.getByRole('button', { name: 'Schema' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Query this table' }));
    expect((screen.getByLabelText('Query') as HTMLTextAreaElement).value).toBe('SELECT * FROM users LIMIT 100;');
  });

  it('Refresh schema asks the server to look again (refresh=1, on the first page only) and shows the new tables', async () => {
    const fetchMock = server(() => json({}));
    await renderPage();
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].schema ?? {})).toEqual(['users']));
    fireEvent.click(screen.getByRole('button', { name: 'Schema' }));
    await screen.findByRole('button', { name: 'Query this table' });
    const schemaCalls = () => fetchMock.mock.calls.map(c => String(c[0])).filter(u => u.includes('/data-explorer/schema'));
    expect(schemaCalls().some(u => u.includes('refresh'))).toBe(false);

    tables = [table('users'), table('orders')];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh schema' }));
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].schema ?? {}).sort()).toEqual(['orders', 'users']));
    const refreshing = schemaCalls().filter(u => u.includes('refresh=1'));
    expect(refreshing).toHaveLength(1);
    expect(refreshing[0]).toContain('source=demo-sqlite');
    expect(refreshing[0]).toContain('page=1&');
    // The open panel shows the new table too
    expect(await screen.findAllByRole('button', { name: 'Query this table' })).toHaveLength(2);
  });

  it('puts a result that answers after a switch on its own source', async () => {
    let answer: (r: Response) => void = () => {};
    server(() => new Promise<Response>(resolve => { answer = resolve; }));
    await renderPage();

    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    fireEvent.click(screen.getByRole('button', { name: /^cache/ }));
    answer(json({ success: true, source: 'demo-sqlite', executionTime: 1, columns: ['n'], rows: [[1]], rowCount: 1, truncated: false, error: null }));

    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
    expect(screen.queryByText('1 row')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^demo-sqlite/ }));
    expect(await screen.findByText('1 row')).toBeTruthy();
  });

  it('edits SQL in the dialect of the source, completing names from its schema', async () => {
    server(() => json({}));
    await renderPage();

    const editor = await screen.findByLabelText('Query');
    // The editor (lazy) for the SQL source; the schema is loaded for completion without opening the panel
    await waitFor(() => expect(editor.getAttribute('data-dialect')).toBe('sqlite'));
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].schema ?? {})).toEqual(['users']));

    // Redis keeps the plain text area
    fireEvent.click(screen.getByRole('button', { name: /^cache/ }));
    expect(screen.getByLabelText('Query').getAttribute('data-dialect')).toBeNull();
    expect(screen.getByLabelText('Query').tagName).toBe('TEXTAREA');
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
    fireEvent.click(await screen.findByRole('button', { name: /^cache/ }));
    expect(path).toBe('/?source=cache');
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
    expect(status.textContent).toContain('install one, set its connection, then restart the server');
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
    fireEvent.click(screen.getByRole('button', { name: 'Schema' }));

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

    const running = screen.getByRole('button', { name: 'Running…' });
    expect((running as HTMLButtonElement).disabled).toBe(true);
    expect(running.querySelector('svg.animate-spin')).not.toBeNull();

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
    fireEvent.click(screen.getByRole('button', { name: 'Schema' }));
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
    await waitFor(() => expect(Object.keys(editorProps[editorProps.length - 1].schema ?? {})).toHaveLength(130));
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
      expect(path).toContain('rowspage=2');
    });

    it('goes back to the first page when the page size changes', async () => {
      server(() => many(45));
      await renderPage();
      await runQuery();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText('row-20');
      fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
      fireEvent.click(await screen.findByRole('option', { name: '50' }));
      await waitFor(() => expect(path).toContain('rowssize=50'));
      expect(path).not.toContain('rowspage');
      expect(await screen.findByText('row-44')).toBeTruthy();
    });

    it('starts a new result on its first page', async () => {
      server(() => many(45));
      await renderPage();
      await runQuery();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText('row-20');
      fireEvent.click(screen.getByRole('button', { name: 'Run' }));
      await waitFor(() => expect(path).not.toContain('rowspage'));
      expect(await screen.findByText('row-00')).toBeTruthy();
    });

    it('moves back when the page is past the end, and shows no pager when the rows fit', async () => {
      path = '/?rowspage=9';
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
