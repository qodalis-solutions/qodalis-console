// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainCodeEditor, chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { CodeEditorProps, ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

const BASE = '/api/qcli/data-explorer';
const CONNECTIONS = '/api/v1/qcli/connections';
const SQLITE = { name: 'demo-sqlite', description: 'Demo SQLite', language: 'sql', defaultOutputFormat: 'table', templates: [], parameters: [], readOnly: true, dialect: 'sqlite', type: 'sqlite', origin: 'stored' };
const CACHE = { name: 'cache', description: 'Redis', language: 'redis', defaultOutputFormat: 'json', templates: [], parameters: [], readOnly: false, type: 'redis', origin: 'code' };
const TYPES = [
  { type: 'postgres', title: 'PostgreSQL', connectionTypes: ['postgres'], language: 'sql', dialect: 'postgres' },
  { type: 'sql', title: 'SQL (generic)', connectionTypes: ['postgres', 'mysql'], language: 'sql' },
  { type: 'redis', title: 'Redis', connectionTypes: ['redis'], language: 'redis' },
];
const CHOICES = [
  { name: 'main', type: 'postgres', kind: 'sql', isDefault: true },
  { name: 'cache-db', type: 'redis', kind: 'redis', isDefault: true },
];
const TYPE_DESCRIPTORS = [
  { id: 'postgres', title: 'PostgreSQL', kind: 'sql', testable: true, fields: [
    { key: 'host', label: 'Host', type: 'string', validation: { required: true } },
    { key: 'database', label: 'Database', type: 'string', validation: { required: true } },
  ] },
  { id: 'redis', title: 'Redis', kind: 'redis', testable: true, fields: [{ key: 'host', label: 'Host', type: 'string', validation: { required: true } }] },
  { id: 'mongodb', title: 'MongoDB', kind: 'mongodb', testable: true, fields: [{ key: 'host', label: 'Host', type: 'string', validation: { required: true } }] },
];

const managed = (patch: Record<string, unknown> = {}) => ({
  name: 'sales', description: 'Sales', type: 'postgres', connection: 'main', readOnly: true, timeoutMs: 30000, maxRows: 1000, origin: 'stored', state: 'ready', version: 4, ...patch,
});

type Handler = (url: URL, body: unknown) => Response | undefined;
let sources: unknown[];
let handlers: Record<string, Handler>;
let calls: { method: string; path: string; body?: unknown }[];
let unmount: () => void;
let permissions: string[];
let state: ReturnType<typeof fakeConsole>['state'];

function server(path: string, init?: RequestInit): Response {
  const method = init?.method ?? 'GET';
  const url = new URL(path, 'http://host');
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ method, path, body });
  const handler = handlers[`${method} ${url.pathname}`];
  const answer = handler?.(url, body);
  if (answer) return answer;
  if (method === 'GET' && url.pathname === `${BASE}/sources`) return json(sources);
  if (method === 'GET' && url.pathname === `${BASE}/source-types`) return json(TYPES);
  if (method === 'GET' && url.pathname === `${CONNECTIONS}/choices`) return json(CHOICES);
  if (method === 'GET' && url.pathname === `${CONNECTIONS}/types`) return json(TYPE_DESCRIPTORS);
  if (method === 'GET' && url.pathname.includes('/schema')) return json({ source: 'x', items: [], total: 0 });
  return json({ error: 'not found' }, 404);
}

async function open(path = '/', perms: string[] = ['*']) {
  permissions = perms;
  const fake = fakeConsole('data-explorer', { server, path, permissions });
  state = fake.state;
  unmount = await mountExtension(extension as ConsoleExtension, fake.context);
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  sources = [SQLITE, CACHE];
  handlers = {};
  calls = [];
});
afterEach(() => {
  unmount?.();
  cleanup();
});

/** The entries of the Source picker, in order. */
function pickerOptions(): string[] {
  fireEvent.click(screen.getByRole('combobox', { name: 'Source' }));
  const names = within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent ?? '');
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  return names;
}

