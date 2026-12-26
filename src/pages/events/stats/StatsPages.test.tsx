// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import EventsPage from '../EventsPage';
import TypePage from '../type/TypePage';
import SubscriberPage from '../subscriber/SubscriberPage';
import { I18nProvider } from '../../../i18n';
import { WebSocketProvider } from '../../../context/WebSocketContext';
import { setToken } from '../../../api/client';
import { FakeWebSocket, json } from '../../../test/fakes';
import type { EventSubscriber } from '../../../api/events';
import { CATALOG, SUBSCRIBERS } from '../map/fixtures';

let granted: string[] = ['*'];
vi.mock('../../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: [], hasPermission: (p: string) => granted.includes('*') || granted.includes(p), reload: () => {} }) };
});

const NOW = Date.now();
const point = (i: number, over = {}) => ({ t: Math.floor(NOW / 1000) - (6 - i) * 10, published: 2, delivered: 4, failed: 0, pending: 0, inFlight: 0, dead: 0, ...over });
const POINTS = [1, 2, 3, 4, 5].map(i => point(i));
const row = (over: Record<string, unknown>) => ({ key: 'k', kind: 'handler', source: 'core', delivered: 5, failed: 0, retried: 0, deadLettered: 0, pending: 0, inFlight: 0, dead: 0, rate: 0.5, ...over });
const SUBS: EventSubscriber[] = [
  ...SUBSCRIBERS.map((s, i) => ({ ...s, key: s.key ?? (i === 0 ? 'flow~f1' : `key${i}`) })),
  { kind: 'handler', pattern: 'job:completed', source: 'audit', group: 'shared.group', count: 2, key: 'shared.group' },
];
const STATS = {
  enabled: true, instanceId: 'abcdef12-0000', instances: 1, since: '2026-12-26T10:00:00Z',
  totals: { published: 40, delivered: 63, failed: 3, pending: 4, inFlight: 1, dead: 2, socketsSent: 9, socketsDropped: 1, connections: 3, rates: { published: 0.5, delivered: 1.25, failed: 0.05 } },
  // A server that ignores `internal=0` still sends the system type: the page leaves it out by itself
  types: [{ type: 'job:completed', published: 12, delivered: 30, rate: 0.2, lastPublishedAt: '2026-12-26T10:05:00Z' }, { type: 'server:heartbeat', published: 99, delivered: 99, rate: 0.07, internal: true }],
  subscribers: [
    row({ key: 'audit.users', group: 'audit.users', source: 'core', dead: 2, failed: 1, lastFailedAt: new Date(NOW - 60_000).toISOString(), lastError: 'boom' }),
    row({ key: 'flow~f1', kind: 'flow', source: 'flows', id: 'f1', title: 'Notify on order', pending: 3, lastDeliveredAt: new Date(NOW - 600_000).toISOString() }),
    row({ key: 'quiet', delivered: 9, lastDeliveredAt: new Date(NOW - 1000).toISOString() }),
  ],
};

