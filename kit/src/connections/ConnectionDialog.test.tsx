// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { chooseOption } from '../testing';
import { ConnectionDialog } from './ConnectionDialog';
import { POSTGRES, REDIS, SQLITE, connection, fakeApi } from './testSupport';

afterEach(cleanup);

const BASE = '/api/v1/qcli/connections';
const TYPES = [POSTGRES, SQLITE, REDIS];

function setup(routes: Record<string, unknown> = {}, props: Partial<React.ComponentProps<typeof ConnectionDialog>> = {}) {
  const server = fakeApi({
    [`GET ${BASE}/types`]: TYPES,
    [`GET ${BASE}/choices`]: [],
    ...routes,
  });
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<ConnectionDialog api={server.api} onSaved={onSaved} onClose={onClose} {...props} />);
  return { ...server, onSaved, onClose };
}

const save = () => screen.getByRole('button', { name: /^(Create|Save)$/ }) as HTMLButtonElement;
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const type = (label: RegExp, value: string) => fireEvent.change(field(label), { target: { value } });

/** The dialog open on the details of PostgreSQL (step 2), after choosing its card in step 1. */
async function opened(...args: Parameters<typeof setup>) {
  const result = setup(...args);
  fireEvent.click(await screen.findByRole('button', { name: /PostgreSQL/ }));
  await screen.findByLabelText(/^Host/);
  await act(async () => {});
  return result;
}

