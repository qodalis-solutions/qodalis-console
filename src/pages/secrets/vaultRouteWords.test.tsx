// @vitest-environment jsdom
// The words of the routes of the API are no name: the server refuses them (cli-server-node 5f04c637, reservedFirstSegments), so the page says so before asking.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, calls, folderAction, fullServer, mountVault, serveVault } from './vaultTestSupport';

const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions: ['*'], hasPermission: () => true, reload: () => {} }) };
});
vi.mock('@qodalis/console-kit', async importOriginal => {
  const original = await importOriginal<typeof import('@qodalis/console-kit')>();
  return { ...original, CodeEditor: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={e => onChange(e.target.value)} /> };
});
beforeEach(() => { localStorage.clear(); localStorage.setItem('qcli_admin_locale', 'en'); setToken('good-token'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const REFUSAL = (word: string) => `${word} is the name of a part of the address: choose another name`;
const BACKEND = {
  id: 'hashicorp', title: 'HashiCorp Vault', description: 'KV', capabilities: { write: true, versions: true, list: true },
  fields: [{ key: 'address', label: 'Address', description: 'The Vault server', type: 'string', default: '', validation: { required: true, max: 500 }, endpoint: true }],
};

describe('A new secret', () => {
  const start = async () => {
    serveVault(fullServer());
    await mountVault();
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  };
  const create = () => screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;

  it('cannot be called by a word of a route at the top level, whatever its case', async () => {
    await start();
    const name = screen.getByLabelText(/^Name/);
    for (const word of ['folders', 'Overview', 'STATUS', 'Import']) {
      fireEvent.change(name, { target: { value: word } });
      fireEvent.blur(name);
      expect(await screen.findByText(REFUSAL(word))).toBeTruthy();
      expect(create().disabled).toBe(true);
    }
  });

  it('may be called `import` in a folder, but not start with a word through its folder', async () => {
    await start();
    fireEvent.change(screen.getByLabelText(/^Folder$/), { target: { value: 'prod' } });
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'import' } });
    expect(screen.queryByText(REFUSAL('import'))).toBeNull();
    expect(create().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Folder$/), { target: { value: 'Export/db' } });
    fireEvent.blur(screen.getByLabelText(/^Folder$/));
    expect(await screen.findByText(REFUSAL('Export'))).toBeTruthy();
    expect(create().disabled).toBe(true);
  });
});

describe('A folder', () => {
  it('is not created or renamed to a path that starts with a word of a route', async () => {
    serveVault(fullServer());
    await mountVault('/secrets?folder=prod%2Fdb');
    fireEvent.click(await screen.findByRole('button', { name: 'New folder' }));
    let dialog = await screen.findByRole('dialog', { name: 'New folder' });
    let path = within(dialog).getByLabelText(/^Path/);
    fireEvent.change(path, { target: { value: 'Generate/x' } });
    fireEvent.blur(path);
    expect(await within(dialog).findByText(REFUSAL('Generate'))).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(path, { target: { value: 'status' } });
    expect(within(dialog).queryByText(REFUSAL('status'))).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await folderAction('Rename folder');
    dialog = await screen.findByRole('dialog', { name: 'Rename folder prod/db' });
    path = within(dialog).getByLabelText(/^New path/);
    fireEvent.change(path, { target: { value: 'overview' } });
    fireEvent.blur(path);
    expect(await within(dialog).findByText(REFUSAL('overview'))).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Rename' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some(c => c.method === 'POST' && c.path.includes('/rename'))).toBe(false);
  });
});

describe('A connected vault', () => {
  it('is not mounted on a path that starts with a word of a route', async () => {
    serveVault(fullServer({ [`GET ${BASE}/-/backends`]: () => json([BACKEND]), [`GET ${BASE}/-/mounts`]: () => json({ items: [], total: 0 }) }));
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect a vault' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect a vault' });
    const card = within(dialog).queryByRole('button', { name: /^HashiCorp Vault/ });
    if (card) fireEvent.click(card);
    const path = await within(dialog).findByLabelText(/^Folder path/);
    fireEvent.change(path, { target: { value: 'Restore' } });
    fireEvent.blur(path);
    expect(await within(dialog).findByText(REFUSAL('Restore'))).toBeTruthy();
  });
});

describe('An import as one secret', () => {
  it('is not named by a word of a route', async () => {
    serveVault(fullServer());
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import secrets' });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Import as one key-value secret' }));
    const name = within(dialog).getByLabelText(/^Secret name/);
    fireEvent.change(name, { target: { value: 'generate' } });
    fireEvent.blur(name);
    expect(await within(dialog).findByText(REFUSAL('generate'))).toBeTruthy();
  });
});
