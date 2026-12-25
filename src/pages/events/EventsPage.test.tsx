// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import EventsPage from './EventsPage';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';

let admin = true;
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: [], hasPermission: () => admin, reload: () => {} }) };
});

interface Call { method: string; url: string; body?: Record<string, unknown> }
let calls: Call[] = [];
const CATALOG = Array.from({ length: 30 }, (_, i) => ({ type: `store:order.${i}`, description: `Order event ${i}`, group: 'Store', source: 'store', local: i === 0, publishable: i === 1, permission: i === 2 ? 'orders:read' : undefined, schema: i === 2 ? { type: 'object' } : undefined, sample: i === 2 ? { id: 7 } : undefined }));
const GROUPS = [
  { group: 'flows.triggers', pattern: 'store:*', source: 'flows', pending: 2, inFlight: 1, dead: 3, lastDeliveredAt: '2026-12-25T10:00:00Z' },
  { group: 'audit.sink', pattern: '*', source: 'audit', pending: 0, inFlight: 0, dead: 0 },
];
const DEAD = [1, 2, 3].map(i => ({ id: `d${i}`, group: 'flows.triggers', event: { id: `e${i}`, type: 'store:order.paid', data: { n: i } }, attempts: 5, error: `boom ${i}`, failedAt: '2026-12-25T10:00:00Z' }));

function serve(options: { transport?: Response | 'missing'; durable?: boolean } = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/api/v1/qcli/ws/clients') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/events/catalog') {
      const text = (q.get('q') ?? '').toLowerCase();
      const found = CATALOG.filter(e => !text || e.type.includes(text));
      const page = Number(q.get('page') ?? 1); const size = Number(q.get('size') ?? 20);
      return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
    }
    if (path === '/api/v1/qcli/events/transport') return options.transport === 'missing' ? json({ error: 'not found' }, 404) : options.transport ?? json({ name: options.durable === false ? 'memory' : 'database', durable: options.durable !== false, instanceId: 'inst-1', instances: 2, groups: GROUPS });
    if (path === '/api/v1/qcli/events/dead-letters') return json({ items: DEAD, total: 3 });
    if (path === '/api/v1/qcli/events/dead-letters/replay') return json({ replayed: 2 });
    if (path === '/api/v1/qcli/events/dead-letters/discard') return json({ discarded: 3 });
    return json({ error: 'not found' }, 404);
  }));
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

beforeEach(() => {
  admin = true;
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  FakeWebSocket.install();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount(path: string) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider><EventsPage /><Where /></WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const where = () => screen.getByTestId('where').textContent;

describe('Events tabs', () => {
  it('has Live, Catalog and Transport, the tab in the URL, and Live by default', async () => {
    serve();
    await mount('/events');
    expect(await screen.findByRole('tab', { name: 'Transport' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Live' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Catalog' }));
    await waitFor(() => expect(where()).toBe('/events?tab=catalog'));
    fireEvent.click(screen.getByRole('tab', { name: 'Live' }));
    await waitFor(() => expect(where()).toBe('/events'));
  });

  it('a server without /events/transport shows Live and Catalog only, even for ?tab=transport', async () => {
    serve({ transport: 'missing' });
    await mount('/events?tab=transport');
    await waitFor(() => expect(calls.some(c => c.url.includes('/events/transport'))).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole('tab', { name: 'Transport' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Live' }).getAttribute('aria-selected')).toBe('true');
  });

  it('the catalog is paged and searched on the server, both in the URL, and a row opens its details', async () => {
    serve();
    await mount('/events?tab=catalog');
    expect(await screen.findByText('store:order.0')).toBeTruthy();
    expect(screen.getByText('Local')).toBeTruthy();
    expect(calls.some(c => /catalog\?.*page=1.*size=20/.test(c.url))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(where()).toContain('catalogpage=2'));
    expect(await screen.findByText('store:order.25')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the catalog…' }), { target: { value: 'order.2' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search the catalog…' }), { key: 'Enter' });
    await waitFor(() => expect(where()).toContain('cq=order.2'));
    expect(where()).not.toContain('catalogpage');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.2' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('orders:read')).toBeTruthy();
    expect(within(dialog).getByText('Schema')).toBeTruthy();
    expect(within(dialog).getByText('Sample')).toBeTruthy();
  });

  it('the transport shows its name, durability, instance, copies and groups', async () => {
    serve();
    await mount('/events?tab=transport');
    expect(await screen.findByText('inst-1')).toBeTruthy();
    expect(screen.getByText('database')).toBeTruthy();
    expect(screen.getByText('Durable')).toBeTruthy();
    expect(screen.getByText('flows.triggers')).toBeTruthy();
    expect(screen.getByText('audit.sink')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('a transport that is not durable says that groups and dead letters are lost at restart', async () => {
    serve({ durable: false });
    await mount('/events?tab=transport');
    expect((await screen.findByRole('note')).textContent).toContain('lost when the server restarts');
  });

  it('a group with dead letters opens them; Replay and Discard ask first, for the selection and for all', async () => {
    serve();
    await mount('/events?tab=transport');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the dead letters of flows.triggers' }));
    await waitFor(() => expect(where()).toContain('group=flows.triggers'));
    const section = await screen.findByRole('region', { name: 'Dead letters of flows.triggers' });
    expect(await within(section).findByText('boom 1')).toBeTruthy();
    expect(calls.some(c => /dead-letters\?.*group=flows.triggers.*page=1.*size=20/.test(c.url))).toBe(true);
    // the selection
    fireEvent.click(within(section).getByLabelText('Select d1'));
    fireEvent.click(within(section).getByLabelText('Select d3'));
    fireEvent.click(within(section).getByRole('button', { name: 'Replay selected (2)' }));
    const confirm = await screen.findByRole('dialog');
    expect(calls.some(c => c.url.endsWith('/replay'))).toBe(false);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Replay' }));
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/replay'))).toHaveLength(1));
    expect(calls.find(c => c.url.endsWith('/replay'))!.body).toEqual({ group: 'flows.triggers', ids: ['d1', 'd3'] });
    expect(await within(section).findByText('2 dead letters replayed')).toBeTruthy();
    // all, declined then confirmed
    fireEvent.click(within(section).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.url.endsWith('/discard'))).toBe(false);
    fireEvent.click(within(section).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/discard'))).toHaveLength(1));
    expect(calls.find(c => c.url.endsWith('/discard'))!.body).toEqual({ group: 'flows.triggers' });
  });

  it('without events:admin the groups do not open dead letters', async () => {
    admin = false;
    serve();
    await mount('/events?tab=transport');
    await screen.findByText('flows.triggers');
    expect(screen.queryByRole('button', { name: /Open the dead letters/ })).toBeNull();
  });
});
