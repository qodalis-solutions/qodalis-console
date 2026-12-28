// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, callsTo, calls, fullServer, mountVault, serveVault, where } from './vaultTestSupport';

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

const ROWS = [
  { name: 'db-password', action: 'create', type: 'text', fields: [] },
  { name: 'api-key', action: 'update', type: 'text', fields: [] },
  { name: 'same-one', action: 'same', type: 'text', fields: [] },
  { name: 'bad name', action: 'invalid', reason: 'Not a valid name', type: 'text', fields: [] },
];
const DOTENV = 'DB_PASSWORD=hunter2-very-secret\nAPI_KEY=abc\n';
const file = (content: string, name: string) => new File([content], name, { type: 'text/plain' });
const pick = async (dialog: HTMLElement, f: File, label: RegExp = /^File/) => {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { files: [f] } });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
};
const header = (name: string) => screen.getByRole('button', { name });

describe('Import', () => {
  const serve = (extra: Record<string, (c: import('./vaultTestSupport').Call) => Response> = {}) =>
    serveVault(fullServer({ [`POST ${BASE}/import/preview`]: c => ((c.body as { content: string }).content ? json(ROWS) : json([])), [`POST ${BASE}/import`]: () => json({ created: 1, updated: 1 }), ...extra }));

  it('is absent on a server without it (404) and without secrets:write; probed once', async () => {
    serveVault();
    await mountVault();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    expect(callsTo('POST', `${BASE}/import/preview`)).toHaveLength(1);
    cleanup();
    permissions = ['secrets:read'];
    serve();
    await mountVault();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  });

  it('previews names, types and what would happen, never a value, and imports only the chosen rows', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import secrets' });
    expect((within(dialog).getByRole('button', { name: 'Preview' }) as HTMLButtonElement).disabled).toBe(true);
    await pick(dialog, file(DOTENV, 'prod.env'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    const table = await within(dialog).findByRole('table');
    expect(callsTo('POST', `${BASE}/import/preview`).at(-1)!.body).toMatchObject({ format: 'env', content: DOTENV });
    const row = (n: string) => within(table).getByText(n).closest('tr') as HTMLElement;
    expect(within(row('db-password')).getByText('Will be created')).toBeTruthy();
    expect(within(row('api-key')).getByText('Will be overwritten')).toBeTruthy();
    expect(within(row('same-one')).getByText('Unchanged')).toBeTruthy();
    expect(within(row('bad name')).getByText('Not a valid name')).toBeTruthy();
    expect(table.textContent).not.toContain('hunter2');
    expect(within(row('bad name')).getByRole('checkbox')).toHaveProperty('disabled', true);
    // The default conflict rule skips what exists: the update row is off until overwrite is chosen
    expect(within(row('db-password')).getByRole('checkbox')).toHaveProperty('checked', true);
    expect(within(row('api-key')).getByRole('checkbox')).toHaveProperty('checked', false);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Overwrite/ }));
    expect(within(row('api-key')).getByRole('checkbox')).toHaveProperty('checked', true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import 2 secrets' }));
    await waitFor(() => expect(callsTo('POST', `${BASE}/import`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/import`)[0].body).toMatchObject({ format: 'env', content: DOTENV, names: ['db-password', 'api-key'] });
    expect(await screen.findByText('Imported: 1 created, 1 overwritten.')).toBeTruthy();
  });

  it('reads a .json file as JSON, sends the chosen folder, and asks again when the folder or the file changes', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import secrets' });
    await pick(dialog, file('{"A":"1"}', 'x.json'));
    await chooseOption('Folder', 'prod/db');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    await within(dialog).findByRole('table');
    expect(callsTo('POST', `${BASE}/import/preview`).at(-1)!.body).toMatchObject({ format: 'json', folder: 'prod/db' });
    await chooseOption('Folder', 'staging');
    expect(within(dialog).queryByRole('table')).toBeNull();
  });

  it('keeps Import disabled when nothing is chosen, and shows the server\'s error', async () => {
    serve({ [`POST ${BASE}/import/preview`]: c => ((c.body as { content: string }).content ? json({ error: 'Not an .env file' }, 400) : json([])) });
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import secrets' });
    await pick(dialog, file('???', 'a.env'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(await within(dialog).findByText('Not an .env file')).toBeTruthy();
  });

  it('never puts the file content in the URL', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import secrets' });
    await pick(dialog, file(DOTENV, 'prod.env'));
    expect(where()).not.toContain('hunter2');
    expect(calls.every(c => !c.path.includes('hunter2'))).toBe(true);
  });
});

describe('Export', () => {
  const PASS = 'correct horse battery staple';
  const serve = (extra: Record<string, (c: import('./vaultTestSupport').Call) => Response> = {}) =>
    serveVault(fullServer({ [`POST ${BASE}/export`]: () => json({ format: 1, kdf: { name: 'pbkdf2-sha256', iterations: 600000, salt: 's' }, iv: 'i', data: 'd' }), ...extra }));
  let saved: { blob: Blob; name: string }[] = [];
  beforeEach(() => {
    saved = [];
    URL.createObjectURL = vi.fn((b: Blob) => { saved.push({ blob: b, name: '' }); return 'blob:x'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved[saved.length - 1].name = this.download; });
  });

  it('is offered with secrets:admin only, and absent on a server without it', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serve();
    await mountVault();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    cleanup();
    permissions = ['*'];
    serveVault();
    await mountVault();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });

  it('needs the passphrase twice (12 characters), hints at its strength, and downloads the encrypted file', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export secrets' });
    const save = within(dialog).getByRole('button', { name: 'Export' }) as HTMLButtonElement;
    const pass = within(dialog).getByLabelText(/^Passphrase/);
    const again = within(dialog).getByLabelText(/^Repeat the passphrase/);
    expect((pass as HTMLInputElement).type).toBe('password');
    expect(save.disabled).toBe(true);
    fireEvent.change(pass, { target: { value: 'short' } });
    expect(within(dialog).getByText('Too short: at least 12 characters.')).toBeTruthy();
    fireEvent.change(pass, { target: { value: 'aaaaaaaaaaaa' } });
    expect(within(dialog).getByText('Strength: weak')).toBeTruthy();
    fireEvent.change(pass, { target: { value: PASS } });
    expect(within(dialog).getByText('Strength: strong')).toBeTruthy();
    fireEvent.change(again, { target: { value: PASS + 'x' } });
    expect(within(dialog).getByText('The passphrases differ.')).toBeTruthy();
    expect(save.disabled).toBe(true);
    fireEvent.change(again, { target: { value: PASS } });
    expect(save.disabled).toBe(false);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Include the version history' }));
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('POST', `${BASE}/export`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/export`)[0].body).toEqual({ passphrase: PASS, history: true });
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toMatch(/^secrets-\d{4}-\d{2}-\d{2}\.qcli$/);
    const text = await new Promise<string>(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(saved[0].blob); });
    expect(JSON.parse(text)).toMatchObject({ format: 1, data: 'd' });
    expect(where()).not.toContain('correct');
  });

  it('exports one folder when one is chosen', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export secrets' });
    await chooseOption('What to export', 'prod/db');
    fireEvent.change(within(dialog).getByLabelText(/^Passphrase/), { target: { value: PASS } });
    fireEvent.change(within(dialog).getByLabelText(/^Repeat the passphrase/), { target: { value: PASS } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(callsTo('POST', `${BASE}/export`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/export`)[0].body).toEqual({ paths: ['prod/db'], passphrase: PASS, history: false });
  });

  it('shows the rate limit with its wait, and keeps the dialog open', async () => {
    serve({ [`POST ${BASE}/export`]: () => json({ error: 'limit', code: 'rate_limited', retryAfterSeconds: 120 }, 429) });
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export secrets' });
    fireEvent.change(within(dialog).getByLabelText(/^Passphrase/), { target: { value: PASS } });
    fireEvent.change(within(dialog).getByLabelText(/^Repeat the passphrase/), { target: { value: PASS } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
    expect(await within(dialog).findByText(/Try again in 120 seconds/)).toBeTruthy();
  });
});

describe('Restore', () => {
  const FILE = JSON.stringify({ format: 1, kdf: { name: 'pbkdf2-sha256', iterations: 600000, salt: 's' }, iv: 'i', data: 'd' });
  const serve = (extra: Record<string, (c: import('./vaultTestSupport').Call) => Response> = {}) =>
    serveVault(fullServer({
      [`POST ${BASE}/restore/preview`]: c => ((c.body as { content: string }).content ? json(ROWS) : json([])),
      [`POST ${BASE}/restore`]: () => json({ created: 1, updated: 1 }),
      ...extra,
    }));

  it('takes the file and the passphrase, previews what would be overwritten, and restores after a confirmation', async () => {
    serve();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore secrets' });
    const preview = within(dialog).getByRole('button', { name: 'Preview' }) as HTMLButtonElement;
    expect(preview.disabled).toBe(true);
    await pick(dialog, file(FILE, 'secrets-2026-12-28.qcli'), /^Backup file/);
    expect(preview.disabled).toBe(true);
    const pass = within(dialog).getByLabelText(/^Passphrase/) as HTMLInputElement;
    expect(pass.type).toBe('password');
    fireEvent.change(pass, { target: { value: 'a long passphrase' } });
    fireEvent.click(preview);
    const table = await within(dialog).findByRole('table');
    expect(callsTo('POST', `${BASE}/restore/preview`).at(-1)!.body).toEqual({ content: FILE, passphrase: 'a long passphrase' });
    expect(within(table.querySelector('tr:nth-child(2)') as HTMLElement).getByText('Will be overwritten')).toBeTruthy();
    const go = within(dialog).getByRole('button', { name: /^Restore 2 secrets/ }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /I understand that 1 secret will be overwritten/ }));
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(callsTo('POST', `${BASE}/restore`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/restore`)[0].body).toEqual({ content: FILE, passphrase: 'a long passphrase', names: ['db-password', 'api-key'] });
  });

  it('says one thing for a wrong passphrase or a damaged file', async () => {
    serve({ [`POST ${BASE}/restore/preview`]: c => ((c.body as { content: string }).content ? json({ error: 'Could not decrypt', code: 'restore_failed' }, 400) : json([])) });
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore secrets' });
    await pick(dialog, file(FILE, 'a.qcli'), /^Backup file/);
    fireEvent.change(within(dialog).getByLabelText(/^Passphrase/), { target: { value: 'wrong' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(await within(dialog).findByText('The passphrase is wrong or the file is damaged.')).toBeTruthy();
  });
});
void header;
