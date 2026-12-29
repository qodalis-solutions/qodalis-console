// @vitest-environment jsdom
// Back and Forward move through the vault page: opening or closing a secret, a folder, the view and a panel tab are history entries;
// typing a search, sorting, a filter and a pager replace the entry they are in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import SecretsPage from './SecretsPage';
import { I18nProvider } from '../../i18n';
import { json } from '../../test/fakes';
import { setToken } from '../../api/client';
import { BASE, fullServer, serveVault } from './vaultTestSupport';

const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions: ['*'], hasPermission: () => true, reload: () => {} }) };
});
beforeEach(() => { localStorage.clear(); localStorage.setItem('qcli_admin_locale', 'en'); setToken('good-token'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Browser() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <output data-testid="where">{location.pathname + location.search}</output>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
    </div>
  );
}
const where = () => screen.getByTestId('where').textContent ?? '';
const back = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Back' })); }); };
const forward = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Forward' })); }); };
const PASSWORD = 'prod%2Fdb%2Fpassword';

async function start(path = '/secrets') {
  serveVault(fullServer({
    [`GET ${BASE}/-/backends`]: () => json([{ id: 'hashicorp', title: 'HashiCorp Vault', description: 'KV', capabilities: { write: true, versions: true, list: true }, fields: [] }]),
    [`GET ${BASE}/-/mounts`]: () => json({ items: [], total: 0 }),
  }));
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/secrets" element={<SecretsPage />} /></Routes>
        <Browser />
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
  await screen.findByRole('tree');
}
const folder = (name: RegExp) => fireEvent.click(within(screen.getByRole('tree')).getByRole('treeitem', { name }));

describe('Back and Forward in the vault page', () => {
  it('closing a secret is Back from opening it, and Back again returns to the folder before', async () => {
    await start();
    folder(/^prod/);
    await waitFor(() => expect(where()).toBe('/secrets?folder=prod'));
    fireEvent.click(await screen.findByRole('button', { name: 'api-key' }));
    await waitFor(() => expect(where()).toContain('secret=prod%2Fapi-key'));
    await screen.findByRole('complementary', { name: 'prod/api-key' });

    await back();
    await waitFor(() => expect(where()).toBe('/secrets?folder=prod'));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await back();
    await waitFor(() => expect(where()).toBe('/secrets'));
    await forward();
    await waitFor(() => expect(where()).toBe('/secrets?folder=prod'));
    await forward();
    await waitFor(() => expect(where()).toContain('secret=prod%2Fapi-key'));
    await screen.findByRole('complementary', { name: 'prod/api-key' });
  });

  it('closing the panel is an entry too: Back reopens it', async () => {
    await start(`/secrets?secret=${PASSWORD}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(within(panel).getByRole('button', { name: /^Close/ }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await back();
    await screen.findByRole('complementary', { name: 'prod/db/password' });
  });

  it('a panel tab is an entry: Back goes to the tab before', async () => {
    await start(`/secrets?secret=${PASSWORD}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(within(panel).getByRole('tab', { name: 'Versions' }));
    await waitFor(() => expect(where()).toContain('tab=versions'));
    fireEvent.click(within(panel).getByRole('tab', { name: 'Activity' }));
    await waitFor(() => expect(where()).toContain('tab=activity'));
    await back();
    await waitFor(() => expect(where()).toContain('tab=versions'));
    await back();
    await waitFor(() => expect(where()).toBe(`/secrets?secret=${PASSWORD}`));
    expect(within(await screen.findByRole('complementary')).getByRole('tab', { name: 'Value' }).getAttribute('aria-selected')).toBe('true');
  });

  it('the view (secrets, connected vaults) is an entry', async () => {
    await start();
    fireEvent.click(await screen.findByRole('tab', { name: 'Connected vaults' }));
    await waitFor(() => expect(where()).toBe('/secrets?view=vaults'));
    await back();
    await waitFor(() => expect(where()).toBe('/secrets'));
    await screen.findByRole('tree');
  });

  it('searching, sorting and the filters replace the entry they are in, so Back skips them', async () => {
    await start();
    folder(/^prod/);
    await waitFor(() => expect(where()).toBe('/secrets?folder=prod'));
    fireEvent.click(screen.getByRole('button', { name: /Sort by Name/ }));
    await waitFor(() => expect(where()).toContain('sort=name'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show managed secrets' }));
    await waitFor(() => expect(where()).toContain('managed=1'));
    await back();
    // one Back leaves the folder entry (with its sort and filter), it does not undo them one by one
    await waitFor(() => expect(where()).toBe('/secrets'));
  });
});