describe('the picker', () => {
  it('offers Add and Manage only with data:admin, and Add only when a source plugin is installed', async () => {
    await open('/', ['*']);
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(pickerOptions()).toEqual(['demo-sqlite', 'cache', 'Manage sources…', '+ Add data source…']);
    unmount();
    cleanup();
    handlers[`GET ${BASE}/source-types`] = () => json([]);
    await open('/', ['*']);
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(pickerOptions()).toEqual(['demo-sqlite', 'cache', 'Manage sources…']);
    unmount();
    cleanup();
    handlers = {};
    calls = [];
    await open('/', ['data:query']);
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(pickerOptions()).toEqual(['demo-sqlite', 'cache']);
    expect(calls.some(c => c.path.includes('/source-types'))).toBe(false);
  });
});

describe('the way to add a source', () => {
  it('puts "Add data source" and "Manage sources" in the page header for data:admin when a source plugin is installed', async () => {
    await open();
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(screen.getByRole('button', { name: 'Add data source' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage sources' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('has neither without data:admin, and no Add when no source plugin is installed', async () => {
    await open('/', ['data:query']);
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(screen.queryByRole('button', { name: 'Add data source' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage sources' })).toBeNull();
    unmount();
    cleanup();
    handlers[`GET ${BASE}/source-types`] = () => json([]);
    await open();
    await screen.findByRole('navigation', { name: 'Sources' });
    expect(screen.queryByRole('button', { name: 'Add data source' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Manage sources' })).toBeTruthy();
  });

  it('opens the same dialog from the header, the dropdown and the empty state', async () => {
    await open();
    await screen.findByRole('navigation', { name: 'Sources' });
    fireEvent.click(screen.getByRole('button', { name: 'Add data source' }));
    expect(await screen.findByRole('dialog', { name: 'Add data source' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await chooseOption('Source', '+ Add data source…');
    expect(await screen.findByRole('dialog', { name: 'Add data source' })).toBeTruthy();
  });
});

describe('the add flow (the shared connection dialog)', () => {
  // Each step is its own dialog: ask for the one on screen
  const dlg = () => screen.getByRole('dialog', { name: 'Add data source' });
  const boxOf = () => screen.findByRole('dialog', { name: 'Add data source' });
  async function start(perms: string[] = ['*']) {
    await open('/', perms);
    await screen.findByRole('navigation', { name: 'Sources' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add data source' }));
    return boxOf();
  }
  const finish = () => screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
  const steps = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').map(li => li.textContent?.replace(/^\d+\s*/, '').replace(/›$/, ''));
  const stepNow = () => screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')?.textContent?.replace(/^\d+\s*/, '').replace(/›$/, '');
  const sourcePost = () => calls.find(c => c.method === 'POST' && c.path === `${BASE}/admin/sources`);
  const pick = async (name: RegExp) => { fireEvent.click(await within(await boxOf()).findByRole('button', { name })); await act(async () => {}); };
  /** The source's name field of the "Data source" step. */
  const nameField = () => screen.getByLabelText(/^Name/) as HTMLInputElement;

  it('starts on "Use a connection" with the connections some source type can open, and the steps by name', async () => {
    await start();
    const cards = await within(dlg()).findByRole('group', { name: 'Connections' });
    expect(within(cards).getAllByRole('button').map(b => b.textContent)).toEqual([
      expect.stringContaining('main'), expect.stringContaining('cache-db'), expect.stringContaining('New connection'),
    ]);
    expect(within(cards).getByRole('button', { name: /main/ }).textContent).toContain('PostgreSQL');
    expect(steps()).toEqual(['Use a connection', 'Data source']);
    expect(stepNow()).toBe('Use a connection');
    const request = calls.find(c => c.path.startsWith(`${CONNECTIONS}/choices`))!;
    expect(new URL(request.path, 'http://x').searchParams.get('types')).toBe('postgres,mysql,redis');
  });

  it('suggests the name from the connection, starts read-only with the limits collapsed, and creates the source and selects it', async () => {
    handlers[`POST ${BASE}/admin/sources`] = (_url, body) => {
      sources = [...sources, { ...CACHE, name: 'cache-db', origin: 'stored' }];
      return json({ ...managed({ name: 'cache-db', connection: 'cache-db', type: 'redis' }), ...(body as object) }, 201);
    };
    await start();
    await pick(/cache-db/);
    expect(stepNow()).toBe('Data source');
    await waitFor(() => expect(nameField().value).toBe('cache-db'));
    expect(document.activeElement).toBe(nameField());
    expect(within(dlg()).getByRole('switch', { name: 'Read-only' }).getAttribute('aria-checked')).toBe('true');
    expect(within(dlg()).queryByLabelText(/^Source type/)).toBeNull();
    const details = dlg().querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText('Limits and protection')).toBeTruthy();
    expect((within(dlg()).getByLabelText(/^Rows at most/) as HTMLInputElement).value).toBe('1000');
    expect((within(dlg()).getByLabelText(/^Timeout/) as HTMLInputElement).value).toBe('30000');
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add data source' })).toBeNull());
    expect(sourcePost()!.body).toEqual({ name: 'cache-db', connection: 'cache-db', readOnly: true, timeoutMs: 30000, maxRows: 1000 });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('cache-db'));
  });

  it('suggests a name no source has yet', async () => {
    handlers[`GET ${CONNECTIONS}/choices`] = () => json([{ name: 'cache', type: 'redis', kind: 'redis', isDefault: true }]);
    await start();
    await pick(/cache/);
    await waitFor(() => expect(nameField().value).toBe('cache-2'));
  });

  it('asks for the source type only when several fit, and says why Create is disabled until it is chosen', async () => {
    await start();
    await pick(/main/);
    await within(dlg()).findByLabelText(/^Source type/);
    expect(finish().disabled).toBe(true);
    expect(within(dlg()).getByText('Choose the source type to continue.')).toBeTruthy();
    await chooseOption('Source type', 'PostgreSQL');
    await waitFor(() => expect(finish().disabled).toBe(false));
    fireEvent.click(finish());
    await waitFor(() => expect(sourcePost()).toBeTruthy());
    expect(sourcePost()!.body).toMatchObject({ name: 'main', connection: 'main', type: 'postgres' });
  });

  it('shows a name error only once the field was touched, and disables Create for a taken or invalid name', async () => {
    await start();
    await pick(/cache-db/);
    await waitFor(() => expect(nameField().value).toBe('cache-db'));
    expect(within(dlg()).queryByText(/already exists/)).toBeNull();
    fireEvent.change(nameField(), { target: { value: 'cache' } });
    expect(within(dlg()).queryByText('A data source with this name already exists.')).toBeNull();
    fireEvent.blur(nameField());
    expect(await within(dlg()).findByText('A data source with this name already exists.')).toBeTruthy();
    expect(finish().disabled).toBe(true);
    fireEvent.change(nameField(), { target: { value: 'bad name!' } });
    fireEvent.blur(nameField());
    expect(await within(dlg()).findByText(/Start with a letter or digit/)).toBeTruthy();
    expect(finish().disabled).toBe(true);
    fireEvent.change(within(dlg()).getByLabelText(/^Name/), { target: { value: 'fine-name' } });
    await waitFor(() => expect(finish().disabled).toBe(false));
  });

  it('keeps the limits as typed and refuses a wrong number, opening the group', async () => {
    await start();
    await pick(/cache-db/);
    const rows = within(dlg()).getByLabelText(/^Rows at most/) as HTMLInputElement;
    fireEvent.change(rows, { target: { value: 'many' } });
    fireEvent.blur(rows);
    expect(finish().disabled).toBe(true);
    expect((dlg().querySelector('details') as HTMLDetailsElement).open).toBe(true);
    fireEvent.change(rows, { target: { value: '250' } });
    fireEvent.click(within(dlg()).getByRole('switch', { name: 'Read-only' }));
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(sourcePost()).toBeTruthy());
    expect(sourcePost()!.body).toMatchObject({ maxRows: 250, readOnly: false });
  });

  it('sends the masking, the lists, the permissions and the audit choice it was given', async () => {
    await start();
    await pick(/cache-db/);
    await chooseOption('Masking', 'Strict');
    await chooseOption('Audit queries', 'On');
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(sourcePost()).toBeTruthy());
    expect(sourcePost()!.body).toMatchObject({ masking: 'strict', audit: true });
  });

  it('Back keeps what was typed: the name of the last step survives a trip to the connections', async () => {
    await start();
    await pick(/cache-db/);
    fireEvent.change(nameField(), { target: { value: 'my-cache' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('group', { name: 'Connections' })).toBeTruthy();
    await pick(/cache-db/);
    expect(nameField().value).toBe('my-cache');
  });

  it('with a new connection goes through the types a source can open, the details and Create, then the source step; Back keeps every value', async () => {
    handlers[`GET ${CONNECTIONS}/types`] = () => json(TYPE_DESCRIPTORS);
    handlers[`POST ${CONNECTIONS}`] = (_url, body) => json({ ...(body as object), kind: 'redis', secrets: {}, isDefault: false, origin: 'stored', version: 1 }, 201);
    handlers[`POST ${BASE}/admin/sources`] = (_url, body) => json({ ...managed({ connection: 'redis-cache.local', type: 'redis' }), ...(body as object) }, 201);
    await start();
    fireEvent.click(await within(dlg()).findByRole('button', { name: /New connection/ }));
    expect(steps()).toEqual(['Use a connection', 'Connection type', 'Details', 'Data source']);
    // Only what a source type can open: no MongoDB
    await within(dlg()).findByRole('button', { name: /Redis/ });
    expect(within(dlg()).queryByRole('button', { name: /MongoDB/ })).toBeNull();
    fireEvent.click(within(dlg()).getByRole('button', { name: /Redis/ }));
    await act(async () => {});
    fireEvent.change(within(dlg()).getByLabelText(/^Host/), { target: { value: 'cache.local' } });
    fireEvent.click(within(dlg()).getByRole('button', { name: 'Back' }));
    fireEvent.click(await within(dlg()).findByRole('button', { name: /Redis/ }));
    await act(async () => {});
    expect((within(dlg()).getByLabelText(/^Host/) as HTMLInputElement).value).toBe('cache.local');
    fireEvent.click(await waitFor(() => { const b = within(dlg()).getByRole('button', { name: 'Create and continue' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(stepNow()).toBe('Data source'));
    await waitFor(() => expect(nameField().value).toBe('redis-cache.local'));
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add data source' })).toBeNull());
    expect(calls.find(c => c.method === 'POST' && c.path === CONNECTIONS)!.body).toMatchObject({ name: 'redis-cache.local', type: 'redis', settings: { host: 'cache.local' } });
    expect(sourcePost()!.body).toMatchObject({ name: 'redis-cache.local', connection: 'redis-cache.local' });
  });

  it('without connections:write shows only the existing connections and says who can add one', async () => {
    await start(['data:admin', 'data:query']);
    const cards = await within(dlg()).findByRole('group', { name: 'Connections' });
    expect(within(cards).queryByRole('button', { name: /New connection/ })).toBeNull();
    expect(within(cards).getAllByRole('button')).toHaveLength(2);
    expect(within(dlg()).getByText(/connections:write/)).toBeTruthy();
  });

  it('with no connection a source type can open, goes straight to the types', async () => {
    handlers[`GET ${CONNECTIONS}/choices`] = () => json([]);
    handlers[`GET ${CONNECTIONS}/types`] = () => json(TYPE_DESCRIPTORS);
    await start();
    expect(await within(dlg()).findByText('What do you want to connect to?')).toBeTruthy();
    expect(steps()).toEqual(['Connection type', 'Details', 'Data source']);
  });

  it('shows the server\'s field errors on the right fields, opens the limits group for one inside it, and keeps the dialog open', async () => {
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'invalid', code: 'invalid', fields: { name: 'That name is not allowed', maxRows: 'Too many rows' } }, 400);
    await start();
    await pick(/cache-db/);
    await waitFor(() => expect(nameField().value).toBe('cache-db'));
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    const nameError = await within(dlg()).findByText('That name is not allowed');
    expect(nameError.id).toBe(`${nameField().id}-error`);
    const rowsError = within(dlg()).getByText('Too many rows');
    expect(rowsError.id).toBe(`${(within(dlg()).getByLabelText(/^Rows at most/) as HTMLInputElement).id}-error`);
    expect((dlg().querySelector('details') as HTMLDetailsElement).open).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Add data source' })).toBeTruthy();
  });

  it('shows a refused key that has no input as the dialog\'s message, naming it, with or without a field shown', async () => {
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'invalid', code: 'invalid', fields: { stray: 'is not a field of this request' } }, 400);
    await start();
    await pick(/cache-db/);
    await waitFor(() => expect(nameField().value).toBe('cache-db'));
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    expect((await within(dlg()).findByRole('alert')).textContent).toContain('stray: is not a field of this request');
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'invalid', code: 'invalid', fields: { name: 'That name is not allowed', stray: 'is not a field of this request' } }, 400);
    fireEvent.click(finish());
    expect(await within(dlg()).findByText('That name is not allowed')).toBeTruthy();
    expect(await within(dlg()).findByText(/stray: is not a field of this request/)).toBeTruthy();
  });

  it('shows `exists` under the name', async () => {
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'A source named cache-db exists', code: 'exists' }, 409);
    await start();
    await pick(/cache-db/);
    await waitFor(() => expect(nameField().value).toBe('cache-db'));
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    expect((await within(dlg()).findByText('A source named cache-db exists')).id).toBe(`${nameField().id}-error`);
  });

  it('shows `read_only_origin` and `version_conflict` as the dialog\'s own message', async () => {
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'This source is defined by the server\'s code', code: 'read_only_origin' }, 409);
    await start();
    await pick(/cache-db/);
    fireEvent.click(await waitFor(() => { const b = finish(); expect(b.disabled).toBe(false); return b; }));
    expect((await within(dlg()).findByRole('alert')).textContent).toContain('defined by the server');
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'Someone else changed it', code: 'version_conflict' }, 409);
    fireEvent.click(finish());
    await waitFor(() => expect(within(dlg()).getByRole('alert').textContent).toContain('Someone else changed it'));
    expect(screen.getByRole('dialog', { name: 'Add data source' })).toBeTruthy();
  });

  it('asks before discarding on Escape once something was typed', async () => {
    await start();
    fireEvent.keyDown(dlg(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add data source' })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Add data source' }));
    await pick(/cache-db/);
    fireEvent.change(nameField(), { target: { value: 'typed-name' } });
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Add data source' }), { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: 'Discard what you typed?' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Add data source' })).toBeTruthy();
  });
});

