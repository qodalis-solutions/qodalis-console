// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, selectedText } from '@qodalis/console-kit/testing';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, ENVIRONMENTS, ITEMS, PASSWORD_PATH, callsTo, calls, fullServer, item, listCalls, mountVault, param, serveVault, where } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
vi.mock('@qodalis/console-kit', async importOriginal => {
  const original = await importOriginal<typeof import('@qodalis/console-kit')>();
  return { ...original, CodeEditor: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={e => onChange(e.target.value)} /> };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const withEnvs = [{ ...ITEMS[0], environments: ['prod'] }, ...ITEMS.slice(1).map(i => ({ ...i, environments: [] as string[] }))];
const envServer = (extra: Record<string, (c: import('./vaultTestSupport').Call) => Response> = {}) =>
  serveVault(fullServer({ [`GET ${BASE}`]: () => json({ items: withEnvs, total: 5 }), ...extra }));

describe('Environments: the switcher', () => {
  it('shows one when the server knows more than one, with the current one marked, and asks once', async () => {
    envServer();
    await mountVault();
    expect(selectedText('Environment')).toEqual(['prod (current)']);
    expect(callsTo('GET', `${BASE}/environments`)).toHaveLength(1);
  });

  it.each([
    ['a server without the route', undefined],
    ['a server with one environment', { current: 'prod', known: ['prod'] }],
    ['a server with none', { known: [] }],
  ])('is absent for %s', async (_name, answer) => {
    serveVault(fullServer(answer ? { [`GET ${BASE}/environments`]: () => json(answer) } : {}));
    if (!answer) { cleanup(); serveVault(); }
    await mountVault();
    expect(screen.queryByRole('combobox', { name: 'Environment' })).toBeNull();
    expect(screen.queryByText(/fallback/i)).toBeNull();
    expect(listCalls().every(c => param(c, 'env') === null)).toBe(true);
  });

  it('chooses an environment: it goes into the URL and every list request, and the page starts at page one', async () => {
    envServer();
    await mountVault('/secrets?page=2');
    await chooseOption('Environment', 'staging');
    await waitFor(() => expect(where()).toContain('env=staging'));
    expect(where()).not.toContain('page=2');
    await waitFor(() => expect(param(listCalls().at(-1)!, 'env')).toBe('staging'));
  });

  it('marks, per row, where the value comes from and whether it is a fallback', async () => {
    envServer();
    await mountVault('/secrets?env=prod');
    const rows = (await screen.findAllByRole('row')).slice(1);
    const text = (leaf: string) => rows.find(r => within(r).queryByRole('button', { name: leaf }))!.textContent;
    expect(text('password')).toContain('From prod');
    expect(text('api-key')).toContain('Base (fallback)');
    cleanup();
    envServer();
    await mountVault('/secrets?env=staging');
    const again = (await screen.findAllByRole('row')).slice(1);
    expect(again.find(r => within(r).queryByRole('button', { name: 'password' }))!.textContent).toContain('Base (fallback)');
  });
});

describe('Environments: the panel and the wizard', () => {
  it('asks the secret of the chosen environment and says where its value comes from', async () => {
    envServer({ [`GET ${PASSWORD_PATH}`]: () => json({ ...item(), environments: ['prod'], usedBy: [] }) });
    await mountVault(`/secrets?env=staging&secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    expect(await within(panel).findByText('Base (fallback)')).toBeTruthy();
    expect(within(panel).getByText('Value from')).toBeTruthy();
    expect(param(callsTo('GET', PASSWORD_PATH)[0], 'env')).toBe('staging');
  });

  it('reveals the value of the chosen environment', async () => {
    envServer({ [`GET ${PASSWORD_PATH}`]: () => json({ ...item(), environments: ['prod'], usedBy: [] }), [`POST ${PASSWORD_PATH}/-/reveal`]: () => json({ value: 'x-secret' }) });
    await mountVault(`/secrets?env=prod&secret=${encodeURIComponent('prod/db/password')}`);
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Reveal password' }));
    await waitFor(() => expect(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)).toHaveLength(1));
    expect(param(callsTo('POST', `${PASSWORD_PATH}/-/reveal`)[0], 'env')).toBe('prod');
  });

  const create = async (override: boolean) => {
    envServer({ [`PUT ${BASE}/prod/new`]: () => json(item({ name: 'prod/new' }), 201) });
    await mountVault('/secrets?env=staging');
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText(/^Folder$/), { target: { value: 'prod' } });
    if (override) fireEvent.click(screen.getByRole('checkbox', { name: 'Override for this environment (staging)' }));
  };

  it('offers "override for this environment" and writes the value for it only when ticked', async () => {
    await create(true);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(param(calls.find(c => c.method === 'PUT')!, 'env')).toBe('staging');
  });

  it('writes the base value when it is not ticked', async () => {
    await create(false);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(param(calls.find(c => c.method === 'PUT')!, 'env')).toBeNull();
  });

  it('does not offer the override on a server without environments', async () => {
    serveVault();
    await mountVault();
    fireEvent.click(screen.getByRole('button', { name: 'New secret' }));
    await screen.findByRole('dialog', { name: 'New secret' });
    fireEvent.click(screen.getByRole('button', { name: /^Text/ }));
    fireEvent.change(screen.getByLabelText(/^Value/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('checkbox', { name: /Override for this environment/ })).toBeNull();
  });
});
void ENVIRONMENTS;
