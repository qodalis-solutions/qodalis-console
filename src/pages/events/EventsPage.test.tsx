// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import EventsPage from './EventsPage';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';
import { chooseOption } from '@qodalis/console-kit/testing';

let granted: string[] = ['*'];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  return { ...original, useExtensions: () => ({ extensions: [], loading: false, user: { id: '1', name: 'a' }, permissions: [], hasPermission: (p: string) => granted.includes('*') || granted.includes(p), reload: () => {} }) };
});

interface Call { method: string; url: string; body?: Record<string, unknown> }
let calls: Call[] = [];
const CATALOG = [
  { type: 'job:completed', description: 'A job run ended', group: 'Jobs', source: 'jobs', audience: { permission: 'jobs:read' }, schema: { type: 'object', properties: { jobId: { type: 'string', description: 'The job' }, duration: { type: 'number' } }, required: ['jobId'] }, sample: { jobId: 'nightly', duration: 12 }, triggers: true },
  { type: 'cache:invalidated', description: 'A cache tag was cleared', group: 'Cache', source: 'cache', audience: 'authenticated', triggers: false },
  { type: 'session-kicked', description: 'Your session ended', group: 'Access', source: 'users', audience: { user: true }, local: true },
  { type: 'store:order.created', description: 'An order was placed', group: 'Store', source: 'store', audience: 'internal', publishable: true, schema: { type: 'object', properties: { id: { type: 'number', title: 'Order' } }, required: ['id'] }, sample: { id: 7 } },
  { type: 'demo:ping', description: 'A ping', group: 'Demo', source: 'demo', audience: 'authenticated', publishable: true, schema: { type: 'object', properties: { note: {} } }, sample: { note: 'hi' } },
  { type: 'app:order-shipped', description: 'Shipped', group: 'Custom', source: 'custom', audience: 'authenticated', custom: true, publishable: true, schema: { type: 'object', properties: { orderId: { type: 'string' } } } },
  { type: 'events:types-changed', description: 'Custom types changed', group: 'Events', source: 'core', audience: 'internal', history: false, triggers: false },
  { type: 'payroll:run', description: 'A payroll run', group: 'Payroll', source: 'payroll', audience: { permission: 'payroll:read' } },
];
const GROUPS = [
  { group: 'flows.triggers', pattern: 'store:*', source: 'flows', pending: 2, inFlight: 1, dead: 3, lastDeliveredAt: '2026-12-25T10:00:00Z' },
  { group: 'audit.sink', pattern: '*', source: 'audit', pending: 0, inFlight: 0, dead: 0 },
];
const DEAD = [1, 2, 3].map(i => ({ id: `d${i}`, group: 'flows.triggers', event: { id: `e${i}`, type: 'store:order.paid', data: { n: i } }, attempts: 5, error: `boom ${i}`, failedAt: '2026-12-25T10:00:00Z' }));
const HISTORY = [
  { id: 'h1', type: 'flow:run-started', timestamp: '2026-12-25T10:00:00Z', source: 'flows', correlationId: 'corr-1', hops: 0, data: { runId: 'run-9', flowId: 'f1' } },
  { id: 'h2', type: 'job:started', timestamp: '2026-12-25T10:00:01Z', source: 'jobs', correlationId: 'corr-1', causationId: 'h1', hops: 1, data: { jobId: 'a' } },
  ...Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, type: 'user:created', timestamp: `2026-12-24T10:00:${String(i).padStart(2, '0')}Z`, source: 'users', hops: 0, data: {} })),
];

