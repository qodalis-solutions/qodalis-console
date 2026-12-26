// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import EventsPage from '../EventsPage';
import TypePage from '../type/TypePage';
import SubscriberPage from '../subscriber/SubscriberPage';
import PublishDialog from '../PublishDialog';
import { readDelay, NO_DELAY } from './model';
import { I18nProvider } from '../../../i18n';
import { WebSocketProvider } from '../../../context/WebSocketContext';
import { setToken } from '../../../api/client';
import { FakeWebSocket, json } from '../../../test/fakes';
import type { EventCatalogItem, EventGroup, ScheduledEvent } from '../../../api/events';

let granted: string[] = ['*'];
vi.mock('../../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: [], hasPermission: (p: string) => granted.includes('*') || granted.includes(p), reload: () => {} }) };
});

const group = (over: Partial<EventGroup>): EventGroup => ({ group: 'g', pattern: 'x:*', source: 'core', purge: true, state: 'running', durable: false, parallel: 10, maxAttempts: 3, pending: 0, inFlight: 0, dead: 0, consumers: 1, ...over });
const GROUPS: EventGroup[] = [
  group({ group: 'demo.always-fails', pattern: 'demo:fail', pending: 4, dead: 3 }),
  group({ group: 'flows.triggers', pattern: '*', source: '@qodalis/cli-server-plugin-flows', system: true, pauseEffect: 'No flow is started by an event while this is paused', parallel: 1, pending: 2, dead: 5, ratePerSecond: 20 }),
  group({ group: 'identity.links', pattern: 'identity:*', system: true, purge: false, pending: 1 }),
  group({ group: 'idle', pattern: 'idle:*', pending: 0, dead: 0, state: 'paused', durable: false }),
];
const SCHEDULED: ScheduledEvent[] = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, type: i % 2 ? 'demo:ping' : 'demo:order', source: 'manual', notBefore: new Date(Date.now() + (i + 1) * 60_000).toISOString(), requestedAt: new Date(Date.now() - 1000).toISOString(), hops: 0, data: i === 0 ? { note: 'first' } : undefined }));
const CATALOG: EventCatalogItem[] = [
  { type: 'demo:ping', description: 'A ping', source: 'demo', audience: 'authenticated', publishable: true, schema: { type: 'object', properties: { note: { type: 'string' } } }, sample: { note: 'hi' } },
  { type: 'job:completed', description: 'A job ended', source: 'jobs', audience: 'authenticated', schema: { type: 'object', properties: { jobId: { type: 'string' } } }, sample: { jobId: 'a' } },
];

