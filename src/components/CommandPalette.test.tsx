// @vitest-environment jsdom
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import CommandPalette from './CommandPalette';
import { AuthProvider } from '../context/AuthContext';
import { ExtensionsProvider } from '../context/ExtensionsContext';
import { I18nProvider } from '../i18n';
import { setToken } from '../api/client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let commands: Array<{ command: string; description: string }>;
let mode: 'paged' | 'old' | 'failing';
let urls: string[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('tok');
  mode = 'paged';
  urls = [];
  commands = Array.from({ length: 150 }, (_, i) => ({ command: `deploy${String(i).padStart(3, '0')}`, description: `Deploys ${i}` }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const [path, query = ''] = url.split('?');
    if (path.endsWith('/auth/mode')) return json({ mode: 'password' });
    if (path.endsWith('/auth/me')) return json({ username: 'root', authenticatedAt: '' });
    if (path.endsWith('/console/extensions')) return json({ extensions: [] });
    if (path.endsWith('/sessions/current')) return json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] });
    if (path.endsWith('/commands')) {
      urls.push(url);
      if (mode === 'failing') return json({ error: 'boom' }, 500);
      const params = new URLSearchParams(query);
      const q = (params.get('q') ?? '').toLowerCase();
      const found = commands.filter(c => !q || c.command.includes(q) || c.description.toLowerCase().includes(q));
      if (mode === 'old') return json(found);
      const page = Number(params.get('page'));
      const size = Number(params.get('size'));
      return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
    }
    return json({ error: 'not found' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const where = { path: '' };
function Probe() {
  const { pathname, search } = useLocation();
  useEffect(() => { where.path = pathname + search; }, [pathname, search]);
  return null;
}

async function open() {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <ExtensionsProvider>
            <CommandPalette />
            <Probe />
          </ExtensionsProvider>
        </AuthProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
}
const type = (text: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
const options = () => screen.queryAllByRole('option').map(o => o.textContent ?? '');

describe('command palette: commands are searched on the server as the text is typed', () => {
  it('loads no commands on opening, then asks for a few matching the text', async () => {
    await open();
    await screen.findByRole('combobox');
    expect(urls).toEqual([]);

    type('deploy14');
    await waitFor(() => expect(options().some(o => o.includes('deploy140'))).toBe(true));
    expect(urls).toEqual(['/api/v1/qcli/commands?page=1&size=10&q=deploy14']);
    // deploy140..deploy149: ten results, the whole list is never loaded
    expect(options().filter(o => o.startsWith('⌘'))).toHaveLength(10);

    await act(async () => fireEvent.click(screen.getByText('deploy145')));
    expect(where.path).toBe('/commands?q=deploy145');
  });

  it('asks once typing pauses, not on every key', async () => {
    await open();
    type('d');
    type('de');
    type('dep');
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]).toContain('q=dep');
  });

  it("takes an old server's whole list, filtered by the text", async () => {
    mode = 'old';
    await open();
    type('deploy149');
    await waitFor(() => expect(options().some(o => o.includes('deploy149'))).toBe(true));
  });

  it('still finds pages when the commands cannot be loaded', async () => {
    mode = 'failing';
    await open();
    type('overview');
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(options().some(o => o.includes('Overview'))).toBe(true);
  });
});