interface Options { choices?: 'missing'; transport?: 'missing' | 'durable' | 'memory'; history?: boolean; connections?: 'missing' | 'ok'; types?: unknown[]; system?: boolean; dead?: 'forbidden' | 'needs-confirm'; batches?: Array<{ count: number; more: boolean; before?: string }> }
function serve(options: Options = {}) {
  calls = [];
  const batches = [...(options.batches ?? [{ count: 3, more: false }])];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const paged = <T,>(items: T[]) => { const page = Number(q.get('page') ?? 1); const size = Number(q.get('size') ?? 20); return json({ items: items.slice((page - 1) * size, page * size), total: items.length }); };
    if (path === '/api/v1/qcli/capabilities') return json({ os: 'linux', shell: false, platform: 'node', version: '1', features: [], sockets: { events: [1, 2] } });
    if (path === '/api/v1/qcli/ws/clients') return json([{ id: 'c1', type: 'events', connectedAt: '2026-12-25T10:00:00Z', remoteAddress: '10.0.0.1' }]);
    if (path === '/api/v1/qcli/events/catalog') {
      const text = (q.get('q') ?? '').toLowerCase();
      return paged(CATALOG.filter(e => (!text || e.type.includes(text)) && (!q.get('source') || e.source === q.get('source'))));
    }
    if (path.startsWith('/api/v1/qcli/choices/') && options.choices !== 'missing') {
      const text = (q.get('q') ?? '').toLowerCase();
      const rows = path.endsWith('/event-types') ? CATALOG.map(e => ({ value: e.type, description: e.description })) : path.endsWith('/permissions') ? [{ value: 'orders:read', description: 'Read orders' }, { value: 'jobs:read' }] : null;
      if (!rows) return json({ error: 'unknown', code: 'unknown_choice_provider' }, 404);
      const items = rows.filter(r => !text || r.value.includes(text));
      return json({ items, total: items.length });
    }
    if (path === '/api/v1/qcli/events/history') {
      if (options.history === false) return json({ error: 'not found' }, 404);
      return paged(HISTORY.filter(e => (!q.get('correlationId') || e.correlationId === q.get('correlationId')) && (!q.get('type') || e.type.startsWith(q.get('type')!.replace('*', '')))));
    }
    if (path === '/api/v1/qcli/events/transport') return options.transport === 'missing' ? json({ error: 'not found' }, 404) : json({ name: options.transport === 'memory' ? 'memory' : 'database', durable: options.transport !== 'memory', instanceId: 'inst-1', instances: 2, groups: options.system ? GROUPS.map(g => ({ ...g, system: true })) : GROUPS });
    if (path === '/api/v1/qcli/events/connections') return options.connections === 'missing' ? json({ error: 'not found' }, 404) : json({ items: [{ id: 'k1', connectedAt: '2026-12-25T10:00:00Z', protocol: 2, userName: 'alice', address: '10.0.0.5', subscriptions: 3, sent: 40, dropped: 2 }], total: 1 });
    if (path === '/api/v1/qcli/events/publish') return init?.method === 'POST' ? json({ ok: true }) : json({}, 405);
    if (path === '/api/v1/qcli/events/types' && !init?.method) return json({ items: options.types ?? [{ type: 'app:order-shipped', description: 'Shipped', audience: 'authenticated', schema: { type: 'object', properties: { orderId: { type: 'string', description: 'Order' } } } }] });
    if (path === '/api/v1/qcli/events/types' && init?.method === 'POST') return json({}, 201);
    if (path.startsWith('/api/v1/qcli/events/types/')) return json({});
    if (path === '/api/v1/qcli/events/dead-letters') return json({ items: DEAD, total: 3 });
    if (/\/events\/groups\/[^/]+\/dead-letters\/(replay|discard)-all$/.test(path)) return json({ group: 'flows.triggers', ...(batches.shift() ?? { count: 0, more: false }) });
    if (path.startsWith('/api/v1/qcli/events/dead-letters/') && options.dead === 'forbidden') return json({ error: 'events:operate is required to replay or discard dead letters.' }, 403);
    if (path.startsWith('/api/v1/qcli/events/dead-letters/') && options.dead === 'needs-confirm' && !q.get('confirm')) return json({ error: 'This is a system group: confirm it by its name.', code: 'confirm_required' }, 409);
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
  granted = ['*'];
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

const tab = (name: string) => screen.getByRole('tab', { name });
const sockets = () => FakeWebSocket.instances;
const sendEvent = (type: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => act(async () => {
  const ws = sockets()[sockets().length - 1];
  ws.emit({ op: 'event', subs: [...ws.subscriptions.keys()], event: { id: `e-${type}`, type, time: '2026-12-25T10:00:00Z', source: 'test', data, ...extra } });
});

describe('Events tabs', () => {
  it('has Overview, Live, History, Catalog, Queues and Connections, the tab in the URL, and Overview by default', async () => {
    serve();
    await mount('/events');
    expect(await screen.findByRole('tab', { name: 'Queues' })).toBeTruthy();
    for (const name of ['Overview', 'Live', 'History', 'Catalog', 'Connections']) expect(tab(name)).toBeTruthy();
    expect(screen.getAllByRole('tab')[0].textContent).toBe('Overview');
    expect(tab('Overview').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(tab('Catalog'));
    await waitFor(() => expect(where()).toBe('/events?tab=catalog'));
    fireEvent.click(tab('Live'));
    await waitFor(() => expect(where()).toBe('/events?tab=live'));
    fireEvent.click(tab('Overview'));
    await waitFor(() => expect(where()).toBe('/events'));
  });

  it('leaves out tabs the person or the server does not have', async () => {
    granted = ['events:read'];
    serve({ transport: 'missing', history: false });
    await mount('/events?tab=delivery');
    await waitFor(() => expect(calls.some(c => c.url.includes('/events/transport'))).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole('tab', { name: 'Queues' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Connections' })).toBeNull();
    expect(tab('Live').getAttribute('aria-selected')).toBe('true');
  });

  it('without events:read the page says so and asks for nothing', async () => {
    granted = [];
    serve();
    await mount('/events');
    expect((await screen.findAllByRole('status')).length).toBeGreaterThan(0);
    expect(calls.filter(c => c.url.includes('/events'))).toEqual([]);
  });
});

describe('Live', () => {
  it('watches nothing until a pattern is chosen, then subscribes to exactly it and shows the events', async () => {
    serve();
    await mount('/events?tab=live');
    await act(async () => { sockets()[0].open(); });
    expect(screen.getByText(/Nothing is watched yet/)).toBeTruthy();
    expect([...sockets()[0].subscriptions.values()]).toEqual([]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Patterns' }), { target: { value: 'job:*' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect([...sockets()[0].subscriptions.values()]).toEqual([['job:*']]));
    expect(JSON.parse(localStorage.getItem('qcli_events_live_patterns')!)).toEqual(['job:*']);
    await sendEvent('job:started', { jobId: 'nightly' });
    expect(await screen.findByText('job:started')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop watching job:*' }));
    await waitFor(() => expect([...sockets()[0].subscriptions.values()]).toEqual([]));
  });

  it('remembers the last choice, opens an event with its envelope, Copy as JSON and the related events', async () => {
    localStorage.setItem('qcli_events_live_patterns', JSON.stringify(['flow:*']));
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (v: string) => { copied.push(v); } } });
    serve();
    await mount('/events?tab=live');
    await act(async () => { sockets()[0].open(); });
    await waitFor(() => expect([...sockets()[0].subscriptions.values()]).toEqual([['flow:*']]));
    await sendEvent('flow:run-started', { runId: 'run-9' }, { correlationId: 'corr-1' });
    fireEvent.click(await screen.findByText('flow:run-started'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('corr-1')).toBeTruthy();
    // related: the history of the same correlation id, drawn by causation
    expect(await within(dialog).findByText('job:started')).toBeTruthy();
    expect(calls.some(c => /history\?.*correlationId=corr-1/.test(c.url))).toBe(true);
    expect(within(dialog).getByRole('link', { name: 'Open the flow run' }).getAttribute('href')).toContain('run-9');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy as JSON' }));
    await waitFor(() => expect(copied).toHaveLength(1));
    expect(JSON.parse(copied[0])).toMatchObject({ type: 'flow:run-started', correlationId: 'corr-1', data: { runId: 'run-9' } });
  });

  it('counts the events the server dropped (lagged) and pauses and clears', async () => {
    localStorage.setItem('qcli_events_live_patterns', JSON.stringify(['job:*']));
    serve();
    await mount('/events?tab=live');
    await act(async () => { sockets()[0].open(); });
    await act(async () => { sockets()[0].emit({ op: 'lagged', dropped: 4 }); });
    expect(await screen.findByText(/4 events dropped/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Pause/ }));
    await sendEvent('job:started');
    expect(screen.queryByText('job:started')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Resume/ }));
    expect(await screen.findByText('job:started')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('job:started')).toBeNull();
  });
});

describe('History', () => {
  it('is paged and filtered on the server, all in the URL, and a row opens the event', async () => {
    serve();
    await mount('/events?tab=history');
    expect(await screen.findByText('flow:run-started')).toBeTruthy();
    expect(calls.some(c => /history\?.*page=1.*size=20/.test(c.url))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(where()).toContain('historypage=2'));
    // the type filter is a select fed by the event-types provider (server search), typed patterns accepted
    await chooseOption('Type pattern', 'job:completed');
    await waitFor(() => expect(where()).toContain('htype=job%3Acompleted'));
    expect(calls.some(c => c.url.startsWith('/api/v1/qcli/choices/event-types'))).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: 'Type pattern' }));
    fireEvent.change(await screen.findByRole('combobox', { name: /Search/ }), { target: { value: 'job:' } });
    fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    await waitFor(() => expect(where()).toMatch(/htype=job%3A(&|$)/));
    expect(where()).not.toContain('historypage');
    fireEvent.click(await screen.findByRole('button', { name: 'job:started' }));
    expect(within(await screen.findByRole('dialog')).getAllByText('job:started').length).toBeGreaterThan(0);
  });
});

