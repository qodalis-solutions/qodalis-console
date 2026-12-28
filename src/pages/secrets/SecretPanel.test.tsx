// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, VERSIONS, callsTo, calls, item, mountVault, serveVault, where } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
const clipboard = { writeText: vi.fn(async () => {}) };

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  clipboard.writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PASSWORD = `${BASE}/prod/db/password`;
const open = async (name = 'prod/db/password') => {
  await mountVault(`/secrets?secret=${encodeURIComponent(name)}`);
  return screen.findByRole('complementary', { name });
};
const fieldRow = (panel: HTMLElement, name: string) => within(panel).getByRole('group', { name });
const fake = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
const revealRoute = (value = 'hunter2-secret') => ({ [`POST ${PASSWORD}/-/reveal`]: () => json({ value }) });

describe('Secret panel: the Value tab', () => {
  it('shows each field of a login on its own row, masked, and loads the secret by its path', async () => {
    serveVault();
    const panel = await open();
    expect(calls.some(c => c.method === 'GET' && c.path === PASSWORD)).toBe(true);
    for (const name of ['username', 'password', 'url']) {
      const row = fieldRow(panel, name);
      expect(within(row).getByText('••••••••')).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Reveal ${name}` })).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Copy ${name}` })).toBeTruthy();
    }
    expect(within(panel).getByText('Main database')).toBeTruthy();
    expect(within(panel).getByRole('tab', { name: 'Value' }).getAttribute('aria-selected')).toBe('true');
    expect(within(panel).getByRole('tab', { name: 'Versions' })).toBeTruthy();
  });

  it('keeps the used-by list reachable in its own tab: settings and connections', async () => {
    serveVault();
    const panel = await open();
    expect(within(panel).queryByText(/mail \/ smtp \/ password/)).toBeNull();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Used by' }));
    expect(within(panel).getByText(/mail \/ smtp \/ password/)).toBeTruthy();
    expect(within(panel).getByText(/main/)).toBeTruthy();
  });

  it('shows a certificate parsed, without revealing anything, and a file with its name, type and size', async () => {
    serveVault();
    let panel = await open('staging/cert');
    expect(within(panel).getByText('CN=staging.example.com')).toBeTruthy();
    expect(within(panel).getByText('CN=Example CA')).toBeTruthy();
    expect(within(panel).getByText('AB:CD:EF')).toBeTruthy();
    expect(within(panel).getByText(/Valid until/)).toBeTruthy();
    expect(calls.some(c => c.path.includes('/-/reveal'))).toBe(false);
    cleanup();
    serveVault();
    panel = await open('logo.png');
    expect(within(panel).getByText('logo.png', { selector: 'dd, span, p' })).toBeTruthy();
    expect(within(panel).getByText('image/png')).toBeTruthy();
    expect(within(panel).getByText('2 KB')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('shows the description, owner, expiry and rotation', async () => {
    serveVault({ [`GET ${PASSWORD}`]: () => json({ ...item({ expiresAt: '2027-03-01T00:00:00Z', rotateEveryDays: 90, onExpiry: 'block', owner: 'payments' }), usedBy: [] }) });
    const panel = await open();
    expect(within(panel).getByText('payments')).toBeTruthy();
    expect(within(panel).getByText(/Every 90 days/)).toBeTruthy();
    expect(within(panel).getByText(/Blocked/)).toBeTruthy();
  });

  it('closing the panel removes the name from the URL', async () => {
    serveVault();
    const panel = await open();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(where()).not.toContain('secret='));
  });
});

