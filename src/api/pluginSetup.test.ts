// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setToken } from './client';
import { ConfigValidationError } from './config';
import {
  getInstalledServerPlugins, getPluginSetup, installServerPlugin, savePluginSetup, serverErrorCode, setupMissingKeys, setupUnfinished, skipPluginSetup,
} from './serverMarketplace';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const BASE = '/api/v1/qd/server/marketplace/installed';
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setToken('tok');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit | undefined];
  return { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
};

describe('plugin setup API', () => {
  it('reads the setup view of an installed plugin', async () => {
    fetchMock.mockResolvedValue(json({
      name: 'we ather', title: 'Weather', state: 'pending', intro: 'Hello', docs: 'https://example.com/setup',
      steps: [{ id: 'connections', keys: ['cache'] }, { id: 'bogus', keys: ['x'] }, { id: 'permissions', keys: [] }],
      entries: [{ key: 'cache', label: 'Cache', type: 'connection' }, { nokey: true }],
      missing: ['cache'], permissions: [{ name: 'weather:read', description: 'See it', groups: ['users'], suggested: ['users'] }, { description: 'nameless' }],
      groups: [{ name: 'users' }], applied: false, preload: true, restartRequired: true,
    }));
    const view = await getPluginSetup('we ather');
    expect(lastCall()).toMatchObject({ url: `${BASE}/we%20ather/setup`, method: 'GET' });
    expect(view.steps).toEqual([{ id: 'connections', keys: ['cache'] }, { id: 'permissions', keys: [] }]);
    expect(view.entries.map(e => e.key)).toEqual(['cache']);
    expect(view.permissions).toEqual([{ name: 'weather:read', description: 'See it', groups: ['users'], suggested: ['users'] }]);
    expect(view).toMatchObject({ state: 'pending', intro: 'Hello', docs: 'https://example.com/setup', missing: ['cache'], applied: false, preload: true, restartRequired: true });
  });

  it('does not link a docs address that is not http(s)', async () => {
    fetchMock.mockResolvedValue(json({ name: 'w', title: 'W', state: 'pending', docs: 'javascript:alert(1)', steps: [], entries: [] }));
    expect((await getPluginSetup('w')).docs).toBeUndefined();
  });

  it('answers 404 no-setup as an ApiError', async () => {
    fetchMock.mockResolvedValue(json({ error: 'no setup', code: 'no-setup' }, 404));
    const err = await getPluginSetup('w').catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(serverErrorCode(err)).toBe('no-setup');
  });

  it('saves with PUT and the body as given', async () => {
    fetchMock.mockResolvedValue(json({ name: 'weather', title: 'Weather', state: 'pending', steps: [], entries: [] }));
    await savePluginSetup('weather', { values: { region: 'eu', apiKey: { secretRef: 'weather-key' } }, grants: { 'weather:read': ['users'] }, finish: true });
    expect(lastCall()).toEqual({
      url: `${BASE}/weather/setup`, method: 'PUT',
      body: { values: { region: 'eu', apiKey: { secretRef: 'weather-key' } }, grants: { 'weather:read': ['users'] }, finish: true },
    });
  });

  it('rejects a 400 with per-key errors as a ConfigValidationError, and names the missing keys of a refused finish', async () => {
    fetchMock.mockResolvedValue(json({ error: 'validation failed', errors: { region: 'bad' } }, 400));
    const err = await savePluginSetup('weather', { values: { region: 'x' } }).catch(e => e);
    expect(err).toBeInstanceOf(ConfigValidationError);
    expect((err as ConfigValidationError).errors).toEqual({ region: 'bad' });

    fetchMock.mockResolvedValue(json({ error: 'missing', missing: ['region', 'apiKey'] }, 400));
    const refused = await savePluginSetup('weather', { finish: true }).catch(e => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect(setupMissingKeys(refused)).toEqual(['region', 'apiKey']);
    expect(setupMissingKeys(new Error('x'))).toEqual([]);
  });

  it('keeps the code of a read-only vault (409)', async () => {
    fetchMock.mockResolvedValue(json({ error: 'The vault is read-only', code: 'vault-read-only' }, 409));
    const err = await savePluginSetup('weather', { values: { apiKey: 'x' } }).catch(e => e);
    expect(serverErrorCode(err)).toBe('vault-read-only');
  });

  it('skips with POST', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await skipPluginSetup('weather');
    expect(lastCall()).toMatchObject({ url: `${BASE}/weather/setup/skip`, method: 'POST' });
  });

  it('reads setup on the installed list and on an install result', async () => {
    fetchMock.mockResolvedValue(json([
      { name: 'weather', package: 'w', version: '1', status: 'pending', setup: 'pending' },
      { name: 'old', package: 'o', version: '1', status: 'loaded' },
      { name: 'odd', package: 'x', version: '1', status: 'loaded', setup: 'nope' },
    ]));
    const list = await getInstalledServerPlugins();
    expect(list.map(p => p.setup)).toEqual(['pending', undefined, undefined]);
    expect(list.map(setupUnfinished)).toEqual([true, false, false]);
    expect(setupUnfinished({ setup: 'skipped' })).toBe(true);
    expect(setupUnfinished({ setup: 'done' })).toBe(false);

    fetchMock.mockResolvedValue(json({ name: 'weather', package: 'w', version: '1', status: 'needs-configuration', setup: 'pending', restartRequired: true }, 202));
    expect((await installServerPlugin('weather')).setup).toBe('pending');
  });
});