describe('History without the choices route', () => {
  it('keeps the type pattern as a search box', async () => {
    serve({ choices: 'missing' });
    await mount('/events?tab=history');
    expect(await screen.findByText('flow:run-started')).toBeTruthy();
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Type pattern' }), { target: { value: 'job:' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Type pattern' }), { key: 'Enter' });
    await waitFor(() => expect(where()).toMatch(/htype=job%3A(&|$)/));
  });
});

describe('Live across tabs', () => {
  it('keeps what arrived while another tab was open, so a test event published from the Catalog is in Live', async () => {
    serve();
    localStorage.setItem('qcli_events_live_patterns', JSON.stringify(['store:*']));
    await mount('/events?tab=live');
    await act(async () => { sockets()[0].open(); });
    fireEvent.click(tab('Catalog'));
    await screen.findByText('job:completed');
    await sendEvent('store:order.created', { id: 7 });
    fireEvent.click(tab('Live'));
    expect((await screen.findAllByText('store:order.created')).length).toBeGreaterThan(0);
  });
});

describe('Catalog', () => {
  it('is paged and searched on the server, grouped by plugin, with who may see each type in words', async () => {
    serve();
    await mount('/events?tab=catalog');
    expect(await screen.findByText('job:completed')).toBeTruthy();
    expect(calls.some(c => /catalog\?.*page=1.*size=20/.test(c.url))).toBe(true);
    expect(screen.getByText('People with jobs:read')).toBeTruthy();
    expect(screen.getAllByText('Signed-in users').length).toBeGreaterThan(0);
    expect(screen.getByText('Only the user concerned')).toBeTruthy();
    expect(screen.getAllByText('Server only').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'jobs' })).toBeTruthy();
    expect(screen.getAllByText('Does not trigger automation').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the catalog…' }), { target: { value: 'cache' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search the catalog…' }), { key: 'Enter' });
    await waitFor(() => expect(where()).toContain('cq=cache'));
  });

  it('says a type is not kept in history, in the list and in its details', async () => {
    serve();
    await mount('/events?tab=catalog');
    await screen.findByText('events:types-changed');
    expect(screen.getAllByText('Not kept in history')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'events:types-changed' }));
    expect(within(await screen.findByRole('dialog')).getByText('Not kept in history')).toBeTruthy();
  });

  it('a type whose fields and sample are hidden from the caller opens with a note instead of them', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'payroll:run' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/sample of this type are hidden from you/i)).toBeTruthy();
    expect(within(dialog).queryByText('Fields of the data')).toBeNull();
    expect(within(dialog).queryByText('Sample')).toBeNull();
    // A type with nothing to hide says nothing of it
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    fireEvent.click(await screen.findByRole('button', { name: 'events:types-changed' }));
    expect(within(await screen.findByRole('dialog')).queryByText(/hidden from you/i)).toBeNull();
  });

  it('a type opens with its fields, sample and the delivery groups that react to it', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Fields of the data')).toBeTruthy();
    expect(within(dialog).getByText('Sample')).toBeTruthy();
    // store:* (flows.triggers) and * (audit.sink) match
    expect(await within(dialog).findByText('flows.triggers')).toBeTruthy();
    expect(within(dialog).getByText('audit.sink')).toBeTruthy();
  });

  it('publishes a test event from a form built from the schema, only with events:publish and for publishable types', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'job:completed' }));
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Publish a test event' })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' }).at(-1)!);
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish a test event' }));
    const publish = await screen.findByRole('button', { name: 'Publish' });
    await waitFor(() => expect((publish as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(publish);
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/events/publish'))).toHaveLength(1));
    expect(calls.find(c => c.url.endsWith('/events/publish'))!.body).toEqual({ type: 'store:order.created', data: { id: 7 } });
    expect(await screen.findByText(/Published/)).toBeTruthy();
  });

  it('publishes a type whose schema names its fields without types, typing them from the sample', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'demo:ping' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish a test event' }));
    const publish = await screen.findByRole('button', { name: 'Publish' });
    await waitFor(() => expect((publish as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(publish);
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/events/publish'))).toBe(true));
    expect(calls.find(c => c.url.endsWith('/events/publish'))!.body).toEqual({ type: 'demo:ping', data: { note: 'hi' } });
  });

  it('without events:publish there is no way to publish', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'store:order.created' }));
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Publish a test event' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New event type' })).toBeNull();
  });

  it('creates a custom type with a field list; Save stays off while the form is invalid', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'New event type' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true); // "app:" alone and no description
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Type' }), { target: { value: 'app:order-shipped2' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), { target: { value: 'Shipped' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a field' }));
    expect(save.disabled).toBe(true); // an unnamed field
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Field 1 name' }), { target: { value: 'orderId' } });
    expect(save.disabled).toBe(false);
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Who may see it' }), { target: { value: 'permission' } });
    expect(save.disabled).toBe(true); // a permission is needed
    // the permission is a select of the caller's permissions (provider `permissions`); typed names are accepted
    await waitFor(() => expect(calls.some(c => c.url.startsWith('/api/v1/qcli/choices/permissions'))).toBe(true));
    await act(async () => {});
    await chooseOption('Permission', 'orders:read');
    expect(save.disabled).toBe(false);
    expect(calls.some(c => c.url.startsWith('/api/v1/qcli/choices/permissions'))).toBe(true);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/events/types'))).toBe(true));
    expect(calls.find(c => c.method === 'POST' && c.url.endsWith('/events/types'))!.body).toEqual({
      type: 'app:order-shipped2', description: 'Shipped', audience: { permission: 'orders:read' },
      schema: { type: 'object', properties: { orderId: { type: 'string' } } },
    });
  });

  it('without the choices route the permission is a text field', async () => {
    serve({ choices: 'missing' });
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'New event type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Who may see it' }), { target: { value: 'permission' } });
    const field = await within(dialog).findByRole('textbox', { name: 'Permission' });
    fireEvent.change(field, { target: { value: 'orders:read' } });
    expect((field as HTMLInputElement).value).toBe('orders:read');
  });

  it('edits and deletes a custom type; the delete asks first', async () => {
    serve();
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'app:order-shipped' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit app:order-shipped' });
    expect((within(edit).getByRole('textbox', { name: 'Type' }) as HTMLInputElement).disabled).toBe(true);
    expect((within(edit).getByRole('textbox', { name: 'Field 1 name' }) as HTMLInputElement).value).toBe('orderId');
    fireEvent.change(within(edit).getByRole('textbox', { name: 'Description' }), { target: { value: 'Shipped out' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(c => c.method === 'PUT' && c.url.endsWith('/events/types/app%3Aorder-shipped'))).toBe(true));
    expect(calls.find(c => c.method === 'PUT')!.body).toMatchObject({ description: 'Shipped out', audience: 'authenticated' });
    // delete
    fireEvent.click(await screen.findByRole('button', { name: 'app:order-shipped' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete this type' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this event type?' });
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete this type' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/events/types/app%3Aorder-shipped'))).toBe(true));
  });
});