describe('Secret panel: reveal', () => {
  it('reveals one field only: the server is asked for that field, the others stay masked', async () => {
    serveVault(revealRoute());
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    expect(await within(panel).findByText('hunter2-secret')).toBeTruthy();
    expect(callsTo('POST', `${PASSWORD}/-/reveal`)[0].body).toEqual({ field: 'password' });
    expect(within(fieldRow(panel, 'username')).getByText('••••••••')).toBeTruthy();
    expect(within(fieldRow(panel, 'password')).getByRole('timer').textContent).toMatch(/30/);
    expect(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Hide password' })).toBeTruthy();
  });

  it('masks the value again after 30 seconds, and says so', async () => {
    serveVault(revealRoute());
    const panel = await open();
    fake();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    await within(panel).findByText('hunter2-secret');
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(within(panel).getByRole('timer').textContent).toMatch(/20/);
    await act(async () => { vi.advanceTimersByTime(19_000); });
    expect(within(panel).getByText('hunter2-secret')).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1_500); });
    expect(within(panel).queryByText('hunter2-secret')).toBeNull();
    expect(within(fieldRow(panel, 'password')).getByText('••••••••')).toBeTruthy();
    expect(within(panel).getByRole('status').textContent).toMatch(/hidden again/i);
    expect(document.body.textContent).not.toContain('hunter2-secret');
  });

  it('hides it at once with Hide', async () => {
    serveVault(revealRoute());
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    await within(panel).findByText('hunter2-secret');
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Hide password' }));
    expect(within(panel).queryByText('hunter2-secret')).toBeNull();
  });

  it('drops the value when the panel closes, and nothing revealed reaches the URL or the storage', async () => {
    serveVault(revealRoute());
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    await within(panel).findByText('hunter2-secret');
    expect(where()).not.toContain('hunter2');
    expect(JSON.stringify({ ...localStorage })).not.toContain('hunter2');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('hunter2');
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'prod/db/password' })).toBeNull());
    expect(document.body.textContent).not.toContain('hunter2-secret');
    // opened again: masked, not remembered
    fireEvent.click(screen.getByRole('button', { name: 'password' }));
    const again = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(within(again).queryByText('hunter2-secret')).toBeNull();
  });

  it('does not keep a revealed value when another secret is opened', async () => {
    serveVault(revealRoute());
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    await within(panel).findByText('hunter2-secret');
    fireEvent.click(screen.getByRole('button', { name: 'api-key' }));
    await screen.findByRole('complementary', { name: 'prod/api-key' });
    expect(document.body.textContent).not.toContain('hunter2-secret');
  });

  it('Copy fetches, copies and never renders the value', async () => {
    serveVault(revealRoute('copy-me-1234'));
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Copy password' }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('copy-me-1234'));
    expect(callsTo('POST', `${PASSWORD}/-/reveal`)[0].body).toEqual({ field: 'password' });
    expect(document.body.textContent).not.toContain('copy-me-1234');
    expect(within(panel).getAllByText('••••••••', { selector: 'span' }).length).toBeGreaterThan(0);
    expect(await within(panel).findByText('Copied password')).toBeTruthy();
    expect(within(panel).getByText('Copied password').closest('[aria-live]')).toBeTruthy();
  });

  it('is absent without secrets:reveal', async () => {
    permissions = ['secrets:read', 'secrets:write'];
    serveVault();
    const panel = await open();
    expect(within(panel).queryByRole('button', { name: /^Reveal/ })).toBeNull();
    expect(within(panel).queryByRole('button', { name: /^Copy/ })).toBeNull();
  });

  it('a text secret has one row, "Value", asked for without a field', async () => {
    serveVault({ [`GET ${BASE}/prod/api-key`]: () => json({ ...item({ name: 'prod/api-key', type: 'text', fields: [] }), usedBy: [] }), [`POST ${BASE}/prod/api-key/-/reveal`]: () => json({ value: 'sk_live_1' }) });
    const panel = await open('prod/api-key');
    fireEvent.click(within(fieldRow(panel, 'Value')).getByRole('button', { name: 'Reveal Value' }));
    expect(await within(panel).findByText('sk_live_1')).toBeTruthy();
    expect(callsTo('POST', `${BASE}/prod/api-key/-/reveal`)[0].body).toEqual({});
  });

  it('Download of a file is a reveal of its content: the bytes are saved, never shown', async () => {
    const created = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    serveVault({ [`POST ${BASE}/logo.png/-/reveal`]: () => json({ value: btoa('PNGDATA') }) });
    const panel = await open('logo.png');
    fireEvent.click(within(panel).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(callsTo('POST', `${BASE}/logo.png/-/reveal`)[0].body).toEqual({ field: 'content' });
    expect(document.body.textContent).not.toContain('UE5HREFUQQ');
  });
});

describe('Secret panel: errors', () => {
  it('a 429 says when to try again', async () => {
    serveVault({ [`POST ${PASSWORD}/-/reveal`]: () => json({ error: 'slow down', code: 'rate_limited', retryAfterSeconds: 42 }, 429) });
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    expect((await within(panel).findByRole('alert')).textContent).toMatch(/42 seconds/);
  });

  it('an unreadable secret explains the key and links to the key panel', async () => {
    serveVault({ [`POST ${PASSWORD}/-/reveal`]: () => json({ error: 'key missing', code: 'unreadable' }, 409) });
    const panel = await open();
    fireEvent.click(within(fieldRow(panel, 'password')).getByRole('button', { name: 'Reveal password' }));
    const alert = await within(panel).findByRole('alert');
    expect(alert.textContent).toMatch(/key/i);
    expect(within(alert).getByRole('link', { name: 'Open the key panel' }).getAttribute('href')).toBe('#secrets-key');
  });

  it('a secret that is not readable shows no Reveal at all', async () => {
    serveVault({ [`GET ${PASSWORD}`]: () => json({ ...item({ readable: false, kid: 'k0' }), usedBy: [] }) });
    const panel = await open();
    expect(within(panel).queryByRole('button', { name: /^Reveal/ })).toBeNull();
    expect(within(panel).getByText(/k0/)).toBeTruthy();
  });
});

