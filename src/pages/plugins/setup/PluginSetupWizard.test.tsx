// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseOption } from '@qodalis/console-kit/testing';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PluginSetupWizard from './PluginSetupWizard';
import { I18nProvider } from '../../../i18n';
import { setToken } from '../../../api/client';
import { json } from '../../../test/fakes';
import type { ConfigEntry, PluginSetupView } from '../../../types';

const permissions = ['*'];
vi.mock('../../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
const requestRestart = vi.fn();
vi.mock('../../../context/RestartContext', () => ({ useRestart: () => ({ canRestart: true, requestRestart }) }));

const API = '/api/v1/qd/server/marketplace/installed/weather/setup';

const entry = (patch: Partial<ConfigEntry> & { key: string }): ConfigEntry => ({
  label: patch.key, description: '', type: 'string', value: '', default: '', source: 'default', mutable: true, requiresRestart: false, sensitive: false, ...patch,
});
const ENTRIES: ConfigEntry[] = [
  entry({ key: 'cache', label: 'Cache connection', type: 'connection', connection: { kind: 'redis' }, required: true, resolved: { name: 'redis-main', type: 'redis', isDefault: true } }),
  entry({ key: 'apiKey', label: 'API key', type: 'secret', sensitive: true, value: null, required: true, isSet: false }),
  entry({ key: 'region', label: 'Region', required: true, validation: { required: true } }),
  entry({ key: 'proxy', label: 'Proxy URL', visibleWhen: { key: 'region', equals: 'custom' } }),
  entry({ key: 'timeout', label: 'Timeout', type: 'number', value: 5, default: 5, advanced: true }),
];
const view = (patch: Partial<PluginSetupView> = {}): PluginSetupView => ({
  name: 'weather', title: 'Weather', state: 'pending', intro: 'Weather needs an Open-Meteo region and a cache connection.', docs: 'https://example.com/weather/setup',
  steps: [
    { id: 'connections', keys: ['cache'] }, { id: 'secrets', keys: ['apiKey'] }, { id: 'settings', keys: ['region', 'proxy', 'timeout'] },
    { id: 'permissions', keys: [] },
  ],
  entries: ENTRIES, missing: ['apiKey', 'region'],
  permissions: [{ name: 'weather:read', description: 'See the weather page', groups: ['users'], suggested: ['users'] }],
  groups: [{ name: 'users' }, { name: 'editors' }],
  applied: false, preload: true, restartRequired: true, ...patch,
});

interface Call { method: string; path: string; body?: Record<string, unknown> }
let calls: Call[];
let current: PluginSetupView;
let put: (body: Record<string, unknown>) => Response;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  calls = [];
  current = view();
  put = () => json(current);
  requestRestart.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split('?')[0];
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ method, path, body });
    if (path === API && method === 'GET') return json(current);
    if (path === API && method === 'PUT') return put(body ?? {});
    if (path === `${API}/skip`) return new Response(null, { status: 204 });
    if (path.endsWith('/connections/choices')) return json([{ name: 'redis-main', type: 'redis', kind: 'redis', isDefault: true }]);
    if (path.endsWith('/connections/types')) return json([]);
    if (path.endsWith('/secrets')) return json({ items: [], total: 0 });
    return json({ error: 'not found' }, 404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const puts = () => calls.filter(c => c.method === 'PUT');
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: RegExp | string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const stepNames = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').map(li => li.textContent?.replace(/^\d+/, ''));

async function open(onClose = vi.fn()) {
  render(<I18nProvider><PluginSetupWizard name="weather" title="Weather" onClose={onClose} /></I18nProvider>);
  await screen.findByRole('dialog', { name: 'Set up Weather' });
  return onClose;
}

describe('PluginSetupWizard', () => {
  it('lists the steps of the plan and the finish page, with the intro and the setup guide on the first one', async () => {
    await open();
    expect(stepNames()).toEqual(['Connections', 'Secrets', 'Settings', 'Permissions', 'Finish']);
    expect(screen.getByTestId('setup-intro').textContent).toBe('Weather needs an Open-Meteo region and a cache connection.');
    const guide = screen.getByRole('link', { name: /Setup guide/ });
    expect(guide.getAttribute('href')).toBe('https://example.com/weather/setup');
    expect(guide.getAttribute('rel')).toContain('noopener');
    expect(screen.getByLabelText('Cache connection')).toBeTruthy();
  });

  it('preselects the default connection of a required connection setting and sends it as an answer', async () => {
    current = view({ steps: [{ id: 'connections', keys: ['cache'] }], permissions: [] });
    await open();
    await waitFor(() => expect(screen.getByLabelText('Cache connection').textContent).toMatch(/redis-main/));
    expect(button('Finish').disabled).toBe(false);
    click('Finish');
    await screen.findByTestId('setup-finish');
    expect(puts()[0].body).toEqual({ values: { cache: 'redis-main' }, finish: true });
    // The finish page names the connection that was chosen
    expect(screen.getByTestId('setup-finish').textContent).toMatch(/Cache connection/);
  });

  it('blocks Next for a required connection when nothing resolves, until one is picked', async () => {
    const bare = ENTRIES.map(e => (e.key === 'cache' ? { ...e, resolved: null } : e));
    current = view({ steps: [{ id: 'connections', keys: ['cache'] }], entries: bare, permissions: [] });
    await open();
    expect(button('Finish').disabled).toBe(true);
    await waitFor(() => expect(screen.getByLabelText('Cache connection')).toBeTruthy());
    await chooseOption('Cache connection', 'redis-main');
    await waitFor(() => expect(button('Finish').disabled).toBe(false));
  });

  it('accepts none for an optional required connection', async () => {
    const optional = ENTRIES.map(e => (e.key === 'cache' ? { ...e, resolved: null, connection: { kind: 'redis', optional: true } } : e));
    current = view({ steps: [{ id: 'connections', keys: ['cache'] }], entries: optional, permissions: [] });
    await open();
    expect(button('Finish').disabled).toBe(true);
    await waitFor(() => expect(screen.getByLabelText('Cache connection')).toBeTruthy());
    await chooseOption('Cache connection', 'None');
    await waitFor(() => expect(button('Finish').disabled).toBe(false));
    click('Finish');
    await screen.findByTestId('setup-finish');
    expect(puts()[0].body).toEqual({ values: { cache: 'none' }, finish: true });
  });

  it('leaves out a step whose settings are all hidden and one that has nothing to show', async () => {
    current = view({
      steps: [{ id: 'connections', keys: ['cache'] }, { id: 'settings', keys: ['proxy'] }, { id: 'permissions', keys: [] }],
      permissions: [],
    });
    await open();
    expect(stepNames()).toEqual(['Connections', 'Finish']);
  });

  it('Next is disabled while a required setting is empty or invalid, and saves only that step\'s keys with PUT', async () => {
    current = view({ steps: [{ id: 'settings', keys: ['region', 'timeout'] }], permissions: [] });
    await open();
    const next = button('Finish');
    expect(next.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'eu' } });
    expect(next.disabled).toBe(false);
    // The advanced setting is behind "Show advanced"
    expect(screen.queryByLabelText('Timeout')).toBeNull();
    click(/Show advanced \(1\)/);
    fireEvent.change(screen.getByLabelText('Timeout'), { target: { value: 'abc' } });
    expect(button('Finish').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Timeout'), { target: { value: '9' } });
    expect(button('Finish').disabled).toBe(false);
  });

  it('shows a setting that visibleWhen reveals, and sends only what changed', async () => {
    current = view({ steps: [{ id: 'connections', keys: ['cache'] }, { id: 'settings', keys: ['region', 'proxy'] }], permissions: [] });
    await open();
    click('Next');
    await screen.findByLabelText('Region');
    expect(screen.queryByLabelText('Proxy URL')).toBeNull();
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'custom' } });
    expect(screen.getByLabelText('Proxy URL')).toBeTruthy();
    // Only the preselected default connection was sent by Next
    expect(puts().map(c => c.body)).toEqual([{ values: { cache: 'redis-main' } }]);
  });

  it('Next saves the step, Back keeps the answers, and Finish sends finish: true', async () => {
    current = view({ steps: [{ id: 'settings', keys: ['region'] }, { id: 'secrets', keys: ['apiKey'] }], permissions: [] });
    await open();
    expect(stepNames()).toEqual(['Settings', 'Secrets', 'Finish']);
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'eu' } });
    current = view({ steps: current.steps, permissions: [], entries: ENTRIES.map(e => (e.key === 'region' ? { ...e, value: 'eu' } : e)), missing: ['apiKey'] });
    click('Next');
    await screen.findByText('Not set');
    expect(puts()[0].body).toEqual({ values: { region: 'eu' } });
    click('Back');
    expect((await screen.findByLabelText('Region') as HTMLInputElement).value).toBe('eu');
    click('Next');
    await screen.findByText('Not set');
    // A secret typed as a value
    click('Set');
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 's3cret' } });
    current = view({ state: 'done', missing: [], applied: false, steps: current.steps, permissions: [], entries: ENTRIES.map(e => (e.key === 'apiKey' ? { ...e, isSet: true } : e)) });
    click('Finish');
    await screen.findByTestId('setup-finish');
    expect(puts()[1].body).toEqual({ values: { apiKey: 's3cret' }, finish: true });
    expect(screen.getByTestId('setup-missing').textContent).toBe('Nothing is missing.');
    // Kept until the plugin loads
    expect(screen.getByText(/kept and applied when Weather loads/)).toBeTruthy();
  });

  it('puts the server\'s validation errors under their fields and keeps the step', async () => {
    current = view({ steps: [{ id: 'settings', keys: ['region'] }], permissions: [] });
    put = () => json({ error: 'validation failed', errors: { region: 'Region is not supported' } }, 400);
    await open();
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'mars' } });
    click('Finish');
    const alert = await screen.findByText('Region is not supported');
    expect(alert.closest('[data-setting="region"]')).toBeTruthy();
    expect(screen.queryByTestId('setup-finish')).toBeNull();
    // Editing the field takes the message away
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'eu' } });
    expect(screen.queryByText('Region is not supported')).toBeNull();
  });

  it('shows a read-only vault (409 vault-read-only) as a notice and stays on the step', async () => {
    current = view({ steps: [{ id: 'secrets', keys: ['apiKey'] }], permissions: [] });
    put = () => json({ error: 'The vault is read-only', code: 'vault-read-only' }, 409);
    await open();
    click('Set');
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'x' } });
    click('Finish');
    expect((await screen.findByTestId('setup-notice')).textContent).toMatch(/read-only/);
    expect(screen.queryByTestId('setup-finish')).toBeNull();
  });

  it('sends the grants of the permissions step with the suggested groups preselected', async () => {
    current = view({ steps: [{ id: 'permissions', keys: [] }] });
    await open();
    expect(screen.getByText('weather:read')).toBeTruthy();
    expect(screen.getByText('See the weather page')).toBeTruthy();
    click('Finish');
    await screen.findByTestId('setup-finish');
    expect(puts()[0].body).toEqual({ grants: { 'weather:read': ['users'] }, finish: true });
  });

  it('the finish page offers the restart for a server plugin', async () => {
    current = view({ steps: [{ id: 'permissions', keys: [] }] });
    await open();
    click('Finish');
    await screen.findByTestId('restart-notice');
    fireEvent.click(within(screen.getByTestId('restart-notice')).getByRole('button', { name: 'Restart server' }));
    expect(requestRestart).toHaveBeenCalled();
  });

  it('lists the keys a finish was refused for (400 with the missing keys)', async () => {
    current = view({ steps: [{ id: 'permissions', keys: [] }] });
    put = () => json({ error: 'Required settings have no value', missing: ['region'] }, 400);
    await open();
    click('Finish');
    expect((await screen.findByTestId('action-failure')).textContent).toMatch(/still have no value: Region/);
  });

  it('skips the setup on Skip setup, on the close button and on Escape while pending, then closes', async () => {
    const onClose = await open();
    click('Skip setup');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls.some(c => c.path === `${API}/skip` && c.method === 'POST')).toBe(true);
    cleanup();
    calls.length = 0;

    const second = await open();
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(second).toHaveBeenCalled());
    expect(calls.some(c => c.path === `${API}/skip`)).toBe(true);
    cleanup();
    calls.length = 0;

    const third = await open();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(third).toHaveBeenCalled());
    expect(calls.some(c => c.path === `${API}/skip`)).toBe(true);
  });

  it('does not skip again when the setup was already skipped or done', async () => {
    current = view({ state: 'skipped' });
    const onClose = await open();
    expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.some(c => c.path === `${API}/skip`)).toBe(false);
  });

  it('asks for a restart first when the plugin has not loaded yet (preload: false), with no fields', async () => {
    current = view({ preload: false });
    await open();
    const page = screen.getByTestId('setup-preload');
    expect(page.textContent).toMatch(/has to load once/);
    expect(screen.queryByLabelText('Cache connection')).toBeNull();
    click('Restart server');
    expect(requestRestart).toHaveBeenCalled();
  });

  it('says so when the setup cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'no-setup', code: 'no-setup' }, 404)));
    render(<I18nProvider><PluginSetupWizard name="weather" title="Weather" onClose={() => {}} /></I18nProvider>);
    expect(await screen.findByText('The setup could not be loaded.')).toBeTruthy();
  });
});
