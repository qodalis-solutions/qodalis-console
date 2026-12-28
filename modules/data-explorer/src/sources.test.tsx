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
  if (method === 'GET' && url.pathname === `${CONNECTIONS}/types`) return json([]);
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
    expect(pickerOptions()).toEqual(['demo-sqlite', 'cache', '+ Add data source…', 'Manage sources…']);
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

describe('the add dialog', () => {
  async function dialog() {
    await screen.findByRole('navigation', { name: 'Sources' });
    await chooseOption('Source', '+ Add data source…');
    return screen.findByRole('dialog', { name: 'Add data source' });
  }
  const create = () => screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;

  it('starts read-only, 1000 rows, 30000 ms, with the access group collapsed and Create disabled', async () => {
    await open();
    const box = await dialog();
    expect((within(box).getByRole('checkbox', { name: 'Read-only' }) as HTMLInputElement).checked).toBe(true);
    expect((within(box).getByLabelText(/^Rows at most/) as HTMLInputElement).value).toBe('1000');
    expect((within(box).getByLabelText(/^Timeout/) as HTMLInputElement).value).toBe('30000');
    expect((box.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    expect(within(box).queryByLabelText(/^Source type/)).toBeNull();
    expect(create().disabled).toBe(true);
  });

  it('limits the connection picker to what the installed plugins open and keeps Create disabled until valid', async () => {
    await open();
    const box = await dialog();
    await waitFor(() => expect(calls.some(c => c.path.startsWith(`${CONNECTIONS}/choices`))).toBe(true));
    const choice = calls.find(c => c.path.startsWith(`${CONNECTIONS}/choices`))!;
    expect(new URL(choice.path, 'http://x').searchParams.get('types')).toBe('postgres,mysql,redis');
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'bad name!' } });
    await chooseOption('Connection', 'cache-db');
    expect(create().disabled).toBe(true);
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'cache-main' } });
    await waitFor(() => expect(create().disabled).toBe(false));
    fireEvent.change(within(box).getByLabelText(/^Rows at most/), { target: { value: 'many' } });
    expect(create().disabled).toBe(true);
  });

  it('asks for the type only when several fit, and says when none does', async () => {
    await open();
    const box = await dialog();
    await chooseOption('Connection', 'main');
    // postgres: the PostgreSQL type and the generic SQL one
    await within(box).findByLabelText(/^Source type/);
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'sales' } });
    expect(create().disabled).toBe(true);
    await chooseOption('Source type', 'PostgreSQL');
    await waitFor(() => expect(create().disabled).toBe(false));
    await chooseOption('Connection', 'cache-db');
    await waitFor(() => expect(within(box).queryByLabelText(/^Source type/)).toBeNull());
    expect(create().disabled).toBe(false);
  });

  it('tests the connection before saving and shows the result inline', async () => {
    handlers[`POST ${BASE}/admin/sources/test`] = () => json({ ok: true, serverVersion: '16.2', latencyMs: 12 });
    await open();
    const box = await dialog();
    const test = within(box).getByRole('button', { name: 'Test' }) as HTMLButtonElement;
    expect(test.disabled).toBe(true);
    await chooseOption('Connection', 'cache-db');
    await waitFor(() => expect(test.disabled).toBe(false));
    fireEvent.click(test);
    expect((await within(box).findByRole('status')).textContent).toContain('The data source opens.');
    expect(within(box).getByRole('status').textContent).toContain('Server version 16.2');
    expect(calls.find(c => c.path === `${BASE}/admin/sources/test`)!.body).toEqual({ connection: 'cache-db' });
  });

  it('creates the source and selects it in the current tab', async () => {
    handlers[`POST ${BASE}/admin/sources`] = (_url, body) => {
      sources = [...sources, { ...CACHE, name: 'cache-main', origin: 'stored' }];
      return json({ ...managed({ name: 'cache-main', connection: 'cache-db', type: 'redis' }), ...(body as object) }, 201);
    };
    await open();
    const box = await dialog();
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'cache-main' } });
    await chooseOption('Connection', 'cache-db');
    fireEvent.click(await waitFor(() => { const b = create(); expect(b.disabled).toBe(false); return b; }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add data source' })).toBeNull());
    const post = calls.find(c => c.method === 'POST' && c.path === `${BASE}/admin/sources`)!;
    expect(post.body).toEqual({ name: 'cache-main', connection: 'cache-db', readOnly: true, timeoutMs: 30000, maxRows: 1000 });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Source' }).textContent).toContain('cache-main'));
  });

  it('shows the server\'s field errors under the fields and keeps the dialog open', async () => {
    handlers[`POST ${BASE}/admin/sources`] = () => json({ error: 'invalid', code: 'invalid', fields: { name: 'That name is taken', maxRows: 'Too many rows' } }, 400);
    await open();
    const box = await dialog();
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'sales' } });
    await chooseOption('Connection', 'cache-db');
    fireEvent.click(await waitFor(() => { const b = create(); expect(b.disabled).toBe(false); return b; }));
    expect(await within(box).findByText('That name is taken')).toBeTruthy();
    expect(within(box).getByText('Too many rows')).toBeTruthy();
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
    await within(box).findByLabelText(/^Rows at most/);
    fireEvent.change(within(box).getByLabelText(/^Rows at most/), { target: { value: '500' } });
    const save = await waitFor(() => { const b = within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    const put = calls.find(c => c.method === 'PUT')!.body as Record<string, unknown>;
    expect(put).toMatchObject({ name: 'sales', connection: 'main', type: 'postgres', maxRows: 500, readOnly: true, expectedVersion: 4 });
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
    const box = await screen.findByRole('dialog', { name: 'Add data source' });
    fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'cache' } });
    await chooseOption('Connection', 'cache-db');
    fireEvent.click(await waitFor(() => { const b = within(box).getByRole('button', { name: 'Create' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }));
    expect(await screen.findByRole('navigation', { name: 'Sources' })).toBeTruthy();
  });
});
