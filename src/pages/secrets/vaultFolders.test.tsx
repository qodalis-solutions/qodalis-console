// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, FOLDER_RECORD, callsTo, fullServer, mountVault, serveVault } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const CHOICES = {
  [`GET /api/v1/qcli/choices/users`]: () => json([{ value: 'alice', label: 'Alice' }, { value: 'bob', label: 'Bob' }]),
  [`GET /api/v1/qcli/choices/groups`]: () => json([{ value: 'ops', label: 'Operations' }]),
  [`GET /api/v1/qcli/choices/plugins`]: () => json([{ value: 'mail', label: 'Mail' }]),
  [`GET /api/v1/qcli/choices/flows`]: () => json([{ value: 'nightly', label: 'Nightly' }]),
  [`GET /api/v1/qcli/choices/tokens`]: () => json([{ value: 'ci', label: 'CI token' }]),
};
const FOLDER = `${BASE}/folders/prod/db`;
const choose = async (path = 'prod/db') => {
  await mountVault(`/secrets?folder=${encodeURIComponent(path)}`);
  await screen.findByRole('button', { name: 'Rename folder' });
};

describe('Folders: management', () => {
  it('probes the folder records once and offers new, rename, delete and access rules for a chosen folder', async () => {
    serveVault(fullServer());
    await choose();
    for (const name of ['New folder', 'Rename folder', 'Delete folder', 'Folder access rules']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(callsTo('GET', `${BASE}/folders/-/root`)).toHaveLength(1);
  });

  it('is absent on a server without folder records (404): no folder buttons, no further probing', async () => {
    serveVault();
    await mountVault('/secrets?folder=prod');
    expect(callsTo('GET', `${BASE}/folders/-/root`)).toHaveLength(1);
    for (const name of ['New folder', 'Rename folder', 'Delete folder', 'Folder access rules']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('creates a folder: Save stays disabled until the path is valid, then posts it', async () => {
    serveVault(fullServer({ [`POST ${BASE}/folders`]: () => json({ path: 'prod/db/replica' }, 201) }));
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'New folder' });
    const path = within(dialog).getByLabelText(/^Path/) as HTMLInputElement;
    expect(path.value).toBe('prod/db/');
    const save = within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'prod/db//x' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'config:x' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'prod/db/replica' } });
    fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'Read replicas' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('POST', `${BASE}/folders`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/folders`)[0].body).toEqual({ path: 'prod/db/replica', description: 'Read replicas' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New folder' })).toBeNull());
  });

  it('renames a folder: Save is disabled while the path is the same or invalid', async () => {
    serveVault(fullServer({ [`POST ${FOLDER}/-/rename`]: () => json({ path: 'prod/database', moved: 3 }) }));
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Rename folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder prod/db' });
    const path = within(dialog).getByLabelText(/^New path/) as HTMLInputElement;
    const save = within(dialog).getByRole('button', { name: 'Rename' }) as HTMLButtonElement;
    expect(path.value).toBe('prod/db');
    expect(save.disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'prod/a b' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'prod/database' } });
    expect(within(dialog).getByText(/references in settings and connections are rewritten/i)).toBeTruthy();
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('POST', `${FOLDER}/-/rename`)).toHaveLength(1));
    expect(callsTo('POST', `${FOLDER}/-/rename`)[0].body).toEqual({ to: 'prod/database' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes a folder after a confirmation and shows the server\'s refusal when it is not empty', async () => {
    serveVault(fullServer({ [`DELETE ${FOLDER}`]: () => json({ error: 'The folder is not empty', code: 'not_empty' }, 409) }));
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete folder prod/db?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', FOLDER)).toHaveLength(1));
    expect(await screen.findByText('A folder can only be deleted when it is empty.')).toBeTruthy();
  });

  it('hides the writing controls without secrets:write, and deleting and rules without secrets:admin', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serveVault(fullServer());
    await choose();
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rename folder' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete folder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Folder access rules' })).toBeNull();
    cleanup();
    permissions = ['secrets:read'];
    serveVault(fullServer());
    await mountVault('/secrets?folder=prod%2Fdb');
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename folder' })).toBeNull();
  });

  it('does not offer rename or delete for the built-in folders or the root', async () => {
    serveVault(fullServer());
    await mountVault('/secrets');
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rename folder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete folder' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Folder access rules' })).toBeTruthy();
  });
});

describe('Folders: the access rules editor', () => {
  const openRules = async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${FOLDER}`]: () => json({ ...FOLDER_RECORD }) }));
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Folder access rules' }));
    // The dialog is replaced by the editor once the record is loaded: take it after that
    await screen.findByRole('group', { name: 'Rule 1' });
    return screen.getByRole('dialog', { name: 'Access rules: prod/db' });
  };

  it('shows the folder\'s own rules and, greyed, the inherited ones with their origin', async () => {
    const dialog = await openRules();
    await within(dialog).findByRole('group', { name: 'Rule 1' });
    const own = within(dialog).getByRole('group', { name: 'Rule 1' });
    expect(within(own).getByRole('checkbox', { name: 'Use' })).toHaveProperty('checked', true);
    expect(within(own).getByRole('checkbox', { name: 'Read' })).toHaveProperty('checked', true);
    expect(within(own).getByRole('checkbox', { name: 'Reveal' })).toHaveProperty('checked', false);
    const inherited = within(dialog).getByRole('list', { name: 'Inherited rules' });
    expect(within(inherited).getByText('ops')).toBeTruthy();
    expect(within(inherited).getByText('Inherited from folder prod')).toBeTruthy();
    expect(within(inherited).queryByRole('checkbox')).toBeNull();
  });

  it('keeps Save disabled while nothing changed or a rule is incomplete, and saves the rules as chosen', async () => {
    const dialog = await openRules();
    await within(dialog).findByRole('group', { name: 'Rule 1' });
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(save.disabled).toBe(true);
    const row = within(dialog).getByRole('group', { name: 'Rule 2' });
    await chooseOption('Kind of rule 2', 'Group');
    expect(save.disabled).toBe(true);
    await chooseOption('Subject of rule 2', 'Operations');
    expect(save.disabled).toBe(true);
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Write' }));
    expect(save.disabled).toBe(false);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Inherit rules from the folders above' }));
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('PUT', FOLDER)).toHaveLength(1));
    expect(callsTo('PUT', FOLDER)[0].body).toEqual({
      description: 'Databases', inherit: false,
      rules: [{ subject: { kind: 'user', id: 'alice' }, actions: ['use', 'read'] }, { subject: { kind: 'group', id: 'ops' }, actions: ['write'] }],
    });
  });

  it.each([['User', 'users', 'Alice'], ['Group', 'groups', 'Operations'], ['Plugin', 'plugins', 'Mail'], ['Flow', 'flows', 'Nightly'], ['Token', 'tokens', 'CI token']])(
    'picks a %s subject from the server\'s list (%s), never typed', async (kind, provider, label) => {
      const dialog = await openRules();
      await within(dialog).findByRole('group', { name: 'Rule 1' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add rule' }));
      await chooseOption('Kind of rule 2', kind);
      await chooseOption('Subject of rule 2', label);
      await waitFor(() => expect(callsTo('GET', `/api/v1/qcli/choices/${provider}`).length).toBeGreaterThan(0));
    },
  );

  it('removes a rule', async () => {
    const dialog = await openRules();
    await within(dialog).findByRole('group', { name: 'Rule 1' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove rule 1' }));
    expect(within(dialog).queryByRole('group', { name: 'Rule 1' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', FOLDER)[0].body).toMatchObject({ rules: [] }));
  });

  it('shows the server\'s refusal and keeps the dialog open', async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${FOLDER}`]: () => json({ error: 'You cannot lock yourself out' }, 400) }));
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Folder access rules' }));
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: prod/db' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove rule 1' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('You cannot lock yourself out')).toBeTruthy();
    await act(async () => {});
    expect(screen.getByRole('dialog', { name: 'Access rules: prod/db' })).toBeTruthy();
  });
});