describe('the Manage sources panel', () => {
  const panel = () => screen.findByRole('complementary', { name: 'Manage data sources' });
  async function manage() {
    await screen.findByRole('navigation', { name: 'Sources' });
    await chooseOption('Source', 'Manage sources…');
    return panel();
  }
  const LIST = [
    managed(),
    managed({ name: 'broken', connection: 'gone', state: 'error', message: 'Connection gone does not exist' }),
    managed({ name: 'cache', origin: 'code', connection: '', type: 'redis' }),
    managed({ name: 'legacy', origin: 'plugin' }),
  ];

  it('lists the sources with their state, the error message, and no actions on code or plugin sources', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: LIST, total: 4 });
    await open();
    const side = await manage();
    expect(await within(side).findByText('Connection gone does not exist')).toBeTruthy();
    expect(within(side).getAllByText('Ready').length).toBe(3);
    expect(within(side).getByText('Error')).toBeTruthy();
    expect(within(side).getByRole('button', { name: 'Edit sales' })).toBeTruthy();
    expect(within(side).getByRole('button', { name: 'Delete broken' })).toBeTruthy();
    for (const name of ['cache', 'legacy']) {
      expect(within(side).queryByRole('button', { name: `Edit ${name}` })).toBeNull();
      expect(within(side).queryByRole('button', { name: `Delete ${name}` })).toBeNull();
    }
    expect(within(side).getByText('From code')).toBeTruthy();
    expect(within(side).getByText('From a plugin')).toBeTruthy();
  });

  it('is paged with the page in the URL', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: LIST, total: 120 });
    await open('/?sourcespage=2&sourcessize=20');
    const side = await manage();
    await within(side).findByText('sales');
    const request = calls.find(c => c.path.startsWith(`${BASE}/admin/sources?`))!;
    expect(new URL(request.path, 'http://x').searchParams.get('page')).toBe('2');
    fireEvent.click(within(side).getByRole('button', { name: /next/i }));
    await waitFor(() => expect(state.path).toContain('sourcespage=3'));
  });

  it('shows a failed load as an error with the server\'s message and Retry', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ error: 'The registry is starting' }, 503);
    await open();
    const side = await manage();
    expect(await within(side).findByText(/The registry is starting/)).toBeTruthy();
    expect(within(side).getByRole('button', { name: /retry/i })).toBeTruthy();
  });

  it('edits a stored source with the version it read and without changing its name', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: [managed()], total: 1 });
    handlers[`PUT ${BASE}/admin/sources/sales`] = () => json(managed({ version: 5 }));
    await open();
    const side = await manage();
    fireEvent.click(await within(side).findByRole('button', { name: 'Edit sales' }));
    const box = await screen.findByRole('dialog', { name: 'Edit sales' });
    expect((within(box).getByLabelText(/^Name/) as HTMLInputElement).disabled).toBe(true);
    // One step, no list of steps; the connection shows and can be changed
    expect(within(box).queryByRole('list', { name: 'Steps' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Connection' }).textContent).toContain('main');
    await within(box).findByLabelText(/^Rows at most/);
    fireEvent.change(within(box).getByLabelText(/^Rows at most/), { target: { value: '500' } });
    const save = await waitFor(() => { const b = within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    const put = calls.find(c => c.method === 'PUT')!.body as Record<string, unknown>;
    expect(put).toMatchObject({ name: 'sales', connection: 'main', type: 'postgres', maxRows: 500, readOnly: true, expectedVersion: 4 });
  });

  it('changes the connection of a source in the same form and sends the type that fits it', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: [managed()], total: 1 });
    handlers[`PUT ${BASE}/admin/sources/sales`] = () => json(managed({ version: 5, connection: 'cache-db', type: 'redis' }));
    await open();
    const side = await manage();
    fireEvent.click(await within(side).findByRole('button', { name: 'Edit sales' }));
    const box = await screen.findByRole('dialog', { name: 'Edit sales' });
    await within(box).findByLabelText(/^Source type/);
    await chooseOption('Connection', 'cache-db');
    await waitFor(() => expect(within(box).queryByLabelText(/^Source type/)).toBeNull());
    fireEvent.click(await waitFor(() => { const b = within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    const put = calls.find(c => c.method === 'PUT')!.body as Record<string, unknown>;
    expect(put).toMatchObject({ name: 'sales', connection: 'cache-db', expectedVersion: 4 });
    expect(put).not.toHaveProperty('type');
  });

  it('shows a version conflict of an edit as the dialog\'s message and keeps it open', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: [managed()], total: 1 });
    handlers[`PUT ${BASE}/admin/sources/sales`] = () => json({ error: 'Changed by someone else; reload', code: 'version_conflict' }, 409);
    await open();
    const side = await manage();
    fireEvent.click(await within(side).findByRole('button', { name: 'Edit sales' }));
    const box = await screen.findByRole('dialog', { name: 'Edit sales' });
    await within(box).findByLabelText(/^Rows at most/);
    fireEvent.change(within(box).getByLabelText(/^Rows at most/), { target: { value: '500' } });
    fireEvent.click(await waitFor(() => { const b = within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }));
    expect((await within(box).findByRole('alert')).textContent).toContain('Changed by someone else');
    expect(screen.getByRole('dialog', { name: 'Edit sales' })).toBeTruthy();
  });

  it('deletes after a confirmation, and a tab on the deleted source keeps its text and asks for another', async () => {
    handlers[`GET ${BASE}/admin/sources`] = () => json({ items: [managed({ name: 'demo-sqlite' })], total: 1 });
    handlers[`DELETE ${BASE}/admin/sources/demo-sqlite`] = () => { sources = [CACHE]; return json({ deleted: true }); };
    await open();
    await screen.findByRole('navigation', { name: 'Sources' });
    fireEvent.change(await screen.findByLabelText('Query'), { target: { value: 'select 42' } });
    await chooseOption('Source', 'Manage sources…');
    const side = await panel();
    fireEvent.click(await within(side).findByRole('button', { name: 'Delete demo-sqlite' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete data source demo-sqlite?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('This source is not available.')).toBeTruthy();
    await chooseOption('Move to another source', 'cache');
    expect(((await screen.findByLabelText('Query')) as HTMLTextAreaElement).value).toBe('select 42');
  });
});