describe('Secret panel: the Versions tab', () => {
  const versionsTab = async () => {
    serveVault(revealRoute());
    const panel = await open();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('rotated for the audit');
    return panel;
  };
  const entry = (panel: HTMLElement, v: number) => within(panel).getByRole('listitem', { name: `Version ${v}` });

  it('lists version, who, when, comment, the names of the changed fields and a marker on the current one', async () => {
    const panel = await versionsTab();
    expect(callsTo('GET', `${PASSWORD}/-/versions`)).toHaveLength(1);
    expect(within(entry(panel, 3)).getByText('Current')).toBeTruthy();
    expect(within(entry(panel, 3)).getByText('alice')).toBeTruthy();
    expect(within(entry(panel, 3)).getByText('rotated for the audit')).toBeTruthy();
    expect(within(entry(panel, 3)).getByText('password')).toBeTruthy();
    expect(within(entry(panel, 2)).getByText('url')).toBeTruthy();
    expect(within(entry(panel, 2)).queryByText('Current')).toBeNull();
    expect(where()).toContain('tab=versions');
  });

  it('reveals a field of a version', async () => {
    serveVault({ [`POST ${PASSWORD}/-/versions/2/reveal`]: () => json({ value: 'old-pass-9' }) });
    const panel = await open();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('rotated for the audit');
    fireEvent.click(within(entry(panel, 2)).getByRole('button', { name: 'Reveal password of version 2' }));
    expect(await within(panel).findByText('old-pass-9')).toBeTruthy();
    expect(callsTo('POST', `${PASSWORD}/-/versions/2/reveal`)[0].body).toEqual({ field: 'password' });
    expect(within(entry(panel, 2)).getByRole('timer')).toBeTruthy();
  });

  it('restores after a confirmation that says it makes a new version', async () => {
    serveVault({ [`POST ${PASSWORD}/-/versions/2/restore`]: () => json(item({ version: 4 })) });
    const panel = await open();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('rotated for the audit');
    fireEvent.click(within(entry(panel, 2)).getByRole('button', { name: 'Restore version 2' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/new version/i);
    expect(callsTo('POST', `${PASSWORD}/-/versions/2/restore`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD}/-/versions/2/restore`)).toHaveLength(1));
    await waitFor(() => expect(callsTo('GET', `${PASSWORD}/-/versions`).length).toBe(2));
  });

  it('deletes an old version after a confirmation; the current one cannot be deleted or restored', async () => {
    serveVault({ [`DELETE ${PASSWORD}/-/versions/2`]: () => json({}) });
    const panel = await open();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('rotated for the audit');
    expect(within(entry(panel, 3)).queryByRole('button', { name: /Delete version/ })).toBeNull();
    expect(within(entry(panel, 3)).queryByRole('button', { name: /Restore version/ })).toBeNull();
    fireEvent.click(within(entry(panel, 2)).getByRole('button', { name: 'Delete version 2' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', `${PASSWORD}/-/versions/2`)).toHaveLength(1));
  });

  it('marks a version that cannot be read and offers no Reveal for it', async () => {
    const panel = await versionsTab();
    expect(within(entry(panel, 1)).getByText('Unreadable')).toBeTruthy();
    expect(within(entry(panel, 1)).queryByRole('button', { name: /^Reveal/ })).toBeNull();
    expect(within(entry(panel, 1)).getByRole('button', { name: 'Delete version 1' })).toBeTruthy();
  });

  it('pages the history with the pager in the URL (vpage, vsize)', async () => {
    serveVault({ [`GET ${PASSWORD}/-/versions`]: () => json({ items: VERSIONS, total: 120 }) });
    await mountVault('/secrets?secret=prod%2Fdb%2Fpassword&tab=versions&vpage=2&vsize=50');
    await screen.findByText('rotated for the audit');
    const call = callsTo('GET', `${PASSWORD}/-/versions`)[0];
    expect(new URL(call.path, 'http://x').searchParams.get('page')).toBe('2');
    expect(new URL(call.path, 'http://x').searchParams.get('size')).toBe('50');
  });

  it('without secrets:admin there is no Delete of a version', async () => {
    permissions = ['secrets:read', 'secrets:write', 'secrets:reveal'];
    serveVault();
    const panel = await open();
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await within(panel).findByText('rotated for the audit');
    expect(within(panel).queryByRole('button', { name: /Delete version/ })).toBeNull();
  });
});
