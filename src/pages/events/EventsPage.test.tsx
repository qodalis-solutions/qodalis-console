// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import EventsPage from './EventsPage';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';

const CLIENTS = [{ id: 'evt-1', type: 'events', connectedAt: '2026-11-25T10:00:00.000Z', remoteAddress: '10.0.0.7' }];
const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];

/** Answers the clients list with `clients()`; everything else 404. */
function serveClients(clients: () => Response | Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input).split('?')[0] === '/api/v1/qcli/ws/clients' ? clients() : json({ error: 'not found' }, 404)));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  FakeWebSocket.install();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mountEvents(path = '/events') {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider><EventsPage /></WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
  await act(async () => { last().open(); });
  return (event: Record<string, unknown>) => act(() => last().emit(event));
}

describe('EventsPage connected clients', () => {
  it('shows a table skeleton inside the panel until the clients arrive, then one table without its own card', async () => {
    let answer!: (r: Response) => void;
    serveClients(() => new Promise<Response>(r => { answer = r; }));
    await mountEvents();

    const skeleton = screen.getByRole('status');
    expect(skeleton.className).not.toContain('border-border');
    expect(skeleton.querySelectorAll(':scope > div')[1].children).toHaveLength(4);

    await act(async () => answer(json(CLIENTS)));
    expect(await screen.findByText('10.0.0.7')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    const frame = screen.getByRole('table').parentElement as HTMLElement;
    expect(frame.className).not.toContain('border');
  });

  it('shows a failed list with Retry instead of "no clients", and Retry loads it', async () => {
    let fail = true;
    serveClients(() => (fail ? json({ error: 'boom' }, 500) : json(CLIENTS)));
    await mountEvents();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('boom');
    expect(screen.queryByText('No clients connected.')).toBeNull();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('10.0.0.7')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says "No clients connected." for an empty list', async () => {
    serveClients(() => json([]));
    await mountEvents();
    expect(await screen.findByText('No clients connected.')).toBeTruthy();
  });
});

describe('EventsPage live events', () => {
  it('waits for events, then lists them', async () => {
    serveClients(() => json([]));
    const emit = await mountEvents();
    expect(screen.getByText('Waiting for events…')).toBeTruthy();

    emit({ type: 'job:started', jobId: 'cleanup' });
    expect(screen.getByText('Job cleanup started')).toBeTruthy();
  });

  it('says how many events a filter hides (not "waiting"), and Clear shows them again', async () => {
    serveClients(() => json([]));
    const emit = await mountEvents('/events?q=nothing-matches');
    emit({ type: 'job:started', jobId: 'cleanup' });
    emit({ type: 'job:started', jobId: 'sync' });

    expect(screen.getByText('No events match the filter (2 hidden).')).toBeTruthy();
    expect(screen.queryByText('Waiting for events…')).toBeNull();

    const clear = screen.getAllByRole('button', { name: 'Clear' }).find(b => b.closest('.text-center'))!;
    fireEvent.click(clear);
    expect(screen.getByText('Job cleanup started')).toBeTruthy();
    expect(screen.queryByText(/No events match/)).toBeNull();
  });

  it('shows "Waiting for events…" again when the list is cleared', async () => {
    serveClients(() => json([]));
    const emit = await mountEvents();
    emit({ type: 'job:started', jobId: 'cleanup' });
    const clearList = screen.getAllByRole('button', { name: 'Clear' })[0];
    fireEvent.click(clearList);
    expect(screen.getByText('Waiting for events…')).toBeTruthy();
    expect(screen.queryByText('Job cleanup started')).toBeNull();
  });
});

describe('EventsPage connected clients pagination', () => {
  const clientsOf = (count: number) => Array.from({ length: count }, (_, i) => ({
    id: `c${String(i).padStart(2, '0')}`, type: i % 2 ? 'shell' : 'events', remoteAddress: `10.0.0.${i}`,
    connectedAt: new Date(Date.UTC(2026, 10, 25, 10, 0, i)).toISOString(),
  }));
  let all: ReturnType<typeof clientsOf>;
  let paged: boolean;
  let urls: string[];
  const Where = () => <div data-testid="where">{useLocation().search}</div>;
  const where = () => screen.getByTestId('where').textContent;

  async function mount(path = '/events') {
    urls = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const [route, query = ''] = String(input).split('?');
      if (route !== '/api/v1/qcli/ws/clients') return json({ error: 'not found' }, 404);
      urls.push(String(input));
      const params = new URLSearchParams(query);
      const q = (params.get('q') ?? '').toLowerCase();
      const found = [...all].reverse().filter(c => !q || `${c.id} ${c.remoteAddress} ${c.type}`.toLowerCase().includes(q));
      if (!paged || !params.get('page')) return json(found);
      const page = Number(params.get('page'));
      const size = Number(params.get('size'));
      return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
    }));
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={[path]}>
          <WebSocketProvider><EventsPage /></WebSocketProvider>
          <Where />
        </MemoryRouter>
      </I18nProvider>,
    );
  }
  const rows = () => screen.getAllByRole('row').slice(1).map(r => r.textContent);

  beforeEach(() => { all = clientsOf(45); paged = true; });

  it('asks for page 1 of 20 newest first, goes to page 2 in the URL and starts again when the size changes', async () => {
    await mount();
    expect(await screen.findByText('10.0.0.44')).toBeTruthy();
    expect(urls[0]).toBe('/api/v1/qcli/ws/clients?page=1&size=20');
    expect(rows()).toHaveLength(20);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(where()).toBe('?clientpage=2'));
    expect(await screen.findByText('10.0.0.24')).toBeTruthy();
    expect(urls.at(-1)).toBe('/api/v1/qcli/ws/clients?page=2&size=20');

    fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(where()).toBe('?clientsize=50'));
    await waitFor(() => expect(rows()).toHaveLength(45));
  });

  it('searches on the server and starts on the first page', async () => {
    await mount('/events?clientpage=2');
    await screen.findByText('10.0.0.24');
    fireEvent.change(screen.getByLabelText('Filter clients…'), { target: { value: '10.0.0.4' } });
    await waitFor(() => expect(where()).toBe('?cq=10.0.0.4'));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(urls.at(-1)).toBe('/api/v1/qcli/ws/clients?page=1&size=20&q=10.0.0.4');
    fireEvent.change(screen.getByLabelText('Filter clients…'), { target: { value: 'nothing' } });
    expect(await screen.findByText('No clients match.')).toBeTruthy();
  });

  it('moves back when the page is past the end', async () => {
    await mount('/events?clientpage=9');
    await waitFor(() => expect(where()).toBe('?clientpage=3'));
    expect(await screen.findByText('10.0.0.0')).toBeTruthy();
  });

  it("filters and pages an old server's whole answer in the browser", async () => {
    paged = false;
    await mount();
    expect(await screen.findByText('10.0.0.44')).toBeTruthy();
    expect(rows()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('10.0.0.24')).toBeTruthy();
    expect(screen.queryByText('10.0.0.44')).toBeNull();
  });

  it('shows no pager when everything fits', async () => {
    all = clientsOf(3);
    await mount();
    await screen.findByText('10.0.0.2');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});