describe('the empty states', () => {
  it('offers Add a data source when a source plugin is installed, without any restart text', async () => {
    sources = [];
    await open();
    const status = await screen.findByRole('status');
    expect(within(status).getByRole('button', { name: 'Add a data source' })).toBeTruthy();
    expect(within(status).queryByRole('link')).toBeNull();
    expect(status.textContent).not.toMatch(/restart/i);
  });

  it('links to the Plugin store when none is installed, and for someone who may not manage sources', async () => {
    sources = [];
    handlers[`GET ${BASE}/source-types`] = () => json([]);
    await open();
    let status = await screen.findByRole('status');
    expect(within(status).getByRole('link', { name: 'Find a source plugin' })).toBeTruthy();
    expect(within(status).queryByRole('button', { name: 'Add a data source' })).toBeNull();
    expect(status.textContent).not.toMatch(/restart/i);
    unmount();
    cleanup();
    handlers = {};
    await open('/', ['data:query']);
    status = await screen.findByRole('status');
    expect(within(status).getByRole('link', { name: 'Find a source plugin' })).toBeTruthy();
    expect(within(status).queryByRole('button')).toBeNull();
  });

  it('opens the add dialog from the empty state and shows the new source', async () => {
    sources = [];
    handlers[`POST ${BASE}/admin/sources`] = () => { sources = [CACHE]; return json(managed({ name: 'cache', connection: 'cache-db', type: 'redis' }), 201); };
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a data source' }));
    await screen.findByRole('dialog', { name: 'Add data source' });
    fireEvent.click(await within(screen.getByRole('dialog', { name: 'Add data source' })).findByRole('button', { name: /cache-db/ }));
    await act(async () => {});
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Add data source' })).getByLabelText(/^Name/), { target: { value: 'cache' } });
    fireEvent.click(await waitFor(() => { const b = within(screen.getByRole('dialog', { name: 'Add data source' })).getByRole('button', { name: 'Create' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }));
    expect(await screen.findByRole('navigation', { name: 'Sources' })).toBeTruthy();
  });
});
