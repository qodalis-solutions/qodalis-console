// @vitest-environment jsdom
// Each action is offered to those the route behind it lets through (cli-server-node 5f04c637, secrets-controller.ts):
//   read: lists, the secret, versions, activity, access, mounts (GET)        write: PUT/DELETE a secret, rotate, restore a version, a new folder, import
//   admin: folder rename, delete a version, export, restore a file, mounts (POST/PUT/DELETE, test, refresh), migrate, rekey
//   write AND admin: delete a folder, set the rules of a folder or a secret (a write that needs the admin right on it)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { ACCESS, PASSWORD_PATH, folderMenu, fullServer, mountVault, serveVault } from './vaultTestSupport';

let permissions: string[] = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
beforeEach(() => { permissions = ['*']; localStorage.clear(); localStorage.setItem('qcli_admin_locale', 'en'); setToken('good-token'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const READ = 'secrets:read';
const WRITE = 'secrets:write';
const ADMIN = 'secrets:admin';
const REVEAL = 'secrets:reveal';
const withAccess = () => serveVault(fullServer({ [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS), [`GET ${PASSWORD_PATH}/-/versions`]: () => json({ items: [
  { version: 3, createdAt: '2026-12-27T10:00:00Z', current: true, fields: ['password'], changedFields: [], readable: true },
  { version: 2, createdAt: '2026-12-10T10:00:00Z', current: false, fields: ['password'], changedFields: [], readable: true },
], total: 2 }) }));

describe('The folder actions', () => {
  const choose = async () => {
    withAccess();
    await mountVault('/secrets?folder=prod%2Fdb');
    await screen.findByRole('button', { name: 'Folder actions' }).catch(() => undefined);
  };

  it.each([
    ['everything', ['*'], ['Rename folder', 'Delete folder', 'Folder access rules']],
    ['read and write (rename is secrets:admin, the rules need the admin right)', [READ, WRITE], []],
    ['read and admin (deleting a folder and its rules are writes)', [READ, ADMIN], ['Rename folder']],
    ['read only', [READ], []],
  ])('with %s', async (_label, held, entries) => {
    permissions = held;
    await choose();
    expect(folderMenu()).toEqual(entries);
  });

  it('offers a new folder to those who write, and the import; export, restore and connect only to administrators', async () => {
    permissions = [READ, WRITE];
    withAccess();
    await mountVault();
    expect(screen.getByRole('button', { name: 'New folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });
});

describe('The secret panel', () => {
  const open = async (tab?: string) => {
    withAccess();
    await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}${tab ? `&tab=${tab}` : ''}`);
    return screen.findByRole('complementary', { name: 'prod/db/password' });
  };

  it('read, write and reveal: rotate, edit and delete; restore a version but not delete one; the rules are read-only', async () => {
    permissions = [READ, WRITE, REVEAL];
    const panel = await open('versions');
    expect(await within(panel).findByRole('button', { name: 'Restore version 2' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Delete version 2' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Rotate' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Edit' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Access' }));
    await within(panel).findByRole('group', { name: 'Rule 1' }).catch(() => undefined);
    expect(within(panel).queryByRole('button', { name: 'Save rules' })).toBeNull();
  });

  it('read and admin without write: delete a version, nothing that writes the secret, no rule editor', async () => {
    permissions = [READ, ADMIN];
    const panel = await open('versions');
    expect(await within(panel).findByRole('button', { name: 'Delete version 2' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Restore version 2' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Rotate' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Edit' })).toBeNull();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Access' }));
    await screen.findByText('Inherited rules');
    expect(within(panel).queryByRole('button', { name: 'Save rules' })).toBeNull();
  });

  it('write and admin: the rule editor, and the rules of a folder from the panel', async () => {
    permissions = [READ, WRITE, ADMIN];
    const panel = await open('access');
    expect(await within(panel).findByRole('button', { name: 'Save rules' })).toBeTruthy();
  });
});
