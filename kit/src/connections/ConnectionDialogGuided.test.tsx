// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConnectionDialog } from './ConnectionDialog';
import { POSTGRES, REDIS, SQLITE, fakeApi } from './testSupport';
import type { ConnectionType } from './types';

afterEach(cleanup);

const BASE = '/api/v1/qcli/connections';
const f = (key: string, label: string, type: 'string' | 'number' | 'boolean' | 'secret' | 'enum' = 'string', extra: Record<string, unknown> = {}) => ({ key, label, type, ...extra });
const MYSQL: ConnectionType = { id: 'mysql', title: 'MySQL', kind: 'sql', testable: true, fields: [f('host', 'Host', 'string', { validation: { required: true } }), f('port', 'Port', 'number', { default: 3306 }), f('database', 'Database', 'string', { validation: { required: true } })] };
const SQLSERVER: ConnectionType = { id: 'sqlserver', title: 'SQL Server', kind: 'sql', testable: true, fields: [
  f('host', 'Host', 'string', { validation: { required: true } }), f('port', 'Port', 'number', { default: 1433 }), f('database', 'Database', 'string'),
  f('username', 'User name'), f('password', 'Password', 'secret'), f('encrypt', 'Encrypt', 'boolean', { default: true }), f('trustServerCertificate', 'Trust server certificate', 'boolean', { default: false }),
  f('connectionString', 'Connection string', 'secret'),
] };
const MONGO: ConnectionType = { id: 'mongodb', title: 'MongoDB', kind: 'mongodb', testable: true, fields: [f('host', 'Host', 'string', { validation: { required: true } }), f('database', 'Database')] };
const ELASTIC: ConnectionType = { id: 'elasticsearch', title: 'Elasticsearch', kind: 'elasticsearch', testable: false, fields: [f('host', 'Host', 'string', { validation: { required: true } })] };
const RABBIT: ConnectionType = { id: 'rabbitmq', title: 'RabbitMQ', kind: 'messaging', testable: true, fields: [f('host', 'Host', 'string', { validation: { required: true } })] };
const ALL = [POSTGRES, MYSQL, SQLSERVER, SQLITE, MONGO, ELASTIC, REDIS, RABBIT];

function setup(routes: Record<string, unknown> = {}, props: Partial<React.ComponentProps<typeof ConnectionDialog>> = {}, types: ConnectionType[] = ALL) {
  const server = fakeApi({ [`GET ${BASE}/types`]: types, [`GET ${BASE}/choices`]: [], ...routes });
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<ConnectionDialog api={server.api} onSaved={onSaved} onClose={onClose} {...props} />);
  return { ...server, onSaved, onClose };
}
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const type = (label: RegExp, value: string) => fireEvent.change(field(label), { target: { value } });
const card = (name: RegExp) => screen.findByRole('button', { name });
async function pick(name: RegExp) {
  fireEvent.click(await card(name));
  await act(async () => {});
}
const save = () => screen.getByRole('button', { name: /^(Create|Save)$/ }) as HTMLButtonElement;

