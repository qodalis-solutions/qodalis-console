// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SystemPage from '../system/SystemPage';
import EventsPage from '../events/EventsPage';
import SubscriberPage from '../events/subscriber/SubscriberPage';
import LogsPage from '../logs/LogsPage';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';
import type { CopiesAnswer, CopyInfo, CopyProblem } from '../../api/copies';

vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: ['*'], hasPermission: () => true, reload: () => {} }) };
});

const copy = (over: Partial<CopyInfo>): CopyInfo => ({
  instanceId: 'copy-a', self: true, role: 'all', version: '1.0.0-beta.57', startedAt: '2026-12-26T10:00:00Z', host: 'alpha', heartbeatAge: 0, plugins: [],
  runs: { jobs: true, flows: true, outbox: null, groups: ['jobs.events', 'flows.waits'] }, health: [], status: { cpu: 12.5, memory: 300, cores: 8 }, ...over,
});
const A = copy({});
const B = copy({ instanceId: 'copy-b', self: false, host: 'beta', heartbeatAge: 7, runs: { jobs: false, flows: null, outbox: null, groups: ['jobs.events'] }, status: { cpu: null, memory: 2048 } });
const problem = (over: Partial<CopyProblem>): CopyProblem => ({ kind: 'versions', key: 'versions', title: 'Copies run different versions', detail: '1.0.0-beta.56, 1.0.0-beta.57', since: '2026-12-26T10:01:00Z', ...over });
const answer = (items: CopyInfo[], problems: CopyProblem[] = []): CopiesAnswer => ({ instanceId: 'copy-a', transport: 'database', heartbeatSeconds: 15, keptSeconds: 120, droppedHeartbeats: 0, items, problems });

const stats = (copies: number | undefined, extra: Record<string, unknown> = {}) => ({
  enabled: true, instanceId: 'copy-a', instances: 2, ...(copies === undefined ? {} : { copies }), since: '2026-12-26T10:00:00Z',
  totals: { published: 40, delivered: 63, failed: 3, pending: 4, inFlight: 1, dead: 2, socketsSent: 9, socketsDropped: 1, connections: 3, rates: { published: 0.5, delivered: 1.25, failed: 0.05 } },
  types: [], subscribers: [], ...extra,
});