interface Calls { method: string; url: string; body?: Record<string, unknown> }
let calls: Calls[] = [];
interface Options {
  queues?: boolean;
  scheduled?: 'ok' | 'missing' | 'unsupported';
  /** the answers of replay-all, one per call */
  batches?: Array<{ count: number; more: boolean; before?: string }>;
  refuse?: { code: string; error: string; status: number };
  publishRefusal?: { code: string; error: string; status: number };
}
let state: EventGroup[] = [];
let scheduled: ScheduledEvent[] = [];
function serve(o: Options = {}) {
  calls = [];
  state = GROUPS.map(g => ({ ...g }));
  scheduled = SCHEDULED.map(s => ({ ...s }));
  const batches = [...(o.batches ?? [{ count: 3, more: false }])];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = decodeURIComponent(url.split('?')[0]);
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const page = Number(q.get('page') ?? 1);
    const size = Number(q.get('size') ?? 20);
    const paged = <T,>(items: T[]) => json({ items: items.slice((page - 1) * size, page * size), total: items.length });
    if (path === '/api/v1/qcli/capabilities') return json({ os: 'linux', shell: false, platform: 'node', version: '1', features: [], sockets: { events: [1, 2] } });
    if (path === '/api/v1/qcli/events/groups') {
      if (o.queues === false) return json({ error: 'not found' }, 404);
      const text = (q.get('q') ?? '').toLowerCase();
      return paged(state.filter(g => !text || g.group.includes(text)));
    }
    const action = /^\/api\/v1\/qcli\/events\/groups\/([^/]+)\/(.+)$/.exec(path);
    if (action && method === 'POST') {
      const g = state.find(x => x.group === action[1]);
      if (o.refuse) return json({ error: o.refuse.error, code: o.refuse.code }, o.refuse.status);
      if (!g) return json({ error: 'unknown group', code: 'unknown_group' }, 404);
      if (g.system && q.get('confirm') !== g.group) return json({ error: `${g.group} is a system group`, code: 'confirm_required' }, 409);
      if (action[2] === 'pause' || action[2] === 'resume') {
        const previous = g.state;
        g.state = action[2] === 'pause' ? 'paused' : 'running';
        return json({ group: g.group, state: g.state, previous, durable: g.durable, pauseEffect: g.pauseEffect });
      }
      if (action[2] === 'purge') { const purged = g.pending; g.pending = 0; return json({ group: g.group, purged }); }
      await new Promise(resolve => setTimeout(resolve, 15));
      const batch = batches.shift() ?? { count: 0, more: false };
      return json({ group: g.group, count: batch.count, more: batch.more, ...(batch.before ? { before: batch.before } : {}) });
    }
    if (path === '/api/v1/qcli/events/scheduled' && method === 'GET') {
      if (o.scheduled === 'missing') return json({ error: 'nf' }, 404);
      if (o.scheduled === 'unsupported') return json({ error: 'The transport cannot delay events', code: 'not_supported' }, 409);
      const type = q.get('type');
      return paged(scheduled.filter(s => !type || s.type === type));
    }
    if (path.startsWith('/api/v1/qcli/events/scheduled/') && method === 'DELETE') {
      const id = path.split('/').pop();
      const at = scheduled.findIndex(s => s.id === id);
      if (at < 0) return json({ error: 'gone', code: 'unknown_scheduled' }, 404);
      scheduled.splice(at, 1);
      return new Response(null, { status: 204 });
    }
    if (path === '/api/v1/qcli/events/stats') return json({ enabled: true, instanceId: 'i1', instances: 1, since: '2026-12-26T10:00:00Z', totals: { published: 1, delivered: 1, failed: 0, pending: 0, inFlight: 0, dead: 0, socketsSent: 0, socketsDropped: 0, connections: 0, rates: { published: 0, delivered: 0, failed: 0 }, scheduled: scheduled.length }, types: [], subscribers: [{ key: 'flows.triggers', kind: 'handler', source: 'flows', group: 'flows.triggers', delivered: 5, failed: 0, retried: 0, deadLettered: 0, pending: 2, inFlight: 0, dead: 5, rate: 1.5 }] });
    if (path === '/api/v1/qcli/events/stats/history') return json({ enabled: true, step: 10, points: [] });
    if (/^\/api\/v1\/qcli\/events\/(types|subscribers)\/.+\/stats$/.test(path)) return json({ enabled: true, key: 'k', kind: 'handler', source: 'core', type: 'x', published: 0, delivered: 0, failed: 0, retried: 0, deadLettered: 0, pending: 0, inFlight: 0, dead: 0, rate: 0, step: 10, points: [] });
    if (path === '/api/v1/qcli/events/subscribers') return json({ items: [{ kind: 'handler', pattern: '*', source: 'flows', group: 'flows.triggers', key: 'flows.triggers', system: true }, { kind: 'handler', pattern: 'demo:fail', source: 'core', group: 'demo.always-fails', key: 'demo.always-fails' }], total: 2 });
    if (path === '/api/v1/qcli/events/catalog') {
      const text = q.get('q') ?? '';
      return paged(CATALOG.filter(c => !text || c.type.includes(text)));
    }
    if (path === '/api/v1/qcli/events/history') return json({ items: [], total: 0, recorded: false });
    if (path === '/api/v1/qcli/events/transport') return json({ name: 'memory', durable: false, instanceId: 'inst-1', instances: 1, groups: [{ group: 'legacy.group', pattern: 'a:*', source: 'core', pending: 0, inFlight: 0, dead: 1 }] });
    if (path === '/api/v1/qcli/events/dead-letters') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/events/connections') return json({ items: [], total: 0 });
    if (path === '/api/v1/qcli/events/publish') {
      if (o.publishRefusal) return json({ error: o.publishRefusal.error, code: o.publishRefusal.code }, o.publishRefusal.status);
      return json({ id: 'e1', type: 'demo:ping', notBefore: '2027-01-01T10:00:00.000Z' }, 201);
    }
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
const posts = (suffix: string) => calls.filter(c => c.method === 'POST' && c.url.includes(suffix));
/** the `before` query of a call, null when it has none */
const beforeOf = (call: Calls) => new URL(call.url, 'http://x').searchParams.get('before');
const row = (name: string) => screen.getByRole('link', { name: `Open the page of ${name}` }).closest('tr') as HTMLElement;

describe('Queues tab', () => {
  it('replaces Delivery: a table of groups with state, depth, limits and consumers, and tab=delivery still opens it', async () => {
    serve();
    await mount('/events?tab=delivery');
    expect(await screen.findByRole('link', { name: 'Open the page of demo.always-fails' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Queues' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: 'Delivery' })).toBeNull();
    const flows = within(row('flows.triggers'));
    expect(flows.getByText('System')).toBeTruthy();
    expect(flows.getByText('Running')).toBeTruthy();
    expect(flows.getByText('1.5/s')).toBeTruthy(); // the rate of its subscriber
    expect(flows.getByText('up to 20/s')).toBeTruthy();
    expect(flows.getByText('1 in parallel')).toBeTruthy();
    // a paused group and a group with dead letters say so in words, not only in color
    expect(within(row('idle')).getByText('Paused')).toBeTruthy();
    expect(within(row('demo.always-fails')).getByText(/3/, { selector: 'span' }).textContent).toContain('⚠');
    expect(within(row('flows.triggers')).getByRole('link').getAttribute('href')).toBe('/events/subscribers/flows.triggers?from=queues');
  });

  it('searches and pages in the URL', async () => {
    serve();
    await mount('/events?tab=queues&groupssize=10');
    await screen.findByRole('link', { name: 'Open the page of idle' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search queues…' }), { target: { value: 'flows' } });
    await waitFor(() => expect(where()).toContain('gq=flows'), { timeout: 2000 });
    await waitFor(() => expect(calls.some(c => c.url.includes('/groups?') && c.url.includes('q=flows'))).toBe(true));
    expect(screen.queryByRole('link', { name: 'Open the page of idle' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the page of flows.triggers' })).toBeTruthy();
  });

  it('on a server without the queues (404) the tab is today\'s Delivery tab: the transport groups and their dead letters', async () => {
    serve({ queues: false });
    await mount('/events?tab=queues');
    expect(await screen.findByText('inst-1')).toBeTruthy();
    expect(screen.getByText('legacy.group')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Queues' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the dead letters of legacy.group' })).toBeTruthy();
  });
});

describe('Scheduled events need events:admin', () => {
  it('without it the list is not asked for and a note says why', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events?tab=queues&view=scheduled');
    expect(await screen.findByText('Scheduled events need the events:admin permission.')).toBeTruthy();
    expect(calls.some(c => c.url.includes('/events/scheduled'))).toBe(false);
  });
});

describe('A group\'s page', () => {
  it('without events:operate it shows no buttons and says who can act', async () => {
    granted = ['events:read', 'events:admin'];
    serve();
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    expect(within(actions).getByText(/need the permission events:operate/)).toBeTruthy();
    expect(within(actions).queryByRole('button')).toBeNull();
  });

  it('Pause shows what the server says a pause does and, for a pause that is not saved, that a restart ends it; Resume undoes it', async () => {
    serve();
    await mount('/events/subscribers/flows.triggers');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Pause' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/No flow is started by an event while this is paused/)).toBeTruthy();
    expect(within(dialog).getByText(/not saved: when the server restarts, flows.triggers runs again/)).toBeTruthy();
    expect(within(dialog).getByText(/2 are pending now/)).toBeTruthy();
    // a system group: the name has to be typed
    const confirm = within(dialog).getByRole('button', { name: 'Pause' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Name of the group'), { target: { value: 'flows.trigger' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Name of the group'), { target: { value: 'flows.triggers' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    expect(posts('/pause')).toHaveLength(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(posts('/pause')).toHaveLength(1));
    expect(posts('/pause')[0].url).toContain('confirm=flows.triggers');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await within(actions).findAllByText(/is paused/)).length).toBeGreaterThan(0);
    fireEvent.click(await within(actions).findByRole('button', { name: 'Resume' }));
    const resume = await screen.findByRole('dialog');
    fireEvent.change(within(resume).getByLabelText('Name of the group'), { target: { value: 'flows.triggers' } });
    fireEvent.click(within(resume).getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(posts('/resume')).toHaveLength(1));
    await waitFor(() => expect(within(actions).queryByRole('note')).toBeNull());
  });

  it('a group that is not a system group is paused without typing', async () => {
    serve();
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Pause' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Name of the group')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(posts('/pause')).toHaveLength(1));
    expect(posts('/pause')[0].url).not.toContain('confirm');
  });

  it('Purge names the group and the pending count; it is disabled, with the reason, for a group that may not be purged or has nothing pending', async () => {
    serve();
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Purge' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Purge demo.always-fails?');
    expect(dialog.textContent).toContain('the 4 pending events of demo.always-fails');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Purge' }));
    await waitFor(() => expect(posts('/purge')).toHaveLength(1));
    expect((await within(actions).findByRole('status')).textContent).toContain('4 pending events of demo.always-fails deleted');
    // nothing left to purge
    await waitFor(() => expect((within(actions).getByRole('button', { name: 'Purge' }) as HTMLButtonElement).disabled).toBe(true));
    expect(within(actions).getByText('demo.always-fails has no pending events to purge.')).toBeTruthy();
    cleanup();
    serve();
    await mount('/events/subscribers/identity.links');
    const locked = await screen.findByRole('region', { name: 'Actions' });
    expect((within(locked).getByRole('button', { name: 'Purge' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(locked).getByText(/identity.links cannot be purged/)).toBeTruthy();
  });

  it('Replay all asks again while the server says more, shows the progress and ends with the total', async () => {
    serve({ batches: [{ count: 500, more: true }, { count: 500, more: true }, { count: 120, more: false }] });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Replay all' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('The 3 dead letters of demo.always-fails');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replay all' }));
    await waitFor(() => expect(posts('/dead-letters/replay-all')).toHaveLength(3));
    expect((await within(actions).findByRole('status')).textContent).toContain('1,120 dead letters of demo.always-fails replayed');
  });

  it('Replay all sends no before on the first call and the first answer\'s before on every repeat', async () => {
    const began = '2026-12-26T09:30:00.000Z';
    serve({ batches: [{ count: 500, more: true, before: began }, { count: 500, more: true, before: '2026-12-26T09:45:00.000Z' }, { count: 7, more: false }] });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Replay all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replay all' }));
    await waitFor(() => expect(posts('/dead-letters/replay-all')).toHaveLength(3));
    const sent = posts('/dead-letters/replay-all');
    expect(beforeOf(sent[0])).toBeNull();
    expect(beforeOf(sent[1])).toBe(began);
    expect(beforeOf(sent[2])).toBe(began);
    expect((await within(actions).findByRole('status')).textContent).toContain('1,007 dead letters of demo.always-fails replayed');
  });

  it('Discard all carries the first answer\'s before on the repeats and keeps confirm for a system group', async () => {
    const began = '2026-12-26T09:30:00.000Z';
    serve({ batches: [{ count: 500, more: true, before: began }, { count: 5, more: false }] });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard all' }));
    await waitFor(() => expect(posts('/dead-letters/discard-all')).toHaveLength(2));
    const sent = posts('/dead-letters/discard-all');
    expect(beforeOf(sent[0])).toBeNull();
    expect(beforeOf(sent[1])).toBe(began);
    expect(new URL(sent[1].url, 'http://x').searchParams.get('confirm')).toBeNull();
  });

  it('an older server that answers no before is called as before, without before on any call', async () => {
    serve({ batches: [{ count: 500, more: true }, { count: 20, more: false }] });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Replay all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replay all' }));
    await waitFor(() => expect(posts('/dead-letters/replay-all')).toHaveLength(2));
    expect(posts('/dead-letters/replay-all').map(beforeOf)).toEqual([null, null]);
    expect((await within(actions).findByRole('status')).textContent).toContain('520 dead letters of demo.always-fails replayed');
  });

  it('the loop can be stopped between two calls', async () => {
    serve({ batches: Array.from({ length: 50 }, () => ({ count: 500, more: true })) });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard all' }));
    const stop = await screen.findByRole('button', { name: 'Stop' });
    fireEvent.click(stop);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts('/dead-letters/discard-all').length).toBeLessThan(50);
    expect((await within(actions).findByRole('status')).textContent).toMatch(/Stopped after .* More dead letters are left/);
  });

  it('shows the server\'s refusal in its own words and keeps the dialog open', async () => {
    serve({ refuse: { code: 'not_supported_by_transport', error: 'This transport cannot pause a group', status: 409 } });
    await mount('/events/subscribers/demo.always-fails');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Pause' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Pause' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This transport cannot pause a group');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a paused group says so on its page, with the sentence about the pause', async () => {
    serve();
    await mount('/events/subscribers/idle');
    const actions = await screen.findByRole('region', { name: 'Actions' });
    expect(within(actions).getByRole('note').textContent).toContain('idle is paused');
    expect(within(actions).getByRole('note').textContent).toContain('not saved');
    expect(within(actions).getByRole('button', { name: 'Resume' })).toBeTruthy();
  });
});

describe('Scheduled events', () => {
  it('the Overview has a card with the count and the next due that opens the list; the list pages in the URL and cancels after a confirmation', async () => {
    serve();
    await mount('/events');
    const card = await screen.findByRole('link', { name: /Scheduled/ });
    expect(card.textContent).toContain('12');
    expect(card.textContent).toContain('Next due');
    fireEvent.click(card);
    await waitFor(() => expect(where()).toBe('/events?tab=queues&view=scheduled'));
    expect(await screen.findByText(/first/)).toBeTruthy(); // the data of the first, as the server sent it
    expect(screen.getAllByRole('link', { name: /demo:/ })[0].getAttribute('href')).toContain('/events/types/demo%3A');
  });

  it('Cancel asks first, names the type, and removes the event; a released one says so', async () => {
    serve();
    await mount('/events?tab=queues&view=scheduled&schedsize=10');
    await screen.findByText(/first/);
    const cancels = screen.getAllByRole('button', { name: /Cancel the scheduled event/ });
    fireEvent.click(cancels[0]);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('demo:order');
    expect(dialog.textContent).toContain('will not be delivered');
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getAllByRole('button', { name: /Cancel the scheduled event/ })[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel the event' }));
    await waitFor(() => expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(1));
    expect(calls.find(c => c.method === 'DELETE')!.url).toContain('/scheduled/s0');
    expect(await screen.findByText('The scheduled event was cancelled')).toBeTruthy();
    // released meanwhile: 404 unknown_scheduled
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Cancel the scheduled event/ })).toHaveLength(10));
    scheduled.splice(0, 1);
    fireEvent.click(screen.getAllByRole('button', { name: /Cancel the scheduled event/ })[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel the event' }));
    expect(await screen.findByText('The event was already released.')).toBeTruthy();
  });

  it('pages in the URL', async () => {
    serve();
    await mount('/events?tab=queues&view=scheduled&schedsize=10');
    await screen.findByText(/first/);
    expect(screen.getAllByRole('row')).toHaveLength(11);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(where()).toContain('schedpage=2'));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3));
  });

  it('without events:operate there is no Cancel', async () => {
    granted = ['events:read', 'events:admin'];
    serve();
    await mount('/events?tab=queues&view=scheduled');
    await screen.findByText(/first/);
    expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull();
  });

  it('the card is absent on a 404 and on 409 not_supported', async () => {
    serve({ scheduled: 'missing' });
    await mount('/events');
    await screen.findByTestId('events-tiles');
    await act(async () => {});
    expect(screen.queryByRole('link', { name: /Scheduled/ })).toBeNull();
    cleanup();
    serve({ scheduled: 'unsupported' });
    await mount('/events');
    await screen.findByTestId('events-tiles');
    await act(async () => {});
    expect(screen.queryByRole('link', { name: /Scheduled/ })).toBeNull();
  });

  it('a type\'s page lists the scheduled events of that type only', async () => {
    serve();
    await mount('/events/types/demo%3Aping');
    const region = await screen.findByRole('region', { name: 'Scheduled events of this type' });
    expect(calls.some(c => c.url.includes('/scheduled?') && c.url.includes('type=demo%3Aping'))).toBe(true);
    expect(within(region).getAllByRole('row')).toHaveLength(7); // header + the 6 odd ones
  });
});