interface Options { stats?: 'ok' | 'off' | 'missing'; recorded?: boolean; subscribers?: EventSubscriber[] }
let calls: { method: string; url: string; body?: unknown }[] = [];
function serve(o: Options = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = decodeURIComponent(url.split('?')[0]);
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const page = Number(q.get('page') ?? 1);
    const size = Number(q.get('size') ?? 20);
    const paged = <T,>(items: T[]) => json({ items: items.slice((page - 1) * size, page * size), total: items.length });
    if (path === '/api/v1/qcli/capabilities') return json({ os: 'linux', shell: false, platform: 'node', version: '1', features: [], sockets: { events: [1, 2] } });
    const missing = o.stats === 'missing';
    if (path === '/api/v1/qcli/events/stats') return missing ? json({ error: 'nf' }, 404) : json(o.stats === 'off' ? { enabled: false } : STATS);
    if (path === '/api/v1/qcli/events/stats/history') return missing ? json({ error: 'nf' }, 404) : json({ enabled: true, step: Number(q.get('step') ?? 10), points: POINTS });
    const typeStats = /^\/api\/v1\/qcli\/events\/types\/(.+)\/stats$/.exec(path);
    if (typeStats) return missing ? json({ error: 'nf' }, 404) : json({ enabled: true, type: typeStats[1], published: 12, delivered: 30, rate: 0.2, lastPublishedAt: '2026-12-26T10:05:00Z', step: 10, points: POINTS });
    const subStats = /^\/api\/v1\/qcli\/events\/subscribers\/(.+)\/stats$/.exec(path);
    if (subStats) {
      const found = STATS.subscribers.find(r => r.key === subStats[1]);
      return missing ? json({ error: 'nf' }, 404) : json({ enabled: true, ...(found ?? row({ key: subStats[1] })), step: 10, points: POINTS });
    }
    if (path === '/api/v1/qcli/events/subscribers') return json({ items: (o.subscribers ?? SUBS).slice(0, size), total: (o.subscribers ?? SUBS).length });
    if (path === '/api/v1/qcli/events/catalog') {
      const text = q.get('q') ?? '';
      return paged(CATALOG.map(c => ({ ...c, publishable: c.type === 'job:completed', sample: { jobId: 'a' } })).filter(c => !text || c.type.includes(text)));
    }
    if (path === '/api/v1/qcli/events/history') {
      if (q.get('subscriber')) return o.recorded ? json({ items: [{ id: 'r1', type: 'user:created', timestamp: '2026-12-26T10:00:00Z', source: 'users', data: {} }], total: 1, recorded: true }) : json({ items: [], total: 0, recorded: false });
      return paged([{ id: 'h1', type: q.get('type') ?? 'job:completed', timestamp: '2026-12-26T10:00:00Z', source: 'jobs', data: { jobId: 'nightly' } }]);
    }
    if (path === '/api/v1/qcli/events/transport') return json({ name: 'memory', durable: false, instanceId: 'i1', instances: 2, groups: [{ group: 'audit.users', pattern: 'user:*', source: 'core', pending: 1, inFlight: 0, dead: 2 }] });
    if (path === '/api/v1/qcli/events/dead-letters') return json({ items: [{ id: 'd1', group: 'audit.users', event: { id: 'e1', type: 'user:created', data: {} }, attempts: 3, error: 'boom', failedAt: '2026-12-26T10:00:00Z' }], total: 1 });
    if (path === '/api/v1/qcli/events/dead-letters/replay') return json({ replayed: 1 });
    if (path === '/api/v1/qcli/events/dead-letters/discard') return json({ discarded: 1 });
    if (path === '/api/v1/qcli/events/connections') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/events/publish') return json({ ok: true });
    return json({ error: 'not found' }, 404);
  }));
}

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const where = () => screen.getByTestId('where').textContent;
beforeEach(() => {
  granted = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  FakeWebSocket.install();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function mount(path: string) {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider>
          <Routes>
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/types/:type" element={<TypePage />} />
            <Route path="/events/subscribers/:key" element={<SubscriberPage />} />
          </Routes>
          <Where />
        </WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}
const tiles = () => screen.getByTestId('events-tiles');

describe('Overview', () => {
  it('shows the numbers: tiles, the busiest types and what needs attention, each row opening its page', async () => {
    serve();
    await mount('/events');
    expect(await within(await screen.findByTestId('events-tiles')).findByText('0.5/s')).toBeTruthy();
    const t = within(tiles());
    expect(t.getByText('1.3/s')).toBeTruthy();
    expect(t.getByText('5')).toBeTruthy(); // backlog: 4 pending + 1 in flight
    expect(t.getByText('memory')).toBeTruthy();
    const types = screen.getByRole('region', { name: 'Busiest types' });
    expect(within(types).getByRole('link', { name: 'job:completed' }).getAttribute('href')).toBe('/events/types/job%3Acompleted?from=overview');
    const attention = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(attention).getByRole('link', { name: 'audit.users' }).getAttribute('href')).toBe('/events/subscribers/audit.users?from=overview');
    expect(within(attention).getByText('Dead letters', { selector: 'span' })).toBeTruthy();
    expect(within(attention).getByRole('link', { name: 'Notify on order' })).toBeTruthy();
    expect(within(attention).queryByText('quiet')).toBeNull();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('leaves the system types out of the busiest by default and lists them, marked, behind the switch', async () => {
    serve();
    await mount('/events');
    const types = await screen.findByRole('region', { name: 'Busiest types' });
    expect(within(types).queryByRole('link', { name: 'server:heartbeat' })).toBeNull();
    expect(calls.filter(c => c.url.includes('/events/stats?')).every(c => new URL(c.url, 'http://x').searchParams.get('internal') === '0')).toBe(true);
    fireEvent.click(within(types).getByRole('checkbox', { name: 'Show system types' }));
    expect(await within(types).findByRole('link', { name: 'server:heartbeat' })).toBeTruthy();
    expect(within(types).getByText('System')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toContain('systypes=1');
    await waitFor(() => expect(calls.some(c => c.url.includes('/events/stats?') && !new URL(c.url, 'http://x').searchParams.has('internal'))).toBe(true));
    fireEvent.click(within(types).getByRole('checkbox', { name: 'Show system types' }));
    await waitFor(() => expect(within(types).queryByRole('link', { name: 'server:heartbeat' })).toBeNull());
    expect(screen.getByTestId('where').textContent).not.toContain('systypes');
  });

  it('says numbers are off and shows what the transport can tell', async () => {
    serve({ stats: 'off' });
    await mount('/events');
    expect((await screen.findByRole('note')).textContent).toContain('event statistics are off');
    expect(within(tiles()).getByText('Transport')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Busiest types' })).toBeNull();
  });

  it('on a server without the routes (404) fills the tiles from the transport and says so', async () => {
    serve({ stats: 'missing' });
    await mount('/events');
    expect((await screen.findByRole('note')).textContent).toContain('does not keep event numbers yet');
    expect(within(tiles()).getByText('memory')).toBeTruthy();
    expect(within(tiles()).getAllByText('2').length).toBeGreaterThan(0); // two copies
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the range in the URL and the refresh in the browser, and asks again with the range', async () => {
    serve();
    await mount('/events');
    await screen.findByTestId('events-tiles');
    fireEvent.click(screen.getByRole('button', { name: '24 hours' }));
    await waitFor(() => expect(where()).toContain('range=24h'));
    await waitFor(() => expect(calls.some(c => c.url.includes('stats/history') && c.url.includes('step=300'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Every 30 s' }));
    expect(localStorage.getItem('qcli.events.refresh')).toBe('30');
    expect(screen.getByRole('button', { name: 'Every 30 s' }).getAttribute('aria-pressed')).toBe('true');
    cleanup();
    serve();
    await mount('/events');
    await screen.findByTestId('events-tiles');
    expect(screen.getByRole('button', { name: 'Every 30 s' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('is not offered without events:admin', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events');
    await act(async () => {});
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
    expect(calls.some(c => c.url.includes('/events/stats'))).toBe(false);
  });
});

describe('Event type page', () => {
  it('shows numbers, draws the bindings and lists the latest events', async () => {
    serve();
    await mount('/events/types/job%3Acompleted?from=map');
    expect(await screen.findByRole('heading', { name: 'job:completed' })).toBeTruthy();
    const numbers = await screen.findByTestId('type-tiles');
    expect(within(numbers).getByText('12')).toBeTruthy();
    expect(within(numbers).getByText('30')).toBeTruthy();
    await waitFor(() => expect(document.querySelectorAll('[data-node]').length).toBeGreaterThan(0));
    const ids = [...document.querySelectorAll<HTMLElement>('[data-node]')].map(n => n.dataset.node);
    expect(ids).toContain('t:job:completed');
    expect(ids.some(i => i!.startsWith('p:'))).toBe(true);
    expect(ids.filter(i => i!.startsWith('s:')).length).toBeGreaterThanOrEqual(3);
    expect((await screen.findAllByText(/nightly|Job/)).length).toBeGreaterThan(0);
    // the way back goes to the tab the person came from
    expect(within(screen.getByRole('navigation', { name: 'Where you are' })).getByRole('link', { name: 'Map' }).getAttribute('href')).toBe('/events?tab=map');
    expect(calls.some(c => c.url.includes('/events/subscribers?') && c.url.includes('type=job%3Acompleted'))).toBe(true);
  });

  it('opens Publish a test event with the type', async () => {
    serve();
    await mount('/events/types/job%3Acompleted');
    fireEvent.click(await screen.findByRole('button', { name: 'Publish a test event' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('job:completed');
  });

  it('on a server without the routes shows everything but the numbers', async () => {
    serve({ stats: 'missing' });
    await mount('/events/types/job%3Acompleted');
    expect((await screen.findByRole('note')).textContent).toContain('without them');
    expect(screen.queryByTestId('type-tiles')).toBeNull();
    expect(await screen.findByText('Latest events')).toBeTruthy();
  });
});

describe('Subscriber page', () => {
  it('shows a flow with its link, patterns, numbers and last error', async () => {
    serve();
    await mount('/events/subscribers/flow~f1');
    expect(await screen.findByRole('heading', { name: 'Notify on order' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the flow' }).getAttribute('href')).toBe('/x/flows/f1');
    expect(screen.getAllByText('store:order.created').length).toBeGreaterThan(0);
    expect(within(await screen.findByTestId('subscriber-tiles')).getByText('3')).toBeTruthy();
    expect(screen.getByText('The server does not record what each subscriber received', { exact: false })).toBeTruthy();
  });

  it('shows a handler with a group: dead letters wired to replay and discard, the last error, and ×2', async () => {
    serve();
    await mount('/events/subscribers/audit.users');
    expect(await screen.findByText('boom', { selector: 'p' })).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Dead letters of audit.users' })).toBeTruthy();
    fireEvent.click(await screen.findByLabelText('Select d1'));
    fireEvent.click(screen.getByRole('button', { name: 'Replay selected (1)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replay' }));
    await waitFor(() => expect(calls.some(c => c.url.includes('dead-letters/replay') && JSON.stringify(c.body) === JSON.stringify({ group: 'audit.users', ids: ['d1'] }))).toBe(true));
    cleanup();
    serve();
    await mount('/events/subscribers/shared.group');
    expect(await screen.findByText(/Code ×2/)).toBeTruthy();
  });

  it('marks a system subscriber', async () => {
    serve();
    await mount('/events/subscribers/core%3Atypes');
    expect(await screen.findByText('System')).toBeTruthy();
  });

  it('shows sockets without asking for numbers', async () => {
    serve();
    await mount('/events/subscribers/key5');
    expect(await screen.findByText(/Sockets are not counted one by one/)).toBeTruthy();
    expect(calls.some(c => /subscribers\/key5\/stats/.test(decodeURIComponent(c.url)))).toBe(false);
    expect(screen.getByRole('link', { name: '3' }).getAttribute('href')).toBe('/events?tab=connections');
  });

  it('lists what a transport recorded when it does', async () => {
    serve({ recorded: true });
    await mount('/events/subscribers/flow~f1');
    expect(await screen.findByText('user:created')).toBeTruthy();
    expect(screen.queryByText('The server does not record what each subscriber received', { exact: false })).toBeNull();
  });

  it('needs events:admin', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events/subscribers/flow~f1');
    expect((await screen.findAllByRole('status')).length).toBeGreaterThan(0);
    expect(calls.some(c => c.url.includes('/stats'))).toBe(false);
  });
});

describe('Links into the pages', () => {
  it('open from the Catalog, the Map, Live, History and the Delivery fallback', async () => {
    serve();
    await mount('/events?tab=catalog');
    expect((await screen.findAllByRole('link', { name: 'Open the page of job:completed' }))[0].getAttribute('href')).toBe('/events/types/job%3Acompleted?from=catalog');
    cleanup();
    serve();
    await mount('/events?tab=delivery');
    expect((await screen.findByRole('link', { name: 'Open the page of audit.users' })).getAttribute('href')).toBe('/events/subscribers/audit.users?from=queues');
    cleanup();
    serve();
    await mount('/events?tab=map&mview=list');
    expect((await screen.findAllByRole('link', { name: 'Details' })).length).toBeGreaterThan(0);
    cleanup();
    serve();
    await mount('/events?tab=history');
    fireEvent.click(await screen.findByRole('button', { name: 'job:completed' }));
    expect((await screen.findByRole('link', { name: 'Open the page of job:completed' })).getAttribute('href')).toBe('/events/types/job%3Acompleted?from=history');
  });

  it('open from an event of Live', async () => {
    serve();
    localStorage.setItem('qcli_events_live_patterns', JSON.stringify(['job:*']));
    await mount('/events?tab=live');
    await act(async () => { FakeWebSocket.instances[0].open(); });
    await act(async () => { FakeWebSocket.instances[0].emit({ op: 'event', subs: [...FakeWebSocket.instances[0].subscriptions.keys()], event: { id: 'e1', type: 'job:started', time: '2026-12-26T10:00:00Z', source: 'jobs', data: {} } }); });
    fireEvent.click(await screen.findByRole('button', { name: /job:started/ }));
    expect((await screen.findByRole('link', { name: 'Open the page of job:started' })).getAttribute('href')).toBe('/events/types/job%3Astarted?from=live');
  });
});
