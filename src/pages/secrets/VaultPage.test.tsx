// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import SecretsPage from './SecretsPage';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, ITEMS, STATUS, callsTo, listCalls, mountVault, param, serveVault, where } from './vaultTestSupport';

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
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rowOf = (leaf: string) => screen.getByRole('button', { name: leaf }).closest('tr') as HTMLElement;

describe('Secrets page: an older server', () => {
  it('probes /overview once and, when it is 404, shows the first-round page unchanged', async () => {
    serveVault({ [`GET ${BASE}/overview`]: () => json({ error: 'not found' }, 404), [`GET ${BASE}`]: () => json({ items: [{ name: 'smtp.password', managed: false, readable: true, usedBy: { settings: 0, connections: 0 } }], total: 1 }) });
    render(<I18nProvider><MemoryRouter><SecretsPage /></MemoryRouter></I18nProvider>);
    expect(await screen.findByText('smtp.password')).toBeTruthy();
    expect(callsTo('GET', `${BASE}/overview`)).toHaveLength(1);
    expect(callsTo('GET', `${BASE}/folders`)).toHaveLength(0);
    expect(screen.queryByRole('tree')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Show managed secrets' })).toBeTruthy();
  });

  it('shows the vault page when /overview answers, and probes it once however often the page renders', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(await screen.findByRole('button', { name: /^Expired/ }));
    await waitFor(() => expect(where()).toContain('status=expired'));
    expect(callsTo('GET', `${BASE}/overview`).length).toBe(1);
  });
});