describe('ConnectionDialog step 1: what do you want to connect to?', () => {
  it('asks the question and groups the types as cards by kind, in a fixed order', async () => {
    setup();
    await card(/PostgreSQL/);
    expect(screen.getByText('What do you want to connect to?')).toBeTruthy();
    const groups = screen.getAllByRole('group').map(g => g.getAttribute('aria-label') ?? '');
    expect(groups).toEqual(['Databases', 'Document & search', 'Cache & messaging']);
    const names = (label: string) => within(screen.getByRole('group', { name: label })).getAllByRole('button').map(b => b.textContent);
    expect(names('Databases')).toEqual([expect.stringContaining('PostgreSQL'), expect.stringContaining('MySQL'), expect.stringContaining('SQL Server'), expect.stringContaining('SQLite')]);
    expect(names('Document & search')).toEqual([expect.stringContaining('MongoDB'), expect.stringContaining('Elasticsearch')]);
    expect(names('Cache & messaging')).toEqual([expect.stringContaining('Redis'), expect.stringContaining('RabbitMQ')]);
  });

  it('gives every card an icon (an svg, hidden from screen readers) and a one-line description', async () => {
    setup();
    const postgres = await card(/PostgreSQL/);
    expect(postgres.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(postgres.textContent).toContain('Relational database');
    expect((await card(/Redis/)).textContent).toContain('In-memory');
  });

  it('describes SQL Server too, whichever id the server gives it (the Node server says `mssql`)', async () => {
    const MSSQL: ConnectionType = { ...SQLSERVER, id: 'mssql' };
    setup({}, {}, [POSTGRES, MSSQL]);
    const card = await screen.findByRole('button', { name: /SQL Server/ });
    expect(card.textContent).toContain('Microsoft’s relational database server');
    expect(card.querySelector('svg')).toBeTruthy();
  });

  it('describes SQL Server in every language', async () => {
    const { default: connectionMessages } = await import('./messages');
    for (const locale of ['en', 'es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh', 'ru', 'ro'] as const) {
      expect((connectionMessages.connections[locale] as Record<string, string>).descSqlserver, locale).toBeTruthy();
    }
  });

  it('uses the description the server sends over its own', async () => {
    setup({}, {}, [{ ...POSTGRES, description: 'The one at the office' }, MYSQL]);
    expect((await card(/PostgreSQL/)).textContent).toContain('The one at the office');
  });

  it('shows a search box only when there are more than eight types', async () => {
    setup();
    await card(/PostgreSQL/);
    expect(screen.queryByRole('searchbox')).toBeNull();
    cleanup();
    const extra = Array.from({ length: 3 }, (_, i): ConnectionType => ({ id: `custom${i}`, title: `Custom ${i}`, kind: 'custom', fields: [f('host', 'Host')] }));
    setup({}, {}, [...ALL, ...extra]);
    const search = await screen.findByRole('searchbox', { name: 'Search types' });
    fireEvent.change(search, { target: { value: 'mong' } });
    expect(screen.getAllByRole('button').filter(b => /MongoDB|PostgreSQL|Custom/.test(b.textContent ?? '')).map(b => b.textContent)).toEqual([expect.stringContaining('MongoDB')]);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No type matches “zzz”.')).toBeTruthy();
  });

  it('says a type cannot be tested when no installed plugin opens it, and still lets it be chosen', async () => {
    setup();
    const elastic = await card(/Elasticsearch/);
    expect(elastic.textContent).toContain('Cannot be tested: no installed plugin opens this type');
    expect((await card(/PostgreSQL/)).textContent).not.toContain('Cannot be tested');
    fireEvent.click(elastic);
    expect(await screen.findByLabelText(/^Host/)).toBeTruthy();
  });

  it('moves focus into the step: the search box when there is one, else the first card', async () => {
    setup();
    await card(/PostgreSQL/);
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('button').find(b => /PostgreSQL/.test(b.textContent ?? ''))));
  });

  it('is skipped when editing: the type is a heading and the dialog starts on the details', async () => {
    const { connection } = await import('./testSupport');
    const server = fakeApi({ [`GET ${BASE}/types`]: ALL, [`GET ${BASE}/choices`]: [] });
    render(<ConnectionDialog api={server.api} connection={connection()} onSaved={() => {}} onClose={() => {}} />);
    await screen.findByLabelText(/^Host/);
    expect(screen.queryByText('What do you want to connect to?')).toBeNull();
    expect(screen.getByRole('heading', { name: 'PostgreSQL' })).toBeTruthy();
  });
});