describe('Type page', () => {
  it('has Publish a test event with events:publish, which opens the dialog on the type; otherwise not', async () => {
    serve();
    await mount('/events/types/demo%3Aping');
    fireEvent.click(await screen.findByRole('button', { name: 'Publish a test event' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('demo:ping');
    cleanup();
    granted = ['events:read', 'events:admin'];
    serve();
    await mount('/events/types/demo%3Aping');
    await screen.findByRole('heading', { name: 'demo:ping' });
    expect(screen.queryByRole('button', { name: 'Publish a test event' })).toBeNull();
  });

  it('for a type nobody may publish by hand the button is there but off, with the reason', async () => {
    serve();
    await mount('/events/types/job%3Acompleted');
    const button = await screen.findByRole('button', { name: 'Publish a test event' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/cannot be published by hand/)).toBeTruthy();
  });

  it('shows the heading "Fields of the data" once', async () => {
    serve();
    await mount('/events/types/demo%3Aping');
    await screen.findByRole('heading', { name: 'demo:ping' });
    expect(screen.getAllByText('Fields of the data')).toHaveLength(1);
  });
});

describe('Publish dialog: Deliver later', () => {
  const item = CATALOG[0];
  const open = (onPublished = vi.fn()) => render(<I18nProvider><PublishDialog item={item} onClose={() => {}} onPublished={onPublished} /></I18nProvider>);
  const publish = () => screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement;

  it('sends the event at once by default', async () => {
    serve();
    const done = vi.fn();
    open(done);
    fireEvent.click(publish());
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls.find(c => c.url.endsWith('/publish'))!.body).toEqual({ type: 'demo:ping', data: { note: 'hi' } });
    expect(done).toHaveBeenCalledWith(undefined);
  });

  it('a delay in seconds, minutes or hours is sent as delaySeconds; Publish is off while it is invalid or over 7 days', async () => {
    serve();
    const done = vi.fn();
    open(done);
    fireEvent.click(screen.getByLabelText('After a delay'));
    expect(publish().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Enter a delay above zero.');
    const amount = screen.getByLabelText('Delay');
    fireEvent.change(amount, { target: { value: '0' } });
    expect(publish().disabled).toBe(true);
    fireEvent.change(amount, { target: { value: '-3' } });
    expect(publish().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'hours' } });
    fireEvent.change(amount, { target: { value: '169' } });
    expect(publish().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('At most 7 days ahead.');
    fireEvent.change(amount, { target: { value: '168' } });
    expect(publish().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'minutes' } });
    fireEvent.change(amount, { target: { value: '5' } });
    expect(screen.getByText(/Will be delivered/)).toBeTruthy();
    fireEvent.click(publish());
    await waitFor(() => expect(done).toHaveBeenCalledWith({ scheduledFor: '2027-01-01T10:00:00.000Z' }));
    expect(calls.find(c => c.url.endsWith('/publish'))!.body).toEqual({ type: 'demo:ping', data: { note: 'hi' }, delaySeconds: 300 });
  });

  it('a date and time is sent as notBefore, and has to be in the future and within 7 days', async () => {
    serve();
    open();
    fireEvent.click(screen.getByLabelText('At a date and time'));
    expect(publish().disabled).toBe(true);
    const at = screen.getByLabelText('Date and time');
    const local = (ms: number) => { const d = new Date(Date.now() + ms); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    fireEvent.change(at, { target: { value: local(-3_600_000) } });
    expect(publish().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Pick a moment in the future.');
    fireEvent.change(at, { target: { value: local(8 * 86_400_000) } });
    expect(publish().disabled).toBe(true);
    fireEvent.change(at, { target: { value: local(3_600_000) } });
    expect(publish().disabled).toBe(false);
    fireEvent.click(publish());
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/publish'))).toBe(true));
    const body = calls.find(c => c.url.endsWith('/publish'))!.body!;
    expect(body.delaySeconds).toBeUndefined();
    expect(typeof body.notBefore).toBe('string');
    expect(Date.parse(body.notBefore as string) - Date.now()).toBeGreaterThan(3_000_000);
  });

  it('shows delay_needs_database and too_many_scheduled in words', async () => {
    serve({ publishRefusal: { code: 'delay_needs_database', error: 'x', status: 409 } });
    open();
    fireEvent.click(screen.getByLabelText('After a delay'));
    fireEvent.change(screen.getByLabelText('Delay'), { target: { value: '10' } });
    fireEvent.click(publish());
    expect((await screen.findAllByRole('alert'))[0].textContent).toContain('need a database transport');
    cleanup();
    serve({ publishRefusal: { code: 'too_many_scheduled', error: 'x', status: 429 } });
    open();
    fireEvent.click(screen.getByLabelText('After a delay'));
    fireEvent.change(screen.getByLabelText('Delay'), { target: { value: '10' } });
    fireEvent.click(publish());
    expect((await screen.findAllByRole('alert'))[0].textContent).toContain('Too many events are already scheduled');
  });
});

describe('readDelay', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  it('reads each mode', () => {
    expect(readDelay(NO_DELAY, now)).toEqual({});
    expect(readDelay({ ...NO_DELAY, mode: 'after', amount: '1.5', unit: 'minutes' }, now).delay).toEqual({ delaySeconds: 90 });
    expect(readDelay({ ...NO_DELAY, mode: 'after', amount: 'x' }, now).error).toBe('delayInvalid');
    expect(readDelay({ ...NO_DELAY, mode: 'after', amount: '7', unit: 'hours' }, now).error).toBeUndefined();
    expect(readDelay({ ...NO_DELAY, mode: 'after', amount: '8', unit: 'hours' }, now).delay).toEqual({ delaySeconds: 28800 });
    expect(readDelay({ ...NO_DELAY, mode: 'after', amount: '10081', unit: 'minutes' }, now).error).toBe('delayTooLong');
    expect(readDelay({ ...NO_DELAY, mode: 'at', at: '' }, now).error).toBe('delayAtInvalid');
  });
});
