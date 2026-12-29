// @vitest-environment jsdom
// A person with `secrets:read` only (the demo server, 2026-12-29: group g6-readers, user g6-reader). What that account really gets:
//   overview, status, folders, list, one secret, versions, activity, access, mounts, backends, environments, folder records: 200;
//   `/choices/users|groups|flows|tokens`: 200 with an empty list (they need other permissions); reveal: 403 `forbidden`;
//   a secret it cannot see: 404 `not_found`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { ACCESS, BASE, ITEMS, OVERVIEW, PASSWORD_PATH, STATUS, callsTo, fullServer, mountVault, serveVault } from './vaultTestSupport';

const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const permissions = ['secrets:read'];
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'g6-reader' }, permissions, hasPermission: (p: string) => permissions.includes(p), reload: () => {} }) };
});
beforeEach(() => { localStorage.clear(); localStorage.setItem('qcli_admin_locale', 'en'); setToken('good-token'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const EMPTY = { items: [], total: 0 };
const reader = (extra: Record<string, () => Response> = {}) => serveVault(fullServer({
  [`GET ${BASE}/status`]: () => json({ ...STATUS, unreadable: 0 }),
  [`GET ${BASE}/overview`]: () => json({ ...OVERVIEW, unreadable: 0 }),
  [`GET ${BASE}`]: () => json({ items: ITEMS.filter(i => i.readable !== false), total: 4 }),
  [`GET ${BASE}/-/mounts`]: () => json(EMPTY),
  [`GET ${BASE}/-/backends`]: () => json([]),
  [`GET /api/v1/qcli/choices/users`]: () => json(EMPTY),
  [`GET /api/v1/qcli/choices/groups`]: () => json(EMPTY),
  [`GET ${PASSWORD_PATH}/-/access`]: () => json(ACCESS),
  ...extra,
}));

describe('A reader (secrets:read only)', () => {
  it('sees the list and a secret with its tabs, and nothing that writes, reveals or administers', async () => {
    reader();
    await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    for (const name of ['Rotate', 'Edit', 'Delete', 'Reveal password', 'Download']) expect(within(panel).queryByRole('button', { name })).toBeNull();
    for (const name of ['New secret', 'New folder', 'Import', 'Export', 'Restore', 'Connect a vault']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryAllByRole('alert').map(a => a.textContent)).toEqual([]);
    for (const tab of ['Versions', 'Activity', 'Access']) {
      fireEvent.click(within(panel).getByRole('tab', { name: tab }));
      await waitFor(() => expect(within(panel).getByRole('tab', { name: tab }).getAttribute('aria-selected')).toBe('true'));
    }
    await within(panel).findByRole('group', { name: 'Check access' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)).toHaveLength(0);
  });

  it('can type the subject of an access check when the server offers no choices (the lists are empty for a reader)', async () => {
    reader({ [`GET /api/v1/qcli/config/choices/users`]: () => json(EMPTY) });
    await mountVault(`/secrets?secret=${encodeURIComponent('prod/db/password')}&tab=access`);
    const check = await screen.findByRole('group', { name: 'Check access' });
    const subject = await within(check).findByLabelText('Subject to check');
    expect(subject.tagName).toBe('INPUT');
    fireEvent.change(subject, { target: { value: 'alice' } });
    expect((within(check).getByRole('button', { name: 'Check' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('is told quietly that a secret it opens by address is not available (404), without an error state or a retry', async () => {
    reader({ [`GET ${BASE}/hidden/x`]: () => json({ error: 'no secret hidden/x', code: 'not_found' }, 404) });
    await mountVault(`/secrets?secret=${encodeURIComponent('hidden/x')}`);
    const panel = await screen.findByRole('complementary', { name: 'hidden/x' });
    expect(await within(panel).findByText('This secret is not available: it was deleted, or you may not read it.')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /retry/i })).toBeNull();
    expect(within(panel).queryByRole('alert')).toBeNull();
  });
});