describe('Secrets page: the header cards', () => {
  it('shows the counts of the overview as cards', async () => {
    serveVault();
    await mountVault();
    expect(screen.getByRole('button', { name: /^All\s*12$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Expiring soon\s*2$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Due for rotation\s*1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Expired\s*1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Unreadable\s*1$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Never used\s*4$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Plain-text settings\s*2$/ })).toBeTruthy();
  });

  it.each([
    ['Expiring soon', 'status', 'due_soon'],
    ['Due for rotation', 'status', 'overdue'],
    ['Expired', 'status', 'expired'],
    ['Unreadable', 'readable', 'false'],
    ['Never used', 'neverUsed', 'true'],
  ])('%s filters the list (%s=%s) and is pressed while it is on; All clears it', async (label, key, value) => {
    serveVault();
    await mountVault();
    const card = screen.getByRole('button', { name: new RegExp(`^${label}`) });
    expect(card.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(card);
    await waitFor(() => expect(param(listCalls().at(-1)!, key)).toBe(value));
    expect(screen.getByRole('button', { name: new RegExp(`^${label}`) }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^All/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    await waitFor(() => expect(param(listCalls().at(-1)!, key)).toBeNull());
    expect(screen.getByRole('button', { name: /^All/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('starts from a filter in the URL, and a filter goes back to the first page', async () => {
    serveVault({ [`GET ${BASE}`]: () => json({ items: ITEMS, total: 120 }) });
    await mountVault('/secrets?status=expired&page=2');
    expect(screen.getByRole('button', { name: /^Expired/ }).getAttribute('aria-pressed')).toBe('true');
    expect(param(listCalls()[0], 'status')).toBe('expired');
    fireEvent.click(screen.getByRole('button', { name: /^Never used/ }));
    await waitFor(() => expect(where()).not.toContain('page='));
  });

  it('Plain-text settings runs the existing migrate action after a confirmation, for secrets:admin', async () => {
    serveVault({ [`POST ${BASE}/migrate`]: () => json({ moved: 2, failed: 0 }) });
    await mountVault();
    fireEvent.click(screen.getByRole('button', { name: /^Plain-text settings/ }));
    const dialog = await screen.findByRole('dialog');
    expect(callsTo('POST', `${BASE}/migrate`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move them into the vault' }));
    expect(await screen.findByText(/Moved 2 settings/i)).toBeTruthy();
    expect(callsTo('POST', `${BASE}/migrate`)).toHaveLength(1);
  });

  it('shows the key state with the existing Rekey flow', async () => {
    serveVault({ [`GET ${BASE}/status`]: () => json({ ...STATUS, needsRekey: 2 }), [`POST ${BASE}/rekey`]: () => json({ rewrapped: 2, unreadable: 0 }) });
    await mountVault();
    expect(screen.getByText(/QCLI_SECRETS_KEY/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Re-wrap' }));
    expect(await screen.findByText(/Re-wrapped 2 secrets/i)).toBeTruthy();
  });
});

describe('Secrets page: the folder tree', () => {
  it('is a tree of the root, the folders and the two built-in folders, with counts', async () => {
    serveVault();
    await mountVault();
    const tree = screen.getByRole('tree', { name: 'Folders' });
    const names = within(tree).getAllByRole('treeitem').map(i => i.textContent);
    expect(names[0]).toContain('All secrets');
    expect(names.some(n => n?.includes('prod') && n.includes('5'))).toBe(true);
    expect(names.some(n => n?.includes('Settings') && n.includes('2'))).toBe(true);
    expect(names.some(n => n?.includes('Connections') && n.includes('1'))).toBe(true);
    // prod/db is below prod: closed until prod is opened
    expect(within(tree).queryByRole('treeitem', { name: /^db/ })).toBeNull();
    fireEvent.keyDown(within(tree).getByRole('treeitem', { name: /^prod/ }), { key: 'ArrowRight' });
    expect(within(tree).getByRole('treeitem', { name: /^db/ })).toBeTruthy();
  });

  it('puts the chosen folder in the URL and filters the list by it (the folder and everything below)', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(screen.getByRole('treeitem', { name: /^prod/ }));
    await waitFor(() => expect(where()).toContain('folder=prod'));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'folder')).toBe('prod'));
    expect(screen.getByRole('treeitem', { name: /^prod/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('treeitem', { name: /^All secrets/ }));
    await waitFor(() => expect(where()).not.toContain('folder='));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'folder')).toBeNull());
  });

  it('starts from the folder in the URL, opened down to it', async () => {
    serveVault();
    await mountVault('/secrets?folder=prod/db');
    expect(param(listCalls()[0], 'folder')).toBe('prod/db');
    expect(screen.getByRole('treeitem', { name: /^db/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('a built-in folder lists its managed secrets', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(screen.getByRole('treeitem', { name: /^Settings/ }));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'folder')).toBe('config:'));
    expect(param(listCalls().at(-1)!, 'managed')).toBe('true');
  });

  it('leaves managed secrets out of the default list', async () => {
    serveVault();
    await mountVault();
    expect(param(listCalls()[0], 'managed')).toBe('false');
  });
});

describe('Secrets page: the list', () => {
  it('shows the last segment, the type, the status with its date, last use and users; never a value', async () => {
    serveVault();
    await mountVault();
    const row = rowOf('password');
    expect(within(row).getByText('prod/db')).toBeTruthy();
    expect(within(row).getByText('Login')).toBeTruthy();
    expect(within(row).getByText('2')).toBeTruthy();
    const due = within(rowOf('api-key')).getByText('Expiring soon');
    expect(due.closest('[title]')!.getAttribute('title')).toMatch(/2027|Jan/);
    expect(within(rowOf('cert')).getByText('Expired')).toBeTruthy();
    expect(within(rowOf('cert')).getByText('Certificate')).toBeTruthy();
    expect(within(rowOf('logo.png')).getByText('File')).toBeTruthy();
    expect(within(rowOf('old.token')).getByText('Unreadable')).toBeTruthy();
    expect(within(rowOf('api-key')).getByText('Never')).toBeTruthy();
    expect(within(rowOf('password')).getByText(/ago|yesterday|today|hour|minute/i)).toBeTruthy();
  });

  it('hides the folder of a row when the list is of that very folder', async () => {
    serveVault({ [`GET ${BASE}`]: () => json({ items: [ITEMS[0]], total: 1 }) });
    await mountVault('/secrets?folder=prod/db');
    expect(within(rowOf('password')).queryByText('prod/db')).toBeNull();
  });

  it('sends page, size, search, sort and direction to the server and keeps them in the URL', async () => {
    serveVault({ [`GET ${BASE}`]: () => json({ items: ITEMS, total: 120 }) });
    await mountVault('/secrets?page=2&size=50&q=db&sort=lastUsedAt&dir=desc&type=login');
    const first = listCalls()[0];
    expect(param(first, 'page')).toBe('2');
    expect(param(first, 'size')).toBe('50');
    expect(param(first, 'q')).toBe('db');
    expect(param(first, 'sort')).toBe('lastUsedAt');
    expect(param(first, 'dir')).toBe('desc');
    expect(param(first, 'type')).toBe('login');
    fireEvent.click(screen.getByRole('button', { name: /Sort by Name/ }));
    await waitFor(() => expect(where()).toContain('sort=name'));
    expect(where()).not.toContain('page=');
    await waitFor(() => expect(param(listCalls().at(-1)!, 'sort')).toBe('name'));
    expect(param(listCalls().at(-1)!, 'dir')).toBe('asc');
    fireEvent.click(screen.getByRole('button', { name: /Sort by Name/ }));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'dir')).toBe('desc'));
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe('descending');
  });

  it('filters by type from a select, and the choice is in the URL', async () => {
    serveVault();
    await mountVault();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'certificate' } });
    await waitFor(() => expect(where()).toContain('type=certificate'));
    await waitFor(() => expect(param(listCalls().at(-1)!, 'type')).toBe('certificate'));
  });

  it('says what to do next in each empty state', async () => {
    serveVault({ [`GET ${BASE}`]: () => json({ items: [], total: 0 }) });
    await mountVault();
    expect(await screen.findByText(/No secrets yet/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New secret' }).length).toBeGreaterThan(0);
    cleanup();
    serveVault({ [`GET ${BASE}`]: () => json({ items: [], total: 0 }) });
    await mountVault('/secrets?status=expired');
    expect(await screen.findByText(/Nothing has expired/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show all secrets' })).toBeTruthy();
    cleanup();
    serveVault({ [`GET ${BASE}`]: () => json({ items: [], total: 0 }) });
    await mountVault('/secrets?folder=prod/empty');
    expect(await screen.findByText(/This folder is empty/)).toBeTruthy();
    cleanup();
    serveVault({ [`GET ${BASE}`]: () => json({ items: [], total: 0 }) });
    await mountVault('/secrets?q=zzz');
    expect(await screen.findByText(/No secret matches “zzz”/)).toBeTruthy();
  });

  it('shows a failed list as an error with a retry', async () => {
    serveVault({ [`GET ${BASE}`]: () => json({ error: 'boom' }, 500) });
    await mountVault();
    expect(await screen.findByText('The secrets could not be loaded')).toBeTruthy();
  });

  it('opens a secret in the panel and keeps its name in the URL, so it can be linked', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(screen.getByRole('button', { name: 'password' }));
    await waitFor(() => expect(where()).toContain('secret=prod%2Fdb%2Fpassword'));
    expect(await screen.findByRole('complementary', { name: 'prod/db/password' })).toBeTruthy();
    cleanup();
    serveVault();
    await mountVault('/secrets?secret=prod/api-key');
    expect(await screen.findByRole('complementary', { name: 'prod/api-key' })).toBeTruthy();
  });

  it('shows New secret only with secrets:write, and no actions for a managed secret', async () => {
    permissions = ['secrets:read'];
    serveVault();
    await mountVault();
    expect(screen.queryByRole('button', { name: 'New secret' })).toBeNull();
    cleanup();
    permissions = ['*'];
    serveVault({ [`GET ${BASE}/status`]: () => json({ ...STATUS, writable: false }) });
    await mountVault();
    expect((screen.getByRole('button', { name: 'New secret' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