describe('ConnectionDialog step 2: details', () => {
  it('goes back to step 1 keeping what was typed, and forward again with it', async () => {
    setup();
    await pick(/PostgreSQL/);
    type(/^Name/, 'mine');
    type(/^Host/, 'db.local');
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    expect(await screen.findByText('What do you want to connect to?')).toBeTruthy();
    await pick(/PostgreSQL/);
    expect(field(/^Name/).value).toBe('mine');
    expect(field(/^Host/).value).toBe('db.local');
  });

  it('puts host and port on one row, and the credentials together', async () => {
    setup();
    await pick(/PostgreSQL/);
    expect(field(/^Host/).closest('[data-row="host-port"]')).toBe(field(/^Port/).closest('[data-row="host-port"]'));
    expect(field(/^Host/).closest('[data-row="host-port"]')).not.toBeNull();
    const credentials = screen.getByRole('group', { name: 'Credentials' });
    expect(within(credentials).getByLabelText(/^User name/)).toBeTruthy();
    expect(within(credentials).getByText(/^Password/)).toBeTruthy();
  });

  it('collapses the advanced fields (ssl) and opens them by itself when one is not the default', async () => {
    setup();
    await pick(/PostgreSQL/);
    const advanced = screen.getByRole('button', { name: 'Advanced' });
    expect(advanced.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('SSL')).toBeNull();
    fireEvent.click(advanced);
    expect(advanced.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('SSL')).toBeTruthy();
  });

  it('opens Advanced when a fill from a connection string sets a non-default advanced value', async () => {
    setup();
    await pick(/PostgreSQL/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'postgres://u:p@h/d?sslmode=require' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(screen.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps a boolean advanced field at its default closed, and a changed one open (SQL Server)', async () => {
    setup();
    await pick(/SQL Server/);
    expect(screen.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded')).toBe('false');
    cleanup();
    setup();
    await pick(/SQL Server/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'Server=h;Encrypt=false;TrustServerCertificate=true' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(screen.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded')).toBe('true');
    expect((screen.getByRole('checkbox', { name: 'Trust server certificate' }) as HTMLInputElement).checked).toBe(true);
  });

  it('moves focus to the first field of the step', async () => {
    setup();
    await pick(/PostgreSQL/);
    await waitFor(() => expect(document.activeElement).toBe(field(/^Paste a connection string/)));
  });
});

describe('ConnectionDialog: the suggested name', () => {
  it('derives it from the type and the database, or the host, once typed', async () => {
    setup();
    await pick(/PostgreSQL/);
    expect(field(/^Name/).value).toBe('');
    type(/^Host/, 'db.local');
    expect(field(/^Name/).value).toBe('postgres-db.local');
    type(/^Database/, 'Orders');
    expect(field(/^Name/).value).toBe('postgres-orders');
  });

  it('never overwrites what the person typed', async () => {
    setup();
    await pick(/PostgreSQL/);
    type(/^Name/, 'billing');
    type(/^Host/, 'db.local');
    type(/^Database/, 'orders');
    expect(field(/^Name/).value).toBe('billing');
  });

  it('keeps following the fields when a suggested name is left alone, and stops after the person edits it', async () => {
    setup();
    await pick(/PostgreSQL/);
    type(/^Host/, 'a');
    expect(field(/^Name/).value).toBe('postgres-a');
    type(/^Name/, 'postgres-a2');
    type(/^Host/, 'b');
    expect(field(/^Name/).value).toBe('postgres-a2');
  });

  it('is a name the server accepts (letters, digits, . - _)', async () => {
    setup();
    await pick(/PostgreSQL/);
    type(/^Host/, 'my host/with:odd chars');
    expect(field(/^Name/).value).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
  });
});

describe('ConnectionDialog: paste a connection string', () => {
  it('fills the fields, puts the password in the secret field as a value to set, and says what it filled', async () => {
    const { calls } = setup({ [`POST ${BASE}`]: { name: 'x' } });
    await pick(/PostgreSQL/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'postgres://app:p%40ss@db.local:5433/orders' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(field(/^Host/).value).toBe('db.local');
    expect(field(/^Port/).value).toBe('5433');
    expect(field(/^Database/).value).toBe('orders');
    expect(field(/^User name/).value).toBe('app');
    expect(screen.getByTestId('paste-result').textContent).toBe('Filled: Host, Port, Database, User name, Password.');
    // The pasted text is not kept in the field once it was used
    expect(field(/^Paste a connection string/).value).toBe('');
    fireEvent.change(field(/^Name/), { target: { value: 'main' } });
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path === BASE)).toBe(true));
    expect((calls.find(c => c.method === 'POST' && c.path === BASE)?.body as { settings: unknown }).settings).toMatchObject({ host: 'db.local', port: 5433, database: 'orders', username: 'app', password: 'p@ss' });
  });

  it('fills on paste, without pressing the button', async () => {
    setup();
    await pick(/Redis/);
    fireEvent.paste(field(/^Paste a connection string/), { clipboardData: { getData: () => 'redis://cache.local:6380' } });
    expect(field(/^Host/).value).toBe('cache.local');
    expect(screen.getByTestId('paste-result').textContent).toContain('Filled');
  });

  it('handles a password with @ : / ? # ; and an IPv6 host', async () => {
    setup();
    await pick(/PostgreSQL/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'postgres://u:a%40b%3Ac%2Fd%3Fe%23f%3Bg@[::1]:5432/d' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(field(/^Host/).value).toBe('::1');
    expect(field(/^User name/).value).toBe('u');
  });

  it('keeps a string it cannot parse as the connection string override, and says so', async () => {
    setup();
    await pick(/SQL Server/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'Provider=SQLOLEDB;weird' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(screen.getByTestId('paste-result').textContent).toBe('Could not read it as a SQL Server connection string. It is kept as the connection string instead.');
    expect(screen.getByRole('button', { name: 'Use the separate fields instead' })).toBeTruthy();
  });

  it('says it could not read it when the type has no connection string override', async () => {
    setup();
    await pick(/Redis/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'garbage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    expect(screen.getByTestId('paste-result').textContent).toBe('Could not read it as a Redis connection string.');
    expect(field(/^Host/).value).toBe('');
  });

  it('does not log what was pasted', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}));
    setup();
    await pick(/PostgreSQL/);
    fireEvent.change(field(/^Paste a connection string/), { target: { value: 'postgres://u:topsecret@h/d' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill the fields' }));
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain('topsecret');
    spies.forEach(s => s.mockRestore());
  });
});

describe('ConnectionDialog: validation is shown when it matters', () => {
  it('shows no error on a field nobody touched, and keeps Create disabled with the reason', async () => {
    setup();
    await pick(/PostgreSQL/);
    expect(screen.queryByText('This field is required')).toBeNull();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toContain('Fill in');
  });

  it('shows the error of a field once it was touched and left', async () => {
    setup();
    await pick(/PostgreSQL/);
    fireEvent.blur(field(/^Host/));
    expect(within(field(/^Host/).closest('div')!).getByRole('alert').textContent).toBe('This field is required');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('shows every error after a save attempt (Enter in a field submits)', async () => {
    setup();
    await pick(/PostgreSQL/);
    fireEvent.submit(field(/^Host/).closest('form')!);
    await act(async () => {});
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(3);
  });
});

describe('ConnectionDialog: the test result', () => {
  const ready = async (routes: Record<string, unknown>) => {
    const s = setup(routes);
    await pick(/PostgreSQL/);
    type(/^Host/, 'db.local');
    type(/^Database/, 'app');
    return s;
  };
  const run = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    return waitFor(() => screen.getByTestId('test-result').textContent ?? '');
  };

  it('is available as soon as the form is valid, before saving', async () => {
    setup();
    await pick(/PostgreSQL/);
    expect((screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(true);
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    expect((screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a passed test is a panel with the server version and the latency', async () => {
    await ready({ [`POST ${BASE}/test`]: { ok: true, serverVersion: '16.2', latencyMs: 12 } });
    const text = await run();
    const panel = screen.getByTestId('test-result');
    expect(panel.getAttribute('data-outcome')).toBe('passed');
    expect(text).toContain('The connection works');
    expect(text).toContain('Server version 16.2');
    expect(text).toContain('12 ms');
  });

  it('a reachable-only result says what that means', async () => {
    await ready({ [`POST ${BASE}/test`]: { ok: true, level: 'reachable' } });
    const text = await run();
    expect(screen.getByTestId('test-result').getAttribute('data-outcome')).toBe('reachable');
    expect(text).toContain('The host answers');
    expect(text).toContain('only that the host answers');
  });

  it.each([
    ['connect ECONNREFUSED 127.0.0.1:5432', 'Nothing is listening at that host and port'],
    ['getaddrinfo ENOTFOUND db.nowhere', 'The host name was not found'],
    ['connect ETIMEDOUT 10.0.0.1:5432', 'The host did not answer in time'],
    ['password authentication failed for user "app"', 'The server refused the user name or password'],
  ])('a failed test shows the server message (%s) and a hint', async (message, hint) => {
    await ready({ [`POST ${BASE}/test`]: { ok: false, message } });
    const text = await run();
    const panel = screen.getByTestId('test-result');
    expect(panel.getAttribute('data-outcome')).toBe('failed');
    expect(text).toContain(message);
    expect(text).toContain(hint);
  });

  it('a failed test with an unknown message has no hint', async () => {
    await ready({ [`POST ${BASE}/test`]: { ok: false, message: 'something odd' } });
    const text = await run();
    expect(text).toContain('something odd');
    expect(screen.getByTestId('test-result').querySelector('[data-hint]')).toBeNull();
  });
});

describe('ConnectionDialog: the default checkbox', () => {
  it('names the kind: Default SQL connection, Default Redis connection', async () => {
    setup();
    await pick(/PostgreSQL/);
    expect(screen.getByRole('checkbox', { name: 'Default SQL connection' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    await pick(/Redis/);
    expect(screen.getByRole('checkbox', { name: 'Default Redis connection' })).toBeTruthy();
  });
});

describe('ConnectionDialog: leaving', () => {
  it('closes at once with nothing typed', async () => {
    const { onClose } = setup();
    await card(/PostgreSQL/);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('asks before discarding typed values on Escape, and Keep editing keeps them', async () => {
    const { onClose } = setup();
    await pick(/PostgreSQL/);
    type(/^Host/, 'db.local');
    fireEvent.keyDown(document, { key: 'Escape' });
    const ask = await screen.findByRole('dialog', { name: 'Discard what you typed?' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Discard what you typed?' })).toBeNull());
    expect(field(/^Host/).value).toBe('db.local');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard what you typed?' })).getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks the same on Cancel', async () => {
    setup();
    await pick(/PostgreSQL/);
    type(/^Host/, 'x');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('dialog', { name: 'Discard what you typed?' })).toBeTruthy();
  });
});
