// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, FOLDER_ROUTE, PASSWORD_PATH, ACTIVITY, callsTo, calls, mountVault, serveVault } from './vaultTestSupport';

const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions: ['*'], hasPermission: () => true, reload: () => {} }) };
});

beforeEach(() => { localStorage.clear(); localStorage.setItem('qcli_admin_locale', 'en'); setToken('good-token'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('A server with only the first two parts of the vault (no rules, environments, import, export)', () => {
  it('shows the page without any of the new controls, probing each route once', async () => {
    serveVault({ [`GET ${PASSWORD_PATH}/-/activity`]: () => json(ACTIVITY) });
    await mountVault('/secrets?folder=prod');
    for (const name of ['New folder', 'Rename folder', 'Delete folder', 'Folder access rules', 'Import', 'Export', 'Restore']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Environment' })).toBeNull();
    expect(screen.getByRole('button', { name: 'New secret' })).toBeTruthy();
    expect(callsTo('GET', `${BASE}/environments`)).toHaveLength(1);
    expect(callsTo('GET', `${FOLDER_ROUTE}/probe`)).toHaveLength(1);
    expect(callsTo('POST', `${BASE}/import/preview`)).toHaveLength(1);
    expect(callsTo('POST', `${BASE}/restore/preview`)).toHaveLength(1);
    fireEvent.click(screen.getByRole('treeitem', { name: /^prod/ }));
    fireEvent.click(screen.getByRole('treeitem', { name: /^All secrets/ }));
    expect(callsTo('GET', `${BASE}/environments`)).toHaveLength(1);
    expect(callsTo('GET', `${FOLDER_ROUTE}/probe`)).toHaveLength(1);
    expect(calls.filter(c => c.method === 'POST').every(c => c.path.endsWith('/preview'))).toBe(true);
  });

  it('keeps the panel to Value, Versions, Activity and Used by, with the activity working', async () => {
    serveVault({ [`GET ${PASSWORD_PATH}/-/activity`]: () => json(ACTIVITY) });
    await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(await within(panel).findByRole('tab', { name: 'Activity' })).toBeTruthy();
    expect(within(panel).queryByRole('tab', { name: 'Access' })).toBeNull();
    expect(within(panel).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Value', 'Versions', 'Activity', 'Used by']);
    fireEvent.click(within(panel).getByRole('tab', { name: 'Activity' }));
    expect(await within(panel).findByRole('link', { name: 'Plugin mail' })).toBeTruthy();
  });
});
