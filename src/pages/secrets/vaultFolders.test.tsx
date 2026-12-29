// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, FOLDER_RECORD, ROOT_RECORD, FOLDER_ROUTE, callsTo, folderAction, folderMenu, folderActionsButton, fullServer, mountVault, param, serveVault } from './vaultTestSupport';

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
const FOLDER = `${FOLDER_ROUTE}/prod/db`;
const CHECK = `${BASE}/-/access/check`;
const choose = async (path = 'prod/db') => {
  await mountVault(`/secrets?folder=${encodeURIComponent(path)}`);
  await screen.findByRole('button', { name: 'Folder actions' });
};

describe('Folders: management', () => {
  it('probes the folder records once and offers new, rename, delete and access rules for a chosen folder', async () => {
    serveVault(fullServer());
    await choose();
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(folderMenu()).toEqual(['Rename folder', 'Delete folder', 'Folder access rules']);
    expect(callsTo('GET', `${FOLDER_ROUTE}/probe`)).toHaveLength(1);
  });

  it.each([
    ['a bare 404', undefined],
    ['the answer of a server with the vault but no folder records (400 invalid_name)', () => json({ error: 'not a valid secret name', code: 'invalid_name' }, 400)],
    ['a 404 that is not about a folder (no such route)', () => json({ error: 'no such route', code: 'not_found' }, 404)],
  ])('is absent on a server without folder records (%s): no folder buttons, no further probing', async (_name, answer) => {
    serveVault(answer ? { [`GET ${FOLDER_ROUTE}/probe`]: answer } : {});
    await mountVault('/secrets?folder=prod');
    expect(callsTo('GET', `${FOLDER_ROUTE}/probe`)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(folderActionsButton()).toBeNull();
  });

  it('creates a folder: Save stays disabled until the path is valid, then posts it', async () => {
    serveVault(fullServer({ [`POST ${FOLDER_ROUTE}`]: () => json({ path: 'prod/db/replica', description: 'Read replicas', rules: [], inherit: true, count: 0, explicit: true }, 201) }));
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
    await waitFor(() => expect(callsTo('POST', FOLDER_ROUTE)).toHaveLength(1));
    expect(callsTo('POST', FOLDER_ROUTE)[0].body).toEqual({ path: 'prod/db/replica', description: 'Read replicas' });
    expect(callsTo('PUT', `${FOLDER_ROUTE}/prod/db/replica`)).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New folder' })).toBeNull());
  });

  it('renames a folder: Save is disabled while the path is the same or invalid', async () => {
    serveVault(fullServer({ [`POST ${FOLDER}/-/rename`]: () => json({ renamed: 3, from: 'prod/db', to: 'prod/database', references: { updated: 2, settings: 1, connections: 1 }, unrewritten: [{ kind: 'flow', name: 'nightly', id: 'f-1' }] }) }));
    await choose();
    await folderAction('Rename folder');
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
    expect(await screen.findByText('Folder renamed to prod/database: 3 secrets moved, 2 references rewritten (1 in settings, 1 in connections).')).toBeTruthy();
    expect(screen.getByText('Not rewritten, change them by hand: flow nightly.')).toBeTruthy();
  });

  it('shows every field the server refused as a message of the dialog when the dialog has no input for it', async () => {
    serveVault(fullServer({ [`POST ${FOLDER}/-/rename`]: () => json({ error: 'invalid request', code: 'invalid', fields: { to: 'is required', stray: 'is not allowed here' } }, 400) }));
    await choose();
    await folderAction('Rename folder');
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder prod/db' });
    fireEvent.change(within(dialog).getByLabelText(/^New path/), { target: { value: 'prod/x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('invalid request');
    expect(alert.textContent).toContain('to: is required');
    expect(alert.textContent).toContain('stray: is not allowed here');
  });

  it('says nothing about references when none were rewritten and none were missed', async () => {
    serveVault(fullServer({ [`POST ${FOLDER}/-/rename`]: () => json({ renamed: 1, from: 'prod/db', to: 'prod/x', references: { updated: 0 }, unrewritten: [] }) }));
    await choose();
    await folderAction('Rename folder');
    const dialog = await screen.findByRole('dialog', { name: 'Rename folder prod/db' });
    fireEvent.change(within(dialog).getByLabelText(/^New path/), { target: { value: 'prod/x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(await screen.findByText('Folder renamed to prod/x: 1 secrets moved, 0 references rewritten.')).toBeTruthy();
    expect(screen.queryByText(/Not rewritten/)).toBeNull();
  });

  it('deletes a folder after a confirmation and shows the server\'s refusal when it is not empty', async () => {
    serveVault(fullServer({ [`DELETE ${FOLDER}`]: () => json({ error: 'the folder prod/db still holds secrets', code: 'not_empty' }, 409) }));
    await choose();
    await folderAction('Delete folder');
    const dialog = await screen.findByRole('dialog', { name: 'Delete folder prod/db?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', FOLDER)).toHaveLength(1));
    expect(await screen.findByText('A folder can only be deleted when it is empty.')).toBeTruthy();
  });

  it('offers Delete only for a folder that has a record: an implied one (just a path of secrets) has nothing to delete', async () => {
    serveVault(fullServer());
    await mountVault('/secrets?folder=staging');
    await screen.findByRole('button', { name: 'Folder actions' });
    expect(folderMenu()).toEqual(['Rename folder', 'Folder access rules']);
  });

  it('hides the writing controls without secrets:write, and rename, delete and rules without secrets:admin (the server\'s routes)', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serveVault(fullServer());
    await mountVault('/secrets?folder=prod%2Fdb');
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(folderMenu()).toEqual([]);
    cleanup();
    permissions = ['secrets:read'];
    serveVault(fullServer());
    await mountVault('/secrets?folder=prod%2Fdb');
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(folderActionsButton()).toBeNull();
  });

  it('does not offer rename or delete for the built-in folders or the root', async () => {
    serveVault(fullServer());
    await mountVault('/secrets');
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    // The root has a record of its own: its rules apply to everything; no rename or delete
    expect(folderMenu()).toEqual(['Folder access rules']);
  });
});

describe('Folders: the access rules editor', () => {
  const openRules = async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${FOLDER}`]: () => json({ ...FOLDER_RECORD }) }));
    await choose();
    await folderAction('Folder access rules');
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
    // The label first, the id as secondary text
    expect(within(inherited).getByText('Operations')).toBeTruthy();
    expect(within(inherited).getByText('ops')).toBeTruthy();
    expect(within(inherited).getByText('Inherited from folder prod')).toBeTruthy();
    expect(within(inherited).queryByRole('checkbox')).toBeNull();
    // The rules above come in the folder's own record (`inherited`): the folders above are not fetched
    expect(callsTo('GET', `${FOLDER_ROUTE}/prod`)).toHaveLength(0);
  });

  it('shows no inherited rules when the folder does not inherit', async () => {
    serveVault(fullServer({ ...CHOICES, [`GET ${FOLDER}`]: () => json({ ...FOLDER_RECORD, inherit: false }) }));
    await choose();
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    expect(screen.queryByRole('list', { name: 'Inherited rules' })).toBeNull();
  });

  it('checks what a subject may do with a secret in the folder', async () => {
    serveVault(fullServer({ ...CHOICES, [`GET ${CHECK}`]: () => json({ name: 'prod/db/example', action: 'use', allowed: true, reason: 'baseline', effective: ['prod/db', 'prod'], subject: { kind: 'user', id: 'alice' } }) }));
    await choose();
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: prod/db' });
    const check = within(dialog).getByRole('group', { name: 'Check access' });
    const name = within(check).getByLabelText('Secret to check') as HTMLInputElement;
    expect(name.value).toBe('prod/db/');
    expect((within(check).getByRole('button', { name: 'Check' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'prod/db/example' } });
    await chooseOption('Subject to check', 'Alice');
    fireEvent.click(within(check).getByRole('button', { name: 'Check' }));
    expect(await within(check).findByText('Allowed')).toBeTruthy();
    expect(param(callsTo('GET', CHECK)[0], 'name')).toBe('prod/db/example');
    expect(param(callsTo('GET', CHECK)[0], 'subject')).toBe('user:alice');
    expect(param(callsTo('GET', CHECK)[0], 'action')).toBe('use');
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
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Inherit rules from the folders above' }));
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

  it('never sends a label back, and falls back to a text field only when the provider is unknown (404 unknown_choice_provider)', async () => {
    serveVault(fullServer({
      ...CHOICES,
      [`GET ${FOLDER}`]: () => json({ ...FOLDER_RECORD, rules: [{ subject: { kind: 'user', id: 'alice', label: 'Alice' }, actions: ['use'] }] }),
      [`GET /api/v1/qcli/choices/plugins`]: () => json({ error: 'no choice provider plugins', code: 'unknown_choice_provider' }, 404),
      [`GET /api/v1/qcli/choices/tokens`]: () => json({ items: [] }),
    }));
    await choose();
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: prod/db' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    await chooseOption('Kind of rule 2', 'Plugin');
    const typed = await within(dialog).findByLabelText('Subject of rule 2');
    expect(typed.tagName).toBe('INPUT');
    fireEvent.change(typed, { target: { value: 'mail' } });
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'Rule 2' })).getByRole('checkbox', { name: 'Use' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', FOLDER)).toHaveLength(1));
    expect(JSON.stringify(callsTo('PUT', FOLDER)[0].body)).not.toContain('label');
  });

  it('an empty list of a known provider (tokens) is no reason for a text field', async () => {
    serveVault(fullServer({ ...CHOICES, [`GET /api/v1/qcli/choices/tokens`]: () => json({ items: [] }) }));
    await choose();
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: prod/db' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    await chooseOption('Kind of rule 2', 'Token');
    await waitFor(() => expect(callsTo('GET', '/api/v1/qcli/choices/tokens').length).toBeGreaterThan(0));
    expect(within(dialog).queryByRole('textbox', { name: 'Subject of rule 2' })).toBeNull();
  });

  it('removes a rule', async () => {
    const dialog = await openRules();
    await within(dialog).findByRole('group', { name: 'Rule 1' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove rule 1' }));
    expect(within(dialog).queryByRole('group', { name: 'Rule 1' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', FOLDER)[0].body).toMatchObject({ rules: [] }));
  });

  it('shows the server\'s refusal and keeps the dialog open', async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${FOLDER}`]: () => json({ error: 'changing the rules of a folder needs secrets:admin or the admin right on it', code: 'forbidden' }, 403) }));
    await choose();
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: prod/db' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove rule 1' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/needs secrets:admin or the admin right on it/)).toBeTruthy();
    await act(async () => {});
    expect(screen.getByRole('dialog', { name: 'Access rules: prod/db' })).toBeTruthy();
  });
});

describe('Folders: the rules of the root ("All secrets")', () => {
  it('opens at /folders/-/root, has no inherit switch and no inherited list, and saves to the same address', async () => {
    serveVault(fullServer({ ...CHOICES, [`PUT ${FOLDER_ROUTE}/-/root`]: () => json({ ...ROOT_RECORD }) }));
    await mountVault('/secrets');
    await folderAction('Folder access rules');
    await screen.findByRole('group', { name: 'Rule 1' });
    const dialog = screen.getByRole('dialog', { name: 'Access rules: All secrets' });
    expect(callsTo('GET', `${FOLDER_ROUTE}/-/root`)).toHaveLength(1);
    expect(within(dialog).queryByRole('switch')).toBeNull();
    expect(within(dialog).queryByRole('list', { name: 'Inherited rules' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove rule 1' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PUT', `${FOLDER_ROUTE}/-/root`)).toHaveLength(1));
    expect(callsTo('PUT', `${FOLDER_ROUTE}/-/root`)[0].body).toEqual({ description: '', rules: [] });
  });
});