describe('ConnectionDialog: validation', () => {
  it('keeps Create disabled until the name and the type\'s required fields are filled, and says why', async () => {
    await opened();
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toContain('Fill in: Name, Host, Database');
    type(/^Name/, 'main');
    type(/^Host/, 'db.local');
    expect(save().disabled).toBe(true);
    type(/^Database/, 'app');
    expect(save().disabled).toBe(false);
  });

  it('checks the name and the number fields', async () => {
    await opened();
    type(/^Name/, 'none');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    expect(save().disabled).toBe(true);
    type(/^Name/, 'bad name!');
    expect(save().disabled).toBe(true);
    type(/^Name/, 'good-name.1');
    expect(save().disabled).toBe(false);
    type(/^Port/, '70000');
    expect(save().disabled).toBe(true);
    type(/^Port/, 'abc');
    expect(save().disabled).toBe(true);
    type(/^Port/, '5433');
    expect(save().disabled).toBe(false);
  });

  it('asks for the fields of the chosen type, taken from the descriptor', async () => {
    await opened();
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    fireEvent.click(await screen.findByRole('button', { name: /SQLite/ }));
    expect(screen.queryByLabelText(/^Host/)).toBeNull();
    type(/^Name/, 'local');
    expect(save().disabled).toBe(true);
    type(/^File/, 'data.db');
    expect(save().disabled).toBe(false);
  });

  it('keeps what was typed when the type changes, for fields both types have', async () => {
    await opened();
    type(/^Name/, 'cache');
    type(/^Host/, 'redis.local');
    fireEvent.click(screen.getByRole('button', { name: 'Change type' }));
    fireEvent.click(await screen.findByRole('button', { name: /Redis/ }));
    expect(field(/^Name/).value).toBe('cache');
    expect(field(/^Host/).value).toBe('redis.local');
    expect(save().disabled).toBe(false);
  });

  it('drops the field requirements when it switches to a connection string, and brings them back', async () => {
    await opened();
    type(/^Name/, 'main');
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Use a connection string instead' }));
    // The separate fields are gone; the string itself is now what is required
    expect(screen.queryByLabelText(/^Host/)).toBeNull();
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toContain('Connection string');
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    fireEvent.change(field(/^Connection string/), { target: { value: 'postgres://u:p@h/db' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Use the separate fields instead' }));
    expect(save().disabled).toBe(true);
    expect(field(/^Host/)).toBeTruthy();
  });
});

describe('ConnectionDialog: saving', () => {
  it('creates the connection with the typed settings (numbers as numbers, blanks left out) and closes', async () => {
    const created = connection({ name: 'main' });
    const { calls, onSaved, onClose } = await opened({ [`POST ${BASE}`]: created });
    type(/^Name/, ' main ');
    type(/^Host/, 'db.local');
    type(/^Database/, 'app');
    type(/^Port/, '5433');
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 's3cret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    await chooseOption(/^SSL/, 'require');
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(created));
    expect(onClose).toHaveBeenCalled();
    const post = calls.find(c => c.method === 'POST');
    expect(post?.body).toEqual({ name: 'main', type: 'postgres', settings: { host: 'db.local', port: 5433, database: 'app', password: 's3cret', ssl: 'require' }, default: undefined });
  });

  it('a secret can point at a saved secret: the body has { secretRef }', async () => {
    const { calls } = await opened({
      [`POST ${BASE}`]: connection(),
      'GET /api/v1/qcli/secrets': { items: [{ name: 'db-password' }], total: 1 },
    });
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(screen.getAllByRole('button', { name: 'Set' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Use a saved secret' }));
    await act(async () => {});
    await chooseOption('Password', 'db-password');
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true));
    expect((calls.find(c => c.method === 'POST')?.body as { settings: unknown }).settings).toMatchObject({ password: { secretRef: 'db-password' } });
  });

  it('shows a field error the server names under that field and keeps the dialog open', async () => {
    const { onClose } = await opened({
      [`POST ${BASE}`]: new Response(JSON.stringify({ error: 'Host is not reachable by name', field: 'f_host' }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    });
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(save());
    await act(async () => {});
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBeTruthy();
  });
});

describe('ConnectionDialog: Test', () => {
  it('tests the unsaved values, shows the result inline and leaves the dialog open', async () => {
    const { calls, onClose } = await opened({ [`POST ${BASE}/test`]: { ok: true, serverVersion: '16.2', latencyMs: 12 } });
    const test = screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement;
    expect(test.disabled).toBe(true);
    type(/^Name/, 'main');
    type(/^Host/, 'db.local');
    type(/^Database/, 'app');
    expect(test.disabled).toBe(false);
    fireEvent.click(test);
    await waitFor(() => expect(screen.getByTestId('test-result').textContent).toContain('The connection works'));
    expect(screen.getByTestId('test-result').textContent).toContain('Server version 16.2');
    expect(screen.getByTestId('test-result').textContent).toContain('12 ms');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(calls.find(c => c.path === `${BASE}/test`)?.body).toEqual({ type: 'postgres', settings: { host: 'db.local', port: 5432, database: 'app', ssl: 'off' } });
  });

  it('shows a failed test, and a failed request, as failures', async () => {
    await opened({ [`POST ${BASE}/test`]: { ok: false, message: 'password authentication failed' } });
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(screen.getByTestId('test-result').textContent).toContain('password authentication failed'));
    cleanup();

    await opened();
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(screen.getByTestId('test-result').textContent).toContain('The test failed'));
  });

  it('says the host answers when the server could only reach it', async () => {
    await opened({ [`POST ${BASE}/test`]: { ok: true, level: 'reachable' } });
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(screen.getByTestId('test-result').textContent).toContain('The host answers'));
  });
});

describe('ConnectionDialog: default', () => {
  const checkbox = () => screen.getByRole('checkbox', { name: 'Default SQL connection' }) as HTMLInputElement;

  it('is ticked and disabled for the first connection of a kind', async () => {
    const { calls } = await opened({ [`POST ${BASE}`]: connection() });
    expect(checkbox().checked).toBe(true);
    expect(checkbox().disabled).toBe(true);
    type(/^Name/, 'main');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true));
    // The server makes it the default by itself
    expect((calls.find(c => c.method === 'POST')?.body as Record<string, unknown>).default).toBeUndefined();
  });

  it('is a free choice once the kind has a default, and is sent when ticked', async () => {
    const { calls } = await opened({
      [`GET ${BASE}/choices`]: [{ name: 'main', type: 'postgres', kind: 'sql', isDefault: true }],
      [`POST ${BASE}`]: connection({ name: 'second' }),
    });
    expect(checkbox().checked).toBe(false);
    expect(checkbox().disabled).toBe(false);
    fireEvent.click(checkbox());
    type(/^Name/, 'second');
    type(/^Host/, 'h');
    type(/^Database/, 'd');
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true));
    expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ default: true });
  });
});

