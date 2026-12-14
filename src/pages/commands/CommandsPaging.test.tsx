// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import CommandsPage from './CommandsPage';
import { I18nProvider } from '../../i18n';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const name = (i: number) => `cmd${String(i).padStart(2, '0')}`;
const make = (count: number) => Array.from({ length: count }, (_, i) => ({ command: name(i), description: `Does ${name(i)}` }));

let commands: ReturnType<typeof make>;
/** false: an older server that ignores `page` and answers every command. */
let pages: boolean;
let stats: unknown;
let requests: string[];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  commands = make(45);
  pages = true;
  stats = null;
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const [path, query = ''] = url.split('?');
    requests.push(url);
    if (path === '/api/v1/qcli/commands/stats') return stats ? json(stats) : json({ error: 'not found' }, 404);
    if (path !== '/api/v1/qcli/commands') return json({ error: 'not found' }, 404);
    const params = new URLSearchParams(query);
    const q = (params.get('q') ?? '').toLowerCase();
    const found = commands.filter(c => !q || c.command.includes(q) || c.description.toLowerCase().includes(q));
    if (!pages || !params.get('page')) return json(found);
    const page = Number(params.get('page'));
    const size = Number(params.get('size'));
    return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Location() {
  const l = useLocation();
  return <div data-testid="location">{l.pathname + l.search}</div>;
}
const location = () => screen.getByTestId('location').textContent;
const listed = () => screen.getAllByRole('row').slice(1).map(r => r.querySelector('.font-mono')?.textContent);
const commandRequests = () => requests.filter(r => r.startsWith('/api/v1/qcli/commands?'));

function renderPage(url = '/commands') {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[url]}>
        <CommandsPage />
        <Location />
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe('CommandsPage pagination', () => {
  it('asks for page 1 of 20, goes to page 2 kept in the URL and starts again when the size changes', async () => {
    renderPage();
    await screen.findByText('cmd00');
    expect(commandRequests()[0]).toBe('/api/v1/qcli/commands?page=1&size=20');
    expect(listed()).toHaveLength(20);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(location()).toBe('/commands?page=2'));
    await screen.findByText('cmd20');
    expect(commandRequests().at(-1)).toBe('/api/v1/qcli/commands?page=2&size=20');

    fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(location()).toBe('/commands?size=50'));
    await waitFor(() => expect(listed()).toHaveLength(45));
    expect(commandRequests().at(-1)).toBe('/api/v1/qcli/commands?page=1&size=50');
  });

  it('searches on the server and goes back to the first page', async () => {
    renderPage('/commands?page=2');
    await screen.findByText('cmd20');
    fireEvent.change(screen.getByLabelText('Search commands…'), { target: { value: 'cmd3' } });
    await waitFor(() => expect(location()).toBe('/commands?q=cmd3'));
    await waitFor(() => expect(listed()).toHaveLength(10));
    expect(commandRequests().at(-1)).toBe('/api/v1/qcli/commands?page=1&size=20&q=cmd3');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('moves back when the page is past the end', async () => {
    renderPage('/commands?page=9');
    await waitFor(() => expect(location()).toBe('/commands?page=3'));
    await screen.findByText('cmd44');
    expect(listed()).toHaveLength(5);
  });

  it("filters and pages an old server's whole answer in the browser", async () => {
    pages = false;
    renderPage();
    await screen.findByText('cmd00');
    expect(listed()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('cmd20');
    expect(screen.queryByText('cmd00')).toBeNull();
    expect(screen.getByText(/21.+40.+45/)).toBeTruthy();
  });

  it('shows no pager when everything fits', async () => {
    commands = make(7);
    renderPage();
    await screen.findByText('cmd06');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('sorts by runs across every page: all commands are loaded, then cut to the page', async () => {
    stats = { since: '2026-12-01T00:00:00Z', commands: [{ command: 'cmd44', executions: 90, failures: 0, avgDuration: 1 }, { command: 'cmd30', executions: 10, failures: 0, avgDuration: 1 }] };
    renderPage('/commands?sort=executions');
    await waitFor(() => expect(listed().slice(0, 2)).toEqual(['cmd44', 'cmd30']));
    expect(listed()).toHaveLength(20);
    // pages of 100: one request carries every command
    expect(commandRequests().some(r => r.includes('size=100'))).toBe(true);
  });
});
