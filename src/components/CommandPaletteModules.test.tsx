// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import CommandPalette from './CommandPalette';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const asked: string[] = [];
const palette = vi.fn(async (_context: unknown, query: string) => {
  asked.push(query);
  return [{ id: `job-${query || 'first'}`, label: `Job rates ${query}`, path: '/jobs' }];
});
const loaded = [{ extension: { id: 'jobs', title: 'Jobs', entry: '/x.js' }, module: { palette } }];

// A module with a palette provider, without loading real extension code
vi.mock('../pages/extension/useExtensionModules', () => ({
  useExtensionModules: (_slot: string, enabled = true) => (enabled ? loaded : []),
}));
// The same context object every render (as the real host gives), or the entries would be asked again forever
const hostContext = {};
vi.mock('../pages/extension/useExtensionHost', () => ({
  useExtensionHost: () => ({ context: hostContext }),
}));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('tok');
  asked.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions: [{ id: 'jobs', title: 'Jobs', entry: '/x.js', widgets: ['palette'] }] });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] });
    return json({ items: [], total: 0 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('command palette: modules search what is typed', () => {
  it('asks a module with the empty query on opening, then with the typed text once typing pauses', async () => {
    render(
      <I18nProvider>
        <MemoryRouter><AuthProvider><ExtensionsProvider><CommandPalette /></ExtensionsProvider></AuthProvider></MemoryRouter>
      </I18nProvider>,
    );
    await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
    await waitFor(() => expect(asked).toEqual(['']));
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'r' } });
    fireEvent.change(box, { target: { value: 'rates' } });
    // Not on every key: one more ask, for the settled text
    await waitFor(() => expect(asked).toEqual(['', 'rates']));
    expect(await screen.findByText('Job rates rates')).toBeTruthy();
  });
});