describe('ConnectionDialog: editing', () => {
  it('does not let the name or the type change, and never shows a stored secret', async () => {
    const { api } = fakeApi({ [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [] });
    render(<ConnectionDialog api={api} connection={connection()} onSaved={() => {}} onClose={() => {}} />);
    await screen.findByLabelText(/^Host/);
    expect(field(/^Name/).disabled).toBe(true);
    expect(field(/^Name/).value).toBe('main');
    expect(field(/^Host/).value).toBe('db.local');
    // The type is a heading, not a choice
    expect(screen.getByRole('heading', { name: 'PostgreSQL' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change type' })).toBeNull();
    expect(screen.queryByRole('button', { name: /SQLite/ })).toBeNull();
    // The password is set: dots, no input holding anything
    expect(screen.getByText('••••••••')).toBeTruthy();
    expect(screen.queryByDisplayValue('s3cret')).toBeNull();
    expect(screen.getByRole('dialog').querySelectorAll('input[type=password]')).toHaveLength(0);
  });

  it('saves with the version it read, sends only the secret that changed, and tests with the stored name', async () => {
    const updated = connection({ version: 4 });
    const { api, calls } = fakeApi({
      [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [],
      [`PUT ${BASE}/main`]: updated,
      [`POST ${BASE}/test`]: { ok: true },
    });
    const onSaved = vi.fn();
    render(<ConnectionDialog api={api} connection={connection()} onSaved={onSaved} onClose={() => {}} />);
    await screen.findByLabelText(/^Host/);
    expect(save().disabled).toBe(false);
    type(/^Host/, 'db2.local');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(screen.getByTestId('test-result').textContent).toContain('The connection works'));
    const test = calls.find(c => c.path === `${BASE}/test`)?.body as { name: string; settings: Record<string, unknown> };
    expect(test.name).toBe('main');
    expect(test.settings).not.toHaveProperty('password');
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
    const put = calls.find(c => c.method === 'PUT');
    expect(put?.body).toEqual({ description: 'Main database', settings: { host: 'db2.local', port: 5432, database: 'app', username: 'app', ssl: 'off' }, expectedVersion: 3 });
  });

  it('makes the connection the default after saving when ticked, and says so when it already is', async () => {
    const { api, calls } = fakeApi({
      [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [{ name: 'other', type: 'postgres', kind: 'sql', isDefault: true }],
      [`PUT ${BASE}/main`]: connection(), [`PUT ${BASE}/main/default`]: {},
    });
    render(<ConnectionDialog api={api} connection={connection()} onSaved={() => {}} onClose={() => {}} />);
    await screen.findByLabelText(/^Host/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Default SQL connection' }));
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.path === `${BASE}/main/default`)).toBe(true));
    cleanup();

    render(<ConnectionDialog api={api} connection={connection({ isDefault: true })} onSaved={() => {}} onClose={() => {}} />);
    await screen.findByLabelText(/^Host/);
    const box = screen.getByRole('checkbox', { name: 'Default SQL connection' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
  });

  it('clears a stored connection string when it goes back to separate fields', async () => {
    const stored = connection({ secrets: { password: { isSet: false }, connectionString: { isSet: true } } });
    const { api, calls } = fakeApi({ [`GET ${BASE}/types`]: TYPES, [`GET ${BASE}/choices`]: [], [`PUT ${BASE}/main`]: stored });
    render(<ConnectionDialog api={api} connection={stored} onSaved={() => {}} onClose={() => {}} />);
    await screen.findByRole('button', { name: 'Use the separate fields instead' });
    fireEvent.click(screen.getByRole('button', { name: 'Use the separate fields instead' }));
    fireEvent.click(save());
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect((calls.find(c => c.method === 'PUT')?.body as { settings: unknown }).settings).toMatchObject({ connectionString: null });
  });
});

describe('ConnectionDialog: types', () => {
  it('offers only the types it was given', async () => {
    setup({}, { types: ['sqlite', 'redis'] });
    await screen.findByRole('button', { name: /SQLite/ });
    expect(screen.queryByRole('button', { name: /PostgreSQL/ })).toBeNull();
  });

  it('says so when the types cannot be loaded', async () => {
    const { api } = fakeApi({});
    render(<ConnectionDialog api={api} onSaved={() => {}} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('The connection types could not be loaded.');
  });
});