interface World {
  copies?: CopiesAnswer | 'missing' | 'forbidden';
  stats?: (copy: string | null) => Response;
  services?: unknown[];
  groups?: unknown[];
}
let calls: string[] = [];
function serve(w: World = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const path = decodeURIComponent(url.split('?')[0]);
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    if (path === '/api/v1/qcli/status/copies') return w.copies === 'missing' || w.copies === undefined ? json({ error: 'nf' }, 404) : w.copies === 'forbidden' ? json({ error: 'forbidden' }, 403) : json(w.copies);
    if (path === '/api/v1/qcli/status') return json({ uptimeSeconds: 100, instanceId: 'copy-a', platform: 'node', app: { name: 'Demo' } });
    if (path === '/api/v1/qcli/version') return json({ version: '1.0.0' });
    if (path === '/api/v1/qcli/capabilities') return json({ version: '1', sockets: { events: [1, 2] } });
    if (path === '/api/v1/qcli/status/services') return json({ items: w.services ?? [] });
    if (path === '/api/v1/qcli/cache/stats') return json({ error: 'nf' }, 404);
    if (path === '/api/v1/qcli/events/transport') return json({ name: 'database', durable: true, instanceId: 'copy-a', instances: 2, groups: [] });
    if (path === '/api/v1/qcli/events/stats') return w.stats ? w.stats(q.get('copy')) : json(stats(2));
    if (path === '/api/v1/qcli/events/stats/history') return json({ enabled: true, step: 10, points: [] });
    if (path === '/api/v1/qcli/events/groups') {
      const items = w.groups ?? [];
      return json({ items, total: items.length });
    }
    if (path === '/api/v1/qcli/events/subscribers') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/logs') return json({ entries: [], total: 0, limit: 100, offset: 0, hasMore: false, store: 'memory', persistent: false, services: [] });
    return json({ error: 'not found' }, 404);
  }));
}

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
beforeEach(() => {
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
            <Route path="/system/:tab?" element={<SystemPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/subscribers/:key" element={<SubscriberPage />} />
            <Route path="/logs" element={<LogsPage />} />
          </Routes>
          <Where />
        </WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await act(async () => {});
}

describe('System → Server: Copies', () => {
  it('lists every copy with its role, version, host, heartbeat, what it runs, CPU and memory, this one marked', async () => {
    serve({ copies: answer([A, B]) });
    await mount('/system/server');
    const section = await screen.findByTestId('system-copies');
    const a = section.querySelector<HTMLElement>('[data-copy="copy-a"]')!;
    const b = section.querySelector<HTMLElement>('[data-copy="copy-b"]')!;
    expect(within(a).getByText('this copy')).toBeTruthy();
    expect(within(a).getByText('now')).toBeTruthy();
    expect(within(b).queryByText('this copy')).toBeNull();
    // 12.5 % of one core is 1.6 % of the 8 cores of the machine
    expect(within(a).getByText('1.6 % of 8 cores')).toBeTruthy();
    expect(within(a).getByText('300 MB')).toBeTruthy();
    expect(within(a).getByText('Jobs')).toBeTruthy();
    expect(within(a).getByText('Flows')).toBeTruthy();
    expect(within(a).getByText(/Groups consumed: 2/)).toBeTruthy();
    expect(within(b).getByText('7 s ago')).toBeTruthy();
    expect(within(b).getByText('2 GB')).toBeTruthy();
    expect(within(b).getByText(/Jobs · off/)).toBeTruthy();
    expect(within(b).queryByText('Flows')).toBeNull();
    expect(within(section).queryByText('The server runs as a single copy.')).toBeNull();
  });

  it('says "of one core" for a copy that did not send its cores', async () => {
    serve({ copies: answer([copy({ instanceId: 'copy-a', status: { cpu: 116, memory: 300 } })]) });
    await mount('/system/server');
    const section = await screen.findByTestId('system-copies');
    expect(within(section).getByText('116 % of one core')).toBeTruthy();
  });

  it('adds the start of the id to the name when two copies run on one host', async () => {
    serve({ copies: answer([A, copy({ instanceId: 'copy-b', self: false, host: 'alpha' })]) });
    await mount('/system/server');
    const section = await screen.findByTestId('system-copies');
    expect(within(section).getByText('alpha · copy-a')).toBeTruthy();
    expect(within(section).getByText('alpha · copy-b')).toBeTruthy();
  });

  it('says in words which problems the copies report', async () => {
    serve({ copies: answer([A, B], [problem({ kind: 'no_consumer', key: 'no_consumer:demo.group', title: 'No copy consumes demo.group' }), problem({ kind: 'jobs_not_run', key: 'jobs_not_run' }), problem({})]) });
    await mount('/system/server');
    const box = await screen.findByTestId('copies-problems');
    expect(within(box).getByText('No copy consumes demo.group')).toBeTruthy();
    expect(within(box).getByText('The group demo.group has events waiting and no copy consumes it.')).toBeTruthy();
    expect(within(box).getByText('No copy runs the jobs scheduler')).toBeTruthy();
    expect(within(box).getByText('The copies run different versions')).toBeTruthy();
    expect(within(box).getByText('1.0.0-beta.56, 1.0.0-beta.57')).toBeTruthy();
    expect(within(box).getByRole('link', { name: 'Open the group' }).getAttribute('href')).toBe('/events/subscribers/demo.group?from=queues');
  });

  it('says the server runs as a single copy when there is one', async () => {
    serve({ copies: answer([A]) });
    await mount('/system/server');
    const section = await screen.findByTestId('system-copies');
    expect(within(section).getByText('The server runs as a single copy.')).toBeTruthy();
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
  });

  it('has no section on a server without the route (404), or for a person who may not read it (403)', async () => {
    for (const copies of ['missing', 'forbidden'] as const) {
      serve({ copies });
      await mount('/system/server');
      await screen.findByTestId('system-server');
      await waitFor(() => expect(calls.some(u => u.includes('/status/copies'))).toBe(true));
      expect(screen.queryByTestId('system-copies')).toBeNull();
      cleanup();
    }
  });

  it('pages the copies when there are many', async () => {
    const many = Array.from({ length: 12 }, (_, i) => copy({ instanceId: `c${i}`, self: i === 0, host: `host-${String(i).padStart(2, '0')}` }));
    serve({ copies: answer(many) });
    await mount('/system/server');
    const section = await screen.findByTestId('system-copies');
    expect(within(section).getAllByRole('listitem').length).toBe(10);
    expect(section.querySelector('[data-copy="c0"]')).toBeTruthy();
    expect(section.querySelector('[data-copy="c11"]')).toBeNull();
  });
});

describe('System → Health: copies', () => {
  it('shows the failing entries of the other copies with the copy\'s name, and the copies:* entries like the others', async () => {
    const failing = copy({ instanceId: 'copy-b', self: false, host: 'beta', health: [{ id: 'mail', name: 'Mail relay', error: 'connection refused' }] });
    serve({
      copies: answer([A, failing]),
      services: [{ id: 'copies:versions', name: 'Copies run different versions', state: 'failing', lastError: '1.0.0-beta.56, 1.0.0-beta.57' }],
    });
    await mount('/system/health');
    const box = await screen.findByTestId('health-copies');
    expect(within(box).getByText('Mail relay')).toBeTruthy();
    expect(within(box).getByText('in beta')).toBeTruthy();
    expect(within(box).getByText('connection refused')).toBeTruthy();
    expect(screen.getByText('Copies run different versions')).toBeTruthy();
  });

  it('shows nothing extra when no other copy fails, or without the route', async () => {
    serve({ copies: 'missing', services: [{ id: 'a', name: 'Alpha mail', state: 'ok' }] });
    await mount('/system/health');
    await screen.findByText('Alpha mail');
    expect(screen.queryByTestId('health-copies')).toBeNull();
  });

  it('lists the other copy\'s failures even when this copy has no health entries', async () => {
    serve({ copies: answer([A, copy({ instanceId: 'copy-b', self: false, host: 'beta', health: [{ id: 'x', name: 'Disk' }] })]), services: [] });
    await mount('/system/health');
    const box = await screen.findByTestId('health-copies');
    expect(within(box).getByText('Disk')).toBeTruthy();
  });
});

describe('Events Overview: copies', () => {
  const sum = (copyId: string | null) => json(copyId === 'copy-b' ? stats(1, { instanceId: 'copy-b' }) : copyId === 'gone' ? { error: 'unknown_copy', code: 'unknown_copy' } : stats(2), copyId === 'gone' ? 404 : 200);

  it('says the numbers are summed over the copies and offers a copy selector that keeps the choice in the URL', async () => {
    serve({ copies: answer([A, B]), stats: sum });
    await mount('/events');
    expect((await screen.findByTestId('copies-sum-note')).textContent).toBe('Numbers summed over 2 copies. Choose a copy to see its own.');
    const selector = screen.getByRole('combobox', { name: 'Copy' });
    expect(selector.textContent).toContain('All copies');
    fireEvent.click(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'beta' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('copy=copy-b'));
    await waitFor(() => expect(calls.some(u => u.includes('/events/stats?') && u.includes('copy=copy-b'))).toBe(true));
    expect((await screen.findByTestId('copies-one-note')).textContent).toBe('Numbers of the copy beta only.');
    expect(screen.queryByTestId('copies-sum-note')).toBeNull();
  });

  it('opens on the copy named in the URL, and goes back to all copies with a note when the server no longer knows it', async () => {
    serve({ copies: answer([A, B]), stats: sum });
    await mount('/events?copy=gone');
    expect(await screen.findByText(/sent no heartbeat for two minutes/)).toBeTruthy();
    expect(calls.some(u => u.includes('/events/stats?') && u.includes('copy=gone'))).toBe(true);
    expect(calls.some(u => u.includes('/events/stats?') && !u.includes('copy='))).toBe(true);
    expect(screen.getByTestId('copies-sum-note')).toBeTruthy();
  });

  it('has no selector and no summed note with a single copy', async () => {
    serve({ copies: answer([A]), stats: () => json(stats(1, { instances: 1 })) });
    await mount('/events');
    await screen.findByTestId('events-tiles');
    expect(screen.queryByRole('combobox', { name: 'Copy' })).toBeNull();
    expect(screen.queryByTestId('copies-sum-note')).toBeNull();
  });

  it('has no selector on a server without the copies route, and keeps the older note', async () => {
    serve({ copies: 'missing', stats: () => json(stats(undefined)) });
    await mount('/events');
    await screen.findByTestId('events-tiles');
    expect(screen.queryByRole('combobox', { name: 'Copy' })).toBeNull();
    expect(screen.getByText(/2 copies of the server are running/)).toBeTruthy();
  });

  it('lists the copies\' problems under Needs attention with a link to the group\'s page or to System, and the Copies tile opens System → Server', async () => {
    serve({ copies: answer([A, B], [problem({ kind: 'no_consumer', key: 'no_consumer:demo.group' }), problem({ kind: 'outbox_not_run', key: 'outbox_not_run' })]), stats: sum });
    await mount('/events');
    const box = await screen.findByTestId('attention-copies');
    expect(within(box).getByText('No copy consumes demo.group')).toBeTruthy();
    expect(within(box).getByRole('link', { name: 'Open the group' }).getAttribute('href')).toBe('/events/subscribers/demo.group?from=queues');
    expect(within(box).getByText('No copy relays the event outbox')).toBeTruthy();
    expect(within(box).getByRole('link', { name: 'Open System' }).getAttribute('href')).toBe('/system/server');
    const tile = screen.getByText('Copies').closest('a')!;
    expect(tile.getAttribute('href')).toBe('/system/server');
    expect(tile.textContent).toContain('2');
    expect(tile.textContent).toContain('Problems: 2');
  });

  it('shows no copies problems when there are none', async () => {
    serve({ copies: answer([A, B]), stats: sum });
    await mount('/events');
    await screen.findByTestId('events-tiles');
    expect(screen.queryByTestId('attention-copies')).toBeNull();
  });
});

describe('Queues and the group page: consuming copies', () => {
  const GROUP = { group: 'jobs.events', pattern: 'job:*', source: 'jobs', purge: true, state: 'running', durable: true, parallel: 1, maxAttempts: 3, pending: 0, inFlight: 0, dead: 0, consumers: 2 };

  it('names the copies that consume a group in the Queues table', async () => {
    serve({ copies: answer([A, B]), groups: [GROUP, { ...GROUP, group: 'flows.waits', consumers: 1 }, { ...GROUP, group: 'orphan', consumers: 0 }] });
    await mount('/events?tab=queues');
    const rows = await screen.findAllByTestId('consumer-copies');
    await waitFor(() => expect(screen.getAllByTestId('consumer-copies')[0].textContent).toContain('alpha'));
    const [both, one, none] = screen.getAllByTestId('consumer-copies');
    expect(both.textContent).toBe('2alphabeta');
    expect(one.textContent).toBe('1alpha');
    expect(none.textContent).toBe('0');
    expect(both.getAttribute('title')).toBe('Consumed by: alpha, beta');
    expect(none.getAttribute('title')).toBe('No copy consumes this group.');
    expect(rows).toHaveLength(3);
  });

  it('shows the number alone on a server without the copies route', async () => {
    serve({ copies: 'missing', groups: [GROUP] });
    await mount('/events?tab=queues');
    const cell = await screen.findByTestId('consumer-copies');
    expect(cell.textContent).toBe('2');
    expect(cell.getAttribute('title')).toBeNull();
  });
});

describe('Logs: lines from another copy', () => {
  it('shows the name of the copy a line came from, and nothing on this copy\'s own lines', async () => {
    serve();
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/logs']}>
          <WebSocketProvider><LogsPage /></WebSocketProvider>
        </MemoryRouter>
      </I18nProvider>,
    );
    await screen.findByText('Log Output');
    const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    await act(async () => { socket.open(); });
    act(() => socket.emit({ type: 'log:entry', timestamp: '2026-12-26T10:00:01.000Z', level: 'WARN', message: 'disk almost full', source: 'disk', copy: 'beta', instanceId: 'copy-b' }));
    act(() => socket.emit({ type: 'log:entry', timestamp: '2026-12-26T10:00:02.000Z', level: 'INFO', message: 'local line', source: 'console' }));
    const badge = await screen.findByTestId('log-copy');
    expect(badge.textContent).toBe('beta · copy-b');
    expect(badge.getAttribute('title')).toBe('From the copy beta (copy-b)');
    expect(screen.getAllByTestId('log-copy')).toHaveLength(1);
    expect(screen.getByText('local line')).toBeTruthy();
  });
});