describe('A custom type whose fields are hidden', () => {
  it('cannot be saved from here (the form would wipe the fields it cannot see), and says why', async () => {
    serve({ types: [{ type: 'app:order-shipped', description: 'Shipped', audience: 'authenticated' }] });
    await mount('/events?tab=catalog');
    fireEvent.click(await screen.findByRole('button', { name: 'app:order-shipped' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Edit' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit app:order-shipped' });
    expect(within(edit).getByText(/fields are hidden from you/i)).toBeTruthy();
    expect((within(edit).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(edit).queryByRole('button', { name: 'Add a field' })).toBeNull();
  });
});

describe('Catalog on a server from before audiences', () => {
  it('has no audience column and no way to create a custom type', async () => {
    serve();
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await (original as typeof fetch)(input, init);
      if (!String(input).includes('/events/catalog')) return res;
      const body = await res.json() as { items: Record<string, unknown>[]; total: number };
      return json({ ...body, items: body.items.map(item => Object.fromEntries(Object.entries(item).filter(([k]) => k !== 'audience'))) });
    }));
    await mount('/events?tab=catalog');
    expect(await screen.findByText('job:completed')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Who may see it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New event type' })).toBeNull();
  });
});

describe('Delivery (a server without queues)', () => {
  it('shows the transport, its groups and, when not durable, that groups and dead letters are lost at restart', async () => {
    serve();
    await mount('/events?tab=delivery');
    expect(await screen.findByText('inst-1')).toBeTruthy();
    expect(screen.getByText('Durable')).toBeTruthy();
    expect(screen.getByText('flows.triggers')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
    cleanup();
    serve({ transport: 'memory' });
    await mount('/events?tab=delivery');
    expect((await screen.findByRole('note')).textContent).toContain('lost when the server restarts');
  });

  it('a group with dead letters opens them; Replay and Discard ask first, for the selection and for all', async () => {
    serve();
    await mount('/events?tab=delivery');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the dead letters of flows.triggers' }));
    await waitFor(() => expect(where()).toContain('group=flows.triggers'));
    const section = await screen.findByRole('region', { name: 'Dead letters of flows.triggers' });
    expect(await within(section).findByText('boom 1')).toBeTruthy();
    fireEvent.click(within(section).getByLabelText('Select d1'));
    fireEvent.click(within(section).getByLabelText('Select d3'));
    fireEvent.click(within(section).getByRole('button', { name: 'Replay selected (2)' }));
    const confirm = await screen.findByRole('dialog');
    expect(calls.some(c => c.url.endsWith('/replay'))).toBe(false);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Replay' }));
    await waitFor(() => expect(calls.filter(c => c.url.endsWith('/replay'))).toHaveLength(1));
    expect(calls.find(c => c.url.endsWith('/replay'))!.body).toEqual({ group: 'flows.triggers', ids: ['d1', 'd3'] });
    fireEvent.click(within(section).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.url.endsWith('/discard'))).toBe(false);
    fireEvent.click(within(section).getByRole('button', { name: 'Discard all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(calls.filter(c => c.url.includes('/dead-letters/discard-all'))).toHaveLength(1));
  });

  it('Replay all repeats with before while the server says more and shows the total', async () => {
    const began = '2026-12-26T09:30:00.000Z';
    serve({ batches: [{ count: 500, more: true, before: began }, { count: 500, more: true, before: '2026-12-26T09:45:00.000Z' }, { count: 120, more: false }] });
    await mount('/events?tab=delivery');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the dead letters of flows.triggers' }));
    const section = await screen.findByRole('region', { name: 'Dead letters of flows.triggers' });
    await within(section).findByText('boom 1');
    fireEvent.click(within(section).getByRole('button', { name: 'Replay all' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replay' }));
    const posts = () => calls.filter(c => c.method === 'POST' && c.url.includes('/dead-letters/replay-all'));
    await waitFor(() => expect(posts()).toHaveLength(3));
    const before = (c: Call) => new URL(c.url, 'http://x').searchParams.get('before');
    expect(before(posts()[0])).toBeNull();
    expect(before(posts()[1])).toBe(began);
    expect(before(posts()[2])).toBe(began);
    expect((await within(section).findByRole('status')).textContent).toContain('1,120 dead letters replayed');
    expect(calls.some(c => c.url.endsWith('/dead-letters/replay'))).toBe(false);
  });

  const openDead = async () => {
    await mount('/events?tab=delivery');
    fireEvent.click(await screen.findByRole('button', { name: 'Open the dead letters of flows.triggers' }));
    const section = await screen.findByRole('region', { name: 'Dead letters of flows.triggers' });
    await within(section).findByText('boom 1');
    return section;
  };

  it('without events:operate the dead letters can be read but not replayed or discarded', async () => {
    granted = ['events:read', 'events:admin'];
    serve();
    const section = await openDead();
    expect(within(section).queryByRole('button', { name: /Replay|Discard/ })).toBeNull();
    expect(within(section).queryByLabelText('Select d1')).toBeNull();
    expect(within(section).getByText(/need the permission events:operate/)).toBeTruthy();
  });

  it('a system group asks for its name and sends it as confirm', async () => {
    serve({ system: true });
    const section = await openDead();
    fireEvent.click(within(section).getByLabelText('Select d1'));
    fireEvent.click(within(section).getByRole('button', { name: 'Replay selected (1)' }));
    const dialog = await screen.findByRole('dialog');
    const replay = within(dialog).getByRole('button', { name: 'Replay' }) as HTMLButtonElement;
    expect(replay.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/name/i), { target: { value: 'flows.trigger' } });
    expect(replay.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/name/i), { target: { value: 'flows.triggers' } });
    expect(replay.disabled).toBe(false);
    fireEvent.click(replay);
    await waitFor(() => expect(calls.filter(c => c.url.includes('/dead-letters/replay'))).toHaveLength(1));
    const call = calls.find(c => c.url.includes('/dead-letters/replay'))!;
    expect(new URL(call.url, 'http://x').searchParams.get('confirm')).toBe('flows.triggers');
    expect(call.body).toEqual({ group: 'flows.triggers', ids: ['d1'] });
  });

  it('a group that is not known to be a system group but needs its name (409) asks for it and sends it', async () => {
    serve({ dead: 'needs-confirm' });
    const section = await openDead();
    fireEvent.click(within(section).getByLabelText('Select d1'));
    fireEvent.click(within(section).getByRole('button', { name: 'Discard selected (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/name/i)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('This is a system group: confirm it by its name.');
    fireEvent.change(within(dialog).getByLabelText(/name/i), { target: { value: 'flows.triggers' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(calls.filter(c => c.url.includes('/dead-letters/discard')).length).toBe(2));
    expect(new URL(calls.filter(c => c.url.includes('/dead-letters/discard'))[1].url, 'http://x').searchParams.get('confirm')).toBe('flows.triggers');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a refusal of the server (403) in its own words inside the dialog', async () => {
    serve({ dead: 'forbidden' });
    const section = await openDead();
    fireEvent.click(within(section).getByLabelText('Select d1'));
    fireEvent.click(within(section).getByRole('button', { name: 'Replay selected (1)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replay' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('events:operate is required to replay or discard dead letters.');
  });

  it('without events:admin the groups do not open dead letters', async () => {
    granted = ['events:read'];
    serve();
    await mount('/events?tab=delivery');
    await screen.findByText('flows.triggers');
    expect(screen.queryByRole('button', { name: /Open the dead letters/ })).toBeNull();
  });
});

describe('Connections', () => {
  it('lists who is connected, paged in the URL', async () => {
    serve();
    await mount('/events?tab=connections');
    expect(await screen.findByText('alice')).toBeTruthy();
    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getByText('10.0.0.5')).toBeTruthy();
    expect(calls.some(c => /connections\?.*page=1.*size=20/.test(c.url))).toBe(true);
  });

  it('an older server lists its sockets the old way, as protocol 1', async () => {
    serve({ connections: 'missing' });
    await mount('/events?tab=connections');
    expect(await screen.findByText('10.0.0.1')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
  });
});
