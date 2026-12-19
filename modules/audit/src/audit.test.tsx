// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, createApi, type ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { EXPORT, formatProperties, getAudit } from './api';
import { messages } from './messages';
import { chooseOption, fakeConsole, json, mountExtension, selectedText, type FakeServer } from '@qodalis/console-kit/testing';

const NOW = Date.now();
const ENTRIES = [
  { id: '1', timestamp: NOW - 60_000, event: 'login_failed', username: 'bob', actor: 'bob', metadata: { remoteAddress: '10.0.0.5' } },
  { id: '2', timestamp: NOW - 120_000, event: 'user_created', username: 'carol', actor: 'root', details: 'created by root' },
  { id: '3', timestamp: NOW - 180_000, event: 'data_query', username: 'root', actor: 'root',
    metadata: { source: 'demo-sqlite', query: 'SELECT 1', success: true, rowCount: 1, durationMs: 4 } },
];

let unmount: (() => void) | undefined;
let dashboard: ReturnType<typeof fakeConsole>;
/** The audit log's requests: the user filter's own list of users is left out. */
const auditRequests = () => dashboard.state.requests.filter(r => !r.path.startsWith('/api/v1/qcli/users'));

async function renderPage(server: FakeServer, path = '/') {
  dashboard = fakeConsole('audit', { server, path });
  unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
}

afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

describe('getAudit', () => {
  const recorder = () => {
    const paths: string[] = [];
    const api = createApi(async path => {
      paths.push(path);
      return json([]);
    });
    return { api, paths };
  };

  it('sends only the set filters, trimmed', async () => {
    const { api, paths } = recorder();
    await getAudit(api, { event: 'login', actor: ' alice ', username: '', limit: 51, offset: 50 });
    expect(paths[0]).toBe('/api/v1/qcli/audit?event=login&actor=alice&limit=51&offset=50');
  });

  it('asks for everything without filters', async () => {
    const { api, paths } = recorder();
    await getAudit(api);
    expect(paths[0]).toBe('/api/v1/qcli/audit');
  });
});

describe('formatProperties', () => {
  it('formats values as key=value, objects as JSON', () => {
    expect(formatProperties({ items: 32, source: 'bnr', ok: true, none: null, tags: ['a'], range: { from: 1 } }))
      .toEqual(['items=32', 'source=bnr', 'ok=true', 'none=null', 'tags=["a"]', 'range={"from":1}']);
  });

  it('is empty without properties', () => {
    expect(formatProperties(undefined)).toEqual([]);
    expect(formatProperties({})).toEqual([]);
  });
});

describe('audit page', () => {
  it('lists the entries with their facts, the activity and the most frequent events', async () => {
    await renderPage(() => json(ENTRIES));
    const table = await screen.findByRole('table');
    expect(within(table).getByText('login_failed')).toBeTruthy();
    expect(within(table).getByText('10.0.0.5')).toBeTruthy();
    expect(within(table).getByText('demo-sqlite')).toBeTruthy();
    expect(within(table).getByText('SELECT 1')).toBeTruthy();
    expect(screen.getByText('Activity')).toBeTruthy();
    expect(screen.getByText('Most frequent events')).toBeTruthy();
    expect(screen.getByText('3 entries · who did what, and when')).toBeTruthy();
    // The default range asks the server from 7 days back
    expect(auditRequests()[0].path).toMatch(/^\/api\/v1\/qcli\/audit\/stats\?/);
    expect(auditRequests().some(r => /^\/api\/v1\/qcli\/audit\?from=.+&limit=1000$/.test(r.path))).toBe(true);
  });

  it('searches from the page’s query (?q=), as the command palette opens it', async () => {
    await renderPage(() => json(ENTRIES), '/?q=carol');
    const table = await screen.findByRole('table');
    expect(within(table).getByText('user_created')).toBeTruthy();
    expect(within(table).queryByText('login_failed')).toBeNull();
    expect((screen.getByLabelText('Search the audit log…') as HTMLInputElement).value).toBe('carol');
  });

  it('picks the user filter from the users plugin and sends the same name as typed text did', async () => {
    const USERS = [{ name: 'bob', email: 'bob@x.io' }, { name: 'carol', email: 'carol@x.io' }];
    await renderPage(path => (path.startsWith('/api/v1/qcli/users') ? json({ items: USERS, total: 2 }) : json(ENTRIES)));
    await screen.findByRole('table');
    await chooseOption('About (user)', 'carol');
    expect(dashboard.state.path).toBe('/?user=carol');
    await waitFor(() => expect(auditRequests().some(r => /[?&]username=carol/.test(r.path))).toBe(true));
    expect(selectedText('About (user)')).toEqual(['carol']);
  });

  it('keeps the text input for the user filter without the users plugin', async () => {
    await renderPage(path => (path.startsWith('/api/v1/qcli/users') ? json({ error: 'Not Found' }, 404) : json(ENTRIES)));
    await screen.findByRole('table');
    const input = await screen.findByRole('textbox', { name: 'About (user)' });
    fireEvent.change(input, { target: { value: 'dan' } });
    expect(dashboard.state.path).toBe('/?user=dan');
  });

  it('keeps the filters in the query and asks the server for the event', async () => {
    await renderPage(() => json(ENTRIES));
    const table = await screen.findByRole('table');
    await act(async () => fireEvent.click(within(table).getByTitle('Show only login_failed')));
    expect(dashboard.state.path).toBe('/?event=login_failed');
    await waitFor(() => expect(auditRequests().some(r => r.path.includes('event=login_failed'))).toBe(true));

    await act(async () => fireEvent.click(screen.getByText('Clear')));
    expect(dashboard.state.path).toBe('/');
  });

  it('shows the server’s refusal', async () => {
    await renderPage(() => json({ error: 'forbidden: missing permission audit:read' }, 403));
    expect(await screen.findByText("You don't have access to this page")).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('audit:read');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('speaks the dashboard’s language', async () => {
    dashboard = fakeConsole('audit', { server: () => json(ENTRIES), language: 'ro' });
    unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
    expect(await screen.findByText('Activitate')).toBeTruthy();
  });
});

// From src/App.test.tsx "audit page"
describe('audit page (from the dashboard)', () => {
  it('lists entries with who, about what and their values, charts them, and filters by actor', async () => {
    const hourAgo = Date.now() - 3_600_000;
    const entries = [
      {
        id: 'a1', timestamp: hourAgo, event: 'role.save', username: '', actor: 'admin@example.com',
        target: 'role:editor', properties: { permissions: ['jobs.view'], count: 2 },
        metadata: { remoteAddress: '10.0.0.1' },
      },
      { id: 'a2', timestamp: hourAgo - 60_000, event: 'login_failed', username: 'bob', details: 'wrong password' },
    ];
    await renderPage(() => json(entries));

    // In the table and in the most frequent events and users
    expect((await screen.findAllByText('role.save')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('admin@example.com').length).toBe(2);
    expect(screen.getByText('role:editor')).toBeTruthy();
    expect(screen.getByText('permissions=["jobs.view"]')).toBeTruthy();
    expect(screen.getByText('count=2')).toBeTruthy();
    expect(screen.getByText('10.0.0.1')).toBeTruthy();
    expect(screen.getByText('wrong password')).toBeTruthy();
    expect(screen.getByText('Activity')).toBeTruthy();

    // The range's entries, as many as the server sends at once
    const paths = () => auditRequests().map(r => r.path);
    expect(paths().find(u => u.startsWith('/api/v1/qcli/audit?') && u.includes('limit=1000') && !u.includes('page='))).toMatch(/^\/api\/v1\/qcli\/audit\?from=[^&]+&limit=1000$/);

    await act(async () => fireEvent.change(screen.getByLabelText('By (user)'), { target: { value: ' admin@example.com ' } }));
    await waitFor(() => expect(paths().some(u => u.startsWith('/api/v1/qcli/audit?actor=admin%40example.com&from='))).toBe(true));
    expect(dashboard.state.path).toBe('/?actor=+admin%40example.com+');
  });
});

describe('audit messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const en = Object.keys(messages.audit.en);
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
      const own = messages.audit[code as Exclude<typeof code, 'en'>] ?? {};
      const missing = en.filter(key => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
      expect({ code, missing }).toEqual({ code, missing: [] });
    }
  });
});

describe('audit page loading, retry and paging', () => {
  it('shows a skeleton of the statistics, chart, top lists and table until the log arrives', async () => {
    const waiting: Array<(r: Response) => void> = [];
    let answered: Response | null = null;
    const answer = (r: Response) => { answered = r; waiting.forEach(resolve => resolve(r.clone())); };
    await renderPage(() => (answered ? Promise.resolve(answered.clone()) : new Promise<Response>(r => { waiting.push(r); })));

    const skeletons = screen.getAllByRole('status');
    expect(skeletons.map(s => s.textContent)).toEqual(['Loading statistics…', 'Loading the audit log…', 'Loading…', 'Loading…', 'Loading…']);
    expect(skeletons[1].querySelector('[style*="height: 162px"]')).not.toBeNull();

    await act(async () => answer(json(ENTRIES)));
    expect(await screen.findByText('created by root')).toBeTruthy();
    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('Retry after a failure loads the log', async () => {
    let fail = true;
    await renderPage(() => (fail ? json({ error: 'audit store offline' }, 500) : json(ENTRIES)));
    expect((await screen.findByRole('alert')).textContent).toContain('audit store offline');

    fail = false;
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })));
    expect(await screen.findByText('created by root')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('pages the entries with the kit controls (20 rows per page by default)', async () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      id: String(i), timestamp: NOW - i * 1000, event: 'user_updated', username: `user${i}`, actor: 'root', details: `change ${i}`,
    }));
    await renderPage(() => json(many));
    expect(await screen.findByText('change 0')).toBeTruthy();
    expect(screen.queryByText('change 20')).toBeNull();
    const pager = screen.getByRole('navigation', { name: 'Pages' });
    expect(pager.textContent).toContain('1–20 of 45');

    await act(async () => fireEvent.click(within(pager).getByRole('button', { name: 'Next' })));
    expect(screen.getByText('change 20')).toBeTruthy();
    expect(screen.queryByText('change 0')).toBeNull();
  });
});

describe('audit statistics', () => {
  const MIN = 60_000;
  const STATS_ENTRIES = [
    { id: 's1', timestamp: NOW - 1 * MIN, event: 'login', username: 'alice', actor: 'alice' },
    { id: 's2', timestamp: NOW - 2 * MIN, event: 'login_failed', username: 'bob', actor: 'bob' },
    { id: 's3', timestamp: NOW - 3 * MIN, event: 'login_failed', username: 'bob', actor: 'bob' },
    { id: 's4', timestamp: NOW - 4 * MIN, event: 'user_created', username: 'carol', actor: 'root' },
    { id: 's5', timestamp: NOW - 5 * MIN, event: 'user_updated', username: 'carol', actor: 'root' },
    { id: 's6', timestamp: NOW - 6 * MIN, event: 'user_updated', username: 'dave', actor: 'root' },
    { id: 's7', timestamp: NOW - 7 * MIN, event: 'data_query', username: 'root', actor: 'root' },
    { id: 's8', timestamp: NOW - 2 * 24 * 60 * MIN, event: 'config.update', username: '', actor: 'alice' },
  ];
  const midnight = () => new Date(Date.now()).setHours(0, 0, 0, 0);
  const today = (entries: { timestamp: number }[]) => entries.filter(e => e.timestamp >= midnight()).length;

  /** The cards: label, value and sub, in their order. */
  async function cards() {
    const section = await screen.findByRole('region', { name: 'Statistics' });
    return [...section.children].map(card => [...card.children].map(line => line.textContent));
  }

  /** Answers with the entries the server's actor filter keeps. */
  const byActor = (entries: typeof STATS_ENTRIES): FakeServer => path => {
    const actor = new URL(path, 'http://x').searchParams.get('actor');
    return json(actor ? entries.filter(e => e.actor === actor) : entries);
  };

  it('shows the events, active users, sign-ins and changes of the range above the chart', async () => {
    await renderPage(byActor(STATS_ENTRIES));
    expect(await cards()).toEqual([
      ['Events', '8', `Last 7 days · ${today(STATS_ENTRIES)} today`],
      ['Active users', '3', 'Most active: root'],
      ['Sign-ins', '1', '2 failed'],
      ['Changes', '4', 'Most frequent: user_updated'],
    ]);
    const section = screen.getByRole('region', { name: 'Statistics' });
    expect(section.className).toContain('grid-cols-2');
    expect(section.className).toContain('lg:grid-cols-4');
    expect(section.children[2].lastElementChild!.className).toContain('text-error');
    expect(section.compareDocumentPosition(screen.getByText('Activity')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows zeros for an empty log, with no highlight', async () => {
    await renderPage(() => json([]));
    expect(await cards()).toEqual([
      ['Events', '0', 'Last 7 days · 0 today'],
      ['Active users', '0', 'None'],
      ['Sign-ins', '0', 'None failed'],
      ['Changes', '0', 'No changes'],
    ]);
    const section = screen.getByRole('region', { name: 'Statistics' });
    expect(section.children[2].lastElementChild!.className).not.toContain('text-error');
  });

  it('holds the cards\u2019 place with four skeletons until the log arrives', async () => {
    const waiting: Array<(r: Response) => void> = [];
    let answered: Response | null = null;
    const answer = (r: Response) => { answered = r; waiting.forEach(resolve => resolve(r.clone())); };
    await renderPage(() => (answered ? Promise.resolve(answered.clone()) : new Promise<Response>(r => { waiting.push(r); })));
    const skeleton = screen.getAllByRole('status').find(s => s.textContent === 'Loading statistics…')!;
    expect(skeleton.querySelectorAll('.rounded-xl')).toHaveLength(4);
    expect(skeleton.parentElement!.className).toContain('lg:grid-cols-4');
    expect(screen.queryByRole('region', { name: 'Statistics' })).toBeNull();

    await act(async () => answer(json(STATS_ENTRIES)));
    expect((await cards())[0][1]).toBe('8');
    expect(screen.queryByText('Loading statistics…')).toBeNull();
  });

  it('shows no cards beside a failed log', async () => {
    await renderPage(() => json({ error: 'audit store offline' }, 500));
    expect((await screen.findByRole('alert')).textContent).toContain('audit store offline');
    expect(screen.queryByRole('region', { name: 'Statistics' })).toBeNull();
    expect(screen.queryByText('Loading statistics…')).toBeNull();
  });

  it('counts only the selected range, and says which', async () => {
    await renderPage(byActor(STATS_ENTRIES), '/?range=24h');
    const inDay = STATS_ENTRIES.filter(e => e.id !== 's8');
    expect(await cards()).toEqual([
      ['Events', '7', `Last 24 hours · ${today(inDay)} today`],
      ['Active users', '3', 'Most active: root'],
      ['Sign-ins', '1', '2 failed'],
      ['Changes', '3', 'Most frequent: user_updated'],
    ]);
  });

  it('marks a full page of entries as a lower bound', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: `m${i}`, timestamp: NOW - i * 1000, event: 'login', username: 'u', actor: 'u' }));
    await renderPage(() => json(many));
    expect((await cards())[0][1]).toBe('1,000+');
  });

  it('follows the filters: the search right away, the user from the server, keeping the cards meanwhile', async () => {
    const held: Array<() => void> = [];
    let hold = false;
    const server = byActor(STATS_ENTRIES);
    await renderPage((path, init) => (hold ? new Promise<Response>(r => { held.push(() => r(server(path, init) as Response)); }) : server(path, init)));
    expect((await cards())[0][1]).toBe('8');

    // The text search runs over what the server sent
    await act(async () => fireEvent.change(screen.getByLabelText('Search the audit log…'), { target: { value: 'carol' } }));
    await waitFor(async () => expect(await cards()).toEqual([
      ['Events', '2', `Last 7 days · ${today(STATS_ENTRIES.filter(e => e.username === 'carol'))} today`],
      ['Active users', '1', 'Most active: root'],
      ['Sign-ins', '0', 'None failed'],
      ['Changes', '2', 'Most frequent: user_created'],
    ]));
    await act(async () => fireEvent.change(screen.getByLabelText('Search the audit log…'), { target: { value: '' } }));

    // The actor filter asks the server again; the old numbers stay until it answers
    hold = true;
    await act(async () => fireEvent.change(screen.getByLabelText('By (user)'), { target: { value: 'bob' } }));
    await waitFor(() => expect(held.length).toBeGreaterThan(1));
    expect((await cards())[0][1]).toBe('8');
    expect(screen.queryByText('Loading statistics…')).toBeNull();

    await act(async () => held.forEach(release => release()));
    await waitFor(async () => expect(await cards()).toEqual([
      ['Events', '2', `Last 7 days · ${today(STATS_ENTRIES.filter(e => e.actor === 'bob'))} today`],
      ['Active users', '1', 'Most active: bob'],
      ['Sign-ins', '0', '2 failed'],
      ['Changes', '0', 'No changes'],
    ]));
  });

  it('updates live when an entry is recorded, keeping the cards while the log reloads', async () => {
    let entries = STATS_ENTRIES;
    let held: ((r: Response) => void) | null = null;
    const heldAll: Array<(r: Response) => void> = [];
    const listeners: Array<(event: Record<string, unknown>) => void> = [];
    dashboard = fakeConsole('audit', {
      server: () => (entries === STATS_ENTRIES ? json(entries) : new Promise<Response>(r => { held = r; heldAll.push(r); })),
    });
    dashboard.context.onServerEvent = (pattern, listener) => {
      if (pattern === 'audit:recorded') listeners.push(listener);
      return () => {};
    };
    unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
    expect((await cards())[2]).toEqual(['Sign-ins', '1', '2 failed']);

    const recorded = { id: 's9', timestamp: Date.now(), event: 'login_failed', username: 'eve', actor: 'eve' };
    entries = [recorded, ...STATS_ENTRIES];
    vi.useFakeTimers();
    try {
      act(() => listeners.forEach(l => l({ type: 'audit:recorded', ...recorded })));
      await act(async () => { vi.advanceTimersByTime(2000); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(held).toBeTypeOf('function'));
    // Reloading quietly: the cards stay, no skeleton
    expect((await cards())[2]).toEqual(['Sign-ins', '1', '2 failed']);
    expect(screen.queryByText('Loading statistics…')).toBeNull();

    await act(async () => heldAll.forEach(resolve => resolve(json(entries))));
    await waitFor(async () => expect(await cards()).toEqual([
      ['Events', '9', `Last 7 days · ${today(entries)} today`],
      ['Active users', '4', 'Most active: root'],
      ['Sign-ins', '1', '3 failed'],
      ['Changes', '4', 'Most frequent: user_updated'],
    ]));
  });

  it('is translated', async () => {
    dashboard = fakeConsole('audit', { server: () => json(STATS_ENTRIES), language: 'ro' });
    unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
    const section = await screen.findByRole('region', { name: 'Statistici' });
    expect(within(section).getByText('Autentificări')).toBeTruthy();
    expect(within(section).getByText('2 eșuate')).toBeTruthy();
    expect(within(section).getByText('Cel mai activ: root')).toBeTruthy();
  });
});

describe('audit page long value lists', () => {
  it('shows three values of an entry, +N more opens “Details of <event>” with all of them', async () => {
    const properties = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9, j: 10, k: 11, l: 12 };
    await renderPage(() => json([{ id: 'x1', timestamp: Date.now() - 60_000, event: 'config.save', username: 'root', actor: 'root', properties }]));
    const row = (await screen.findByText('a=1')).closest('tr')!;
    const values = within(row).getByRole('list', { name: 'Details' });
    expect(within(values).getAllByRole('listitem').map(li => li.textContent)).toEqual(['a=1', 'b=2', 'c=3', '+9 more']);
    fireEvent.click(within(values).getByRole('button', { name: '+9 more' }));
    const dialog = screen.getByRole('dialog', { name: 'Details of config.save' });
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(12);
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'l=' } });
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual(['l=12']);
  });
});

describe('audit server paging', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, timestamp: NOW - (i + 1) * 1000, event: i % 2 ? 'user_updated' : 'login', username: `user${i}`, actor: 'root', details: `change ${i}`,
  }));
  /** The Node server's audit answers: a page as `{ items, total }` (filters and `q` before paging), else the plain list. */
  const pagingServer = (entries: ReturnType<typeof many>): FakeServer => path => {
    const q = new URL(path, 'http://x').searchParams;
    if (!q.has('page')) return json(entries);
    const needle = (q.get('q') ?? '').toLowerCase();
    const found = entries
      .filter(e => !q.get('event') || e.event === q.get('event'))
      .filter(e => !needle || JSON.stringify(e).toLowerCase().includes(needle));
    const size = Number(q.get('size')); const page = Number(q.get('page'));
    return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
  };
  const pageCalls = () => auditRequests().map(r => new URLSearchParams(r.path.split('?')[1] ?? '')).filter(p => p.has('page'));

  it('asks for page 1 of 20, pages on the pager and keeps page and size in the URL', async () => {
    await renderPage(pagingServer(many(45)));
    expect(await screen.findByText('change 0')).toBeTruthy();
    expect(screen.queryByText('change 20')).toBeNull();
    expect([pageCalls()[0].get('page'), pageCalls()[0].get('size')]).toEqual(['1', '20']);
    // The statistics ask for the range's newest entries, once, and are not paged
    expect(auditRequests().filter(r => !r.path.includes('page=') && !r.path.includes('/stats')).length).toBe(1);

    const pager = screen.getByRole('navigation', { name: 'Pages' });
    expect(pager.textContent).toContain('1–20 of 45');
    await act(async () => fireEvent.click(within(pager).getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('change 20')).toBeTruthy();
    expect(dashboard.state.path).toBe('/?page=2');
    expect(pageCalls().pop()!.get('page')).toBe('2');

    // The sizes offered are the ones the server accepts (at most 100)
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('option', { name: '50' })));
    await waitFor(() => expect(dashboard.state.path).toBe('/?size=50'));
    expect(await screen.findByText('change 44')).toBeTruthy();
  });

  it('sends the text search to the server and starts over from the first page', async () => {
    await renderPage(pagingServer(many(45)), '/?page=2');
    expect(await screen.findByText('change 20')).toBeTruthy();
    await act(async () => fireEvent.change(screen.getByLabelText('Search the audit log…'), { target: { value: 'user3' } }));
    await waitFor(() => expect(dashboard.state.path).toBe('/?q=user3'));
    await waitFor(() => expect(pageCalls().some(p => p.get('q') === 'user3' && p.get('page') === '1')).toBe(true));
    // A search covers the whole log, not the loaded page: user3, user30..user39 across the pages
    expect(await screen.findByText('change 3')).toBeTruthy();
    expect(screen.queryByText('change 20')).toBeNull();
    expect(pageCalls().pop()!.get('size')).toBe('20');
  });

  it('starts over from the first page when a filter changes', async () => {
    await renderPage(pagingServer(many(45)), '/?page=2');
    const table = await screen.findByRole('table');
    expect(await within(table).findByText('change 20')).toBeTruthy();
    await act(async () => fireEvent.click(within(table).getAllByTitle('Show only login')[0]));
    expect(dashboard.state.path).toBe('/?event=login');
    await waitFor(() => expect(pageCalls().some(p => p.get('event') === 'login' && p.get('page') === '1')).toBe(true));
  });

  it('moves back to the last page when the page in the URL is past the end', async () => {
    await renderPage(pagingServer(many(45)), '/?page=9');
    await waitFor(() => expect(dashboard.state.path).toBe('/?page=3'));
    expect(await screen.findByText('change 44')).toBeTruthy();
  });

  it('pages in the browser the plain list of a server that does not page', async () => {
    await renderPage(() => json(many(45)));
    expect(await screen.findByText('change 0')).toBeTruthy();
    expect(screen.queryByText('change 20')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Pages' }).textContent).toContain('1–20 of 45');
    // It still asks for a page, and for the most entries an old server gives at once
    expect(pageCalls()[0].get('limit')).toBe('1000');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('change 20')).toBeTruthy();
  });

  it('searches the plain list of a server that does not page in the browser too', async () => {
    await renderPage(() => json(many(45)), '/?q=user7');
    expect(await screen.findByText('change 7')).toBeTruthy();
    expect(screen.queryByText('change 6')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('shows no pager when everything fits on a page', async () => {
    await renderPage(pagingServer(many(5)));
    expect(await screen.findByText('change 4')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});

describe('audit statistics from the server', () => {
  const MIN = 60_000;
  const LOG = [
    { id: 'a1', timestamp: NOW - 1 * MIN, event: 'login', username: 'alice', actor: 'alice' },
    { id: 'a2', timestamp: NOW - 2 * MIN, event: 'login_failed', username: 'bob', actor: 'bob' },
    { id: 'a3', timestamp: NOW - 3 * MIN, event: 'login_failed', username: 'bob', actor: 'bob' },
    { id: 'a4', timestamp: NOW - 4 * MIN, event: 'user_created', username: 'carol', actor: 'root' },
    { id: 'a5', timestamp: NOW - 5 * MIN, event: 'user_updated', username: 'carol', actor: 'root' },
    { id: 'a6', timestamp: NOW - 6 * MIN, event: 'user_updated', username: 'dave', actor: 'root' },
    { id: 'a7', timestamp: NOW - 2 * 24 * 60 * MIN, event: 'config.update', username: '', actor: 'alice' },
  ];
  type Log = typeof LOG;

  /** The Node server's `/audit/stats` and paged `/audit`: filters and `q` first, then counted over the whole range. */
  const statsServer = (log: Log, { actors = true, answerStats = true, byEvent = true, oldest = true }: { actors?: boolean; answerStats?: boolean; byEvent?: boolean; oldest?: boolean } = {}): FakeServer => path => {
    const url = new URL(path, 'http://x');
    const q = url.searchParams;
    const found = log
      .filter(e => !q.get('event') || e.event === q.get('event'))
      .filter(e => !q.get('actor') || e.actor === q.get('actor'))
      .filter(e => !q.get('username') || e.username === q.get('username'))
      .filter(e => !q.get('q') || JSON.stringify(e).toLowerCase().includes(q.get('q')!.toLowerCase()))
      .filter(e => !q.get('from') || e.timestamp >= Date.parse(q.get('from')!))
      .filter(e => !q.get('to') || e.timestamp < Date.parse(q.get('to')!));
    if (url.pathname.endsWith('/stats')) {
      if (!answerStats) return json({ error: 'not found' }, 404);
      const from = Date.parse(q.get('from')!);
      const to = Date.parse(q.get('to')!);
      const n = Number(q.get('buckets'));
      const size = Math.floor((to - from) / n);
      const counts = new Array<number>(n).fill(0);
      const events = Array.from({ length: n }, () => new Map<string, number>());
      found.forEach(e => {
        const i = Math.min(n - 1, Math.floor((e.timestamp - from) / size));
        counts[i]++;
        events[i].set(e.event, (events[i].get(e.event) ?? 0) + 1);
      });
      const tally = (key: 'event' | 'actor') => {
        const map = new Map<string, number>();
        found.forEach(e => e[key] && map.set(e[key], (map.get(e[key]) ?? 0) + 1));
        return [...map].map(([name, count]) => ({ [key]: name, count })).sort((a, b) => b.count - a.count || String(Object.values(a)[0]).localeCompare(String(Object.values(b)[0])));
      };
      return json({
        total: found.length,
        buckets: counts.map((count, i) => ({ start: new Date(from + i * size).toISOString(), end: new Date(i === n - 1 ? to : from + (i + 1) * size).toISOString(), count,
          ...(byEvent ? { byEvent: [...events[i]].map(([event, c]) => ({ event, count: c })).sort((a, b) => b.count - a.count || a.event.localeCompare(b.event)) } : {}),
        })),
        byEvent: tally('event'),
        ...(oldest ? { oldest: found.length ? Math.min(...found.map(e => e.timestamp)) : null, newest: found.length ? Math.max(...found.map(e => e.timestamp)) : null } : {}),
        ...(actors ? { actors: new Set(found.map(e => e.actor)).size, byActor: tally('actor') } : {}),
      });
    }
    if (!q.has('page')) return json(found);
    const size = Number(q.get('size')); const page = Number(q.get('page'));
    return json({ items: found.slice((page - 1) * size, page * size), total: found.length });
  };

  const calls = (needle: string) => auditRequests().filter(r => r.path.includes(needle));
  const statsCalls = () => calls('/audit/stats').map(r => new URLSearchParams(r.path.split('?')[1]));
  /** The big (non-stats) load of the newest 1000 entries. */
  const bigLoads = () => auditRequests().filter(r => r.path.includes('limit=1000') && !r.path.includes('page=') && !r.path.includes('/stats'));
  async function cards() {
    const section = await screen.findByRole('region', { name: 'Statistics' });
    return [...section.children].map(card => [...card.children].map(line => line.textContent));
  }
  const midnight = () => new Date(Date.now()).setHours(0, 0, 0, 0);
  const todayCount = (log: Log) => log.filter(e => e.timestamp >= midnight()).length;

  it('asks for the table and the statistics with the same from and to', async () => {
    await renderPage(statsServer(LOG));
    await cards();
    await waitFor(() => expect(calls('/audit?').some(r => r.path.includes('page='))).toBe(true));
    const range = (p: URLSearchParams) => [p.get('from'), p.get('to')];
    const table = new URLSearchParams(calls('/audit?').find(r => r.path.includes('page='))!.path.split('?')[1]);
    const stats = statsCalls()[0];
    expect(range(table)).toEqual(range(stats));
    // The hour-rounded window of the statistics, not "now minus 7 days"
    expect(Date.parse(stats.get('to')!) % 3_600_000).toBe(0);
  });

  it('draws the chart, cards and top lists from one stats answer, without loading the newest 1000 entries', async () => {
    await renderPage(statsServer(LOG));
    expect(await cards()).toEqual([
      ['Events', '7', `Last 7 days · ${todayCount(LOG)} today`],
      ['Active users', '3', 'Most active: root'],
      ['Sign-ins', '1', '2 failed'],
      ['Changes', '4', 'Most frequent: user_updated'],
    ]);
    // No "+" and no "latest 1000" note: the figures count the whole range
    expect(screen.getByText('Entries over time by kind · click a column to list its entries')).toBeTruthy();
    expect(screen.queryByText(/latest 1[,.]?000/)).toBeNull();
    const events = screen.getByText('Most frequent events').parentElement!;
    expect([...events.querySelectorAll('li')].map(li => li.textContent)).toEqual(['login_failed2', 'user_updated2', 'config.update1', 'login1', 'user_created1']);
    const actors = screen.getByText('Most active users').parentElement!;
    expect([...actors.querySelectorAll('li')].map(li => li.textContent)).toEqual(['root3', 'alice2', 'bob2']);

    // One range request (28 columns) and one for today (1), and no load of the newest entries
    await waitFor(() => expect(statsCalls()).toHaveLength(2));
    expect(statsCalls().map(p => p.get('buckets')).sort()).toEqual(['1', '28']);
    expect(bigLoads()).toHaveLength(0);
    const today = statsCalls().find(p => p.get('buckets') === '1')!;
    expect(Date.parse(today.get('from')!)).toBe(midnight());
  });

  it('keeps the actors card out, with three cards and one top list, when the answer has no actors', async () => {
    await renderPage(statsServer(LOG, { actors: false }));
    expect(await cards()).toEqual([
      ['Events', '7', `Last 7 days · ${todayCount(LOG)} today`],
      ['Sign-ins', '1', '2 failed'],
      ['Changes', '4', 'Most frequent: user_updated'],
    ]);
    expect(screen.queryByText('Most active users')).toBeNull();
    expect(screen.getByText('Most frequent events')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Statistics' }).className).toContain('sm:grid-cols-3');
  });

  it('asks the server once per filter change, with the filters, and shows the filtered figures', async () => {
    await renderPage(statsServer(LOG));
    await cards();
    await waitFor(() => expect(statsCalls()).toHaveLength(2));
    await act(async () => fireEvent.change(screen.getByLabelText('By (user)'), { target: { value: 'bob' } }));
    await waitFor(() => expect(statsCalls()).toHaveLength(4));
    expect(statsCalls().slice(2).every(p => p.get('actor') === 'bob')).toBe(true);
    await waitFor(async () => expect(await cards()).toEqual([
      ['Events', '2', `Last 7 days · ${todayCount(LOG.filter(e => e.actor === 'bob'))} today`],
      ['Active users', '1', 'Most active: bob'],
      ['Sign-ins', '0', '2 failed'],
      ['Changes', '0', 'No changes'],
    ]));
    expect(bigLoads()).toHaveLength(0);

    // The text search is a server filter too
    await act(async () => fireEvent.change(screen.getByLabelText('Search the audit log…'), { target: { value: 'user3' } }));
    await waitFor(() => expect(statsCalls().some(p => p.get('q') === 'user3')).toBe(true));
    expect(statsCalls().filter(p => p.get('q') === 'user3')).toHaveLength(2);
  });

  it('counts the whole range of "all" from the log’s oldest entry', async () => {
    await renderPage(statsServer(LOG), '/?range=all');
    expect((await cards())[0][1]).toBe('7');
    const main = statsCalls().find(p => p.get('buckets') === '30')!;
    expect(Date.parse(main.get('from')!)).toBe(LOG[LOG.length - 1].timestamp);
    expect(bigLoads()).toHaveLength(0);
    // The oldest entry comes with the first stats answer: no page request for it
    expect(calls('page=')).toHaveLength(1);
    expect(calls('page=')[0].path).not.toContain('size=1&');
    expect(statsCalls().filter(p => p.get('buckets') === '1')).toHaveLength(2);
  });

  it('falls back to a page request for the oldest entry when the stats answer has no `oldest`', async () => {
    await renderPage(statsServer(LOG, { oldest: false }), '/?range=all');
    expect((await cards())[0][1]).toBe('7');
    const main = statsCalls().find(p => p.get('buckets') === '30')!;
    expect(Date.parse(main.get('from')!)).toBe(LOG[LOG.length - 1].timestamp);
    expect(calls('page=7&size=1')).toHaveLength(1);
  });

  describe('columns split by kind', () => {
    const withWidth = async (run: () => Promise<void>) => {
      const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
      try { await run(); } finally { width.mockRestore(); }
    };
    const columnLabels = async () => {
      const group = await screen.findByRole('group', { name: 'Activity' });
      return within(group).getAllByRole('button').map(c => c.getAttribute('aria-label')!);
    };

    it('shows failures in the column labels, kind counts in the legend and the by-kind note', async () => {
      await withWidth(async () => {
        await renderPage(statsServer(LOG));
        await cards();
        const labels = await columnLabels();
        expect(labels).toHaveLength(28);
        // login_failed x2 (failure), login + user_created (access), user_updated x2 (other): one column or a few
        const failures = labels.map(l => /entries (\d+), failures (\d+)$/.exec(l)).filter(Boolean).map(m => Number(m![2]));
        expect(failures).toHaveLength(28);
        expect(failures.reduce((a, b) => a + b, 0)).toBe(2);
        expect(screen.getByText('Entries over time by kind · click a column to list its entries')).toBeTruthy();
        const legend = screen.getByText('Failures').closest('li, div')!.parentElement!.textContent!;
        expect(legend).toMatch(/Failures\s*2/);
        expect(legend).toMatch(/Sign-ins and creations\s*2/);
        expect(legend).toMatch(/Other\s*3/);
        expect(legend).toMatch(/Removals\s*0/);
      });
    });

    it('keeps single-colour columns and the total note when the answer has no byEvent', async () => {
      await withWidth(async () => {
        await renderPage(statsServer(LOG, { byEvent: false }));
        await cards();
        const labels = await columnLabels();
        expect(labels.every(l => !/failures/i.test(l))).toBe(true);
        expect(labels.some(l => /: [1-9]\d*$/.test(l))).toBe(true);
        expect(screen.getByText('Entries over time · click a column to list its entries')).toBeTruthy();
      });
    });
  });

  it('picking a column lists that column’s entries in the table', async () => {
    // jsdom has no layout: give the chart a width so it draws its columns
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    try {
      await pickColumn();
    } finally {
      width.mockRestore();
    }
  });

  async function pickColumn() {
    await renderPage(statsServer(LOG));
    await cards();
    const group = await screen.findByRole('group', { name: 'Activity' });
    const columns = within(group).getAllByRole('button');
    expect(columns).toHaveLength(28);
    // The column of the entries recorded a few minutes ago holds the last ones of the 7 days
    const column = columns.filter(c => /: (entries [1-9]\d*, failures \d+|[1-9]\d*)$/.test(c.getAttribute('aria-label')!)).pop()!;
    await act(async () => fireEvent.click(column));
    await waitFor(() => expect(dashboard.state.path).toMatch(/^\/\?at=\d+$/));
    const at = Number(new URLSearchParams(dashboard.state.path.split('?')[1]).get('at'));
    await waitFor(() => expect(calls('/audit?').some(r => {
      const p = new URLSearchParams(r.path.split('?')[1]);
      return p.has('page') && Date.parse(p.get('from')!) === at && p.has('to');
    })).toBe(true));
    // The cards and the chart keep counting the range
    expect((await cards())[0][1]).toBe('7');
  }

  it('reloads the statistics once on a recorded entry', async () => {
    const listeners: Array<(event: Record<string, unknown>) => void> = [];
    dashboard = fakeConsole('audit', { server: statsServer(LOG) });
    dashboard.context.onServerEvent = (pattern, listener) => {
      if (pattern === 'audit:recorded') listeners.push(listener);
      return () => {};
    };
    unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
    await cards();
    await waitFor(() => expect(statsCalls()).toHaveLength(2));

    vi.useFakeTimers();
    try {
      act(() => listeners.forEach(l => l({ type: 'audit:recorded', id: 'x', timestamp: Date.now(), event: 'login', username: 'eve', actor: 'eve' })));
      await act(async () => { vi.advanceTimersByTime(2000); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(statsCalls()).toHaveLength(4));
    expect(bigLoads()).toHaveLength(0);
  });

  describe('without /audit/stats (404)', () => {
    it('counts the newest 1000 entries here, as before, and probes the endpoint only once', async () => {
      await renderPage(statsServer(LOG, { answerStats: false }));
      expect(await cards()).toEqual([
        ['Events', '7', `Last 7 days · ${todayCount(LOG)} today`],
        ['Active users', '3', 'Most active: root'],
        ['Sign-ins', '1', '2 failed'],
        ['Changes', '4', 'Most frequent: user_updated'],
      ]);
      expect(screen.getByText('Entries over time by kind · click a column to list its entries')).toBeTruthy();
      expect(bigLoads()).toHaveLength(1);
      expect(bigLoads()[0].path).toMatch(/limit=1000$/);

      await act(async () => fireEvent.change(screen.getByLabelText('By (user)'), { target: { value: 'bob' } }));
      await waitFor(() => expect(bigLoads()).toHaveLength(2));
      expect(calls('/audit/stats')).toHaveLength(2);
      await waitFor(async () => expect((await cards())[0][1]).toBe('2'));
    });

    it('marks a full load as a lower bound with the latest-entries note', async () => {
      const many = Array.from({ length: 1000 }, (_, i) => ({ id: `m${i}`, timestamp: NOW - i * 1000, event: 'login', username: 'u', actor: 'u' }));
      await renderPage(statsServer(many, { answerStats: false }));
      expect((await cards())[0][1]).toBe('1,000+');
      expect(screen.getByText(/the latest 1,000 entries/)).toBeTruthy();
    });
  });
});

describe('audit CSV export of the whole filtered log', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => ({
    id: `e${i}`, timestamp: NOW - (i + 1) * 1000, event: i % 2 ? 'user_updated' : 'login', username: `user${i}`, actor: 'root', details: `change ${i}`,
  }));
  type Row = ReturnType<typeof many>[number];
  const statsAnswer = (total: number) => json({
    total, today: 0, buckets: [{ start: new Date(NOW - 3600_000).toISOString(), end: new Date(NOW).toISOString(), count: total }], byEvent: [{ event: 'login', count: total }],
  });
  /** Stats plus the Node server's paged list; `failPage` answers that page with a 500. */
  const server = (entries: Row[], { total = entries.length, failPage = 0 }: { total?: number; failPage?: number } = {}): FakeServer => path => {
    const url = new URL(path, 'http://x');
    const q = url.searchParams;
    if (url.pathname.endsWith('/stats')) return statsAnswer(entries.length);
    if (!q.has('page')) return json(entries);
    const size = Number(q.get('size')); const page = Number(q.get('page'));
    if (page === failPage) return json({ error: 'disk on fire' }, 500);
    return json({ items: entries.slice((page - 1) * size, page * size), total });
  };
  const pageCalls = () => auditRequests().map(r => new URLSearchParams(r.path.split('?')[1] ?? '')).filter(p => p.has('page'));
  let blobs: Blob[];
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  beforeEach(() => {
    blobs = [];
    URL.createObjectURL = (b: Blob | MediaSource) => { blobs.push(b as Blob); return 'blob:x'; };
    URL.revokeObjectURL = () => {};
    click.mockClear();
  });
  afterEach(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    EXPORT.cap = 50_000;
  });
  const readBlob = (b: Blob) => new Promise<string>(resolve => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(b); });
  const exportButton = () => screen.getByRole('button', { name: /^(Export CSV|Exporting)/ });

  it('exports every page of the filters, not only the table\u2019s page', async () => {
    await renderPage(server(many(250)), '/?event=login&q=change');
    expect(await screen.findByText('change 0')).toBeTruthy();
    const before = pageCalls().length;
    await act(async () => fireEvent.click(exportButton()));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const calls = pageCalls().slice(before);
    expect(calls.map(c => [c.get('page'), c.get('size')])).toEqual([['1', '100'], ['2', '100'], ['3', '100']]);
    expect(calls.every(c => c.get('event') === 'login' && c.get('q') === 'change' && c.has('from'))).toBe(true);
    const csv = await readBlob(blobs[0]);
    expect(csv.trim().split('\r\n')).toHaveLength(251);
    expect(click).toHaveBeenCalledTimes(1);
    expect(dashboard.state.notices).toEqual([]);
    await waitFor(() => expect((exportButton() as HTMLButtonElement).disabled).toBe(false));
  });

  it('shows the progress on the disabled button and ignores a second click', async () => {
    const release: Array<() => void> = [];
    const inner = server(many(250));
    await renderPage(path => {
      if (new URL(path, 'http://x').searchParams.get('size') === '100') return new Promise<Response>(r => release.push(() => r(inner(path) as Response)));
      return inner(path);
    });
    expect(await screen.findByText('change 0')).toBeTruthy();
    await act(async () => fireEvent.click(exportButton()));
    expect(exportButton().textContent).toBe('Exporting… 0 / 250');
    expect((exportButton() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fireEvent.click(exportButton()));
    expect(release).toHaveLength(1);
    await act(async () => release.shift()!());
    await waitFor(() => expect(exportButton().textContent).toBe('Exporting… 100 / 250'));
    await act(async () => release.shift()!());
    await waitFor(() => expect(release).toHaveLength(1));
    await act(async () => release.shift()!());
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(pageCalls().filter(c => c.get('size') === '100')).toHaveLength(3);
  });

  it('caps the export at the newest rows and says so', async () => {
    EXPORT.cap = 250;
    await renderPage(server(many(300), { total: 60_000 }));
    expect(await screen.findByText('change 0')).toBeTruthy();
    const before = pageCalls().length;
    await act(async () => fireEvent.click(exportButton()));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(pageCalls().length - before).toBe(3);
    expect((await readBlob(blobs[0])).trim().split('\r\n')).toHaveLength(251);
    expect(dashboard.state.notices).toEqual([{ message: 'Exported the newest 250 of 60,000 entries', kind: 'info' }]);
  });

  it('notifies the error and downloads nothing when a page fails', async () => {
    await renderPage(server(many(250), { failPage: 2 }));
    expect(await screen.findByText('change 0')).toBeTruthy();
    await act(async () => fireEvent.click(exportButton()));
    await waitFor(() => expect(dashboard.state.notices.length).toBe(1));
    expect(dashboard.state.notices[0].kind).toBe('error');
    expect(blobs).toHaveLength(0);
    expect(click).not.toHaveBeenCalled();
    await waitFor(() => expect((exportButton() as HTMLButtonElement).disabled).toBe(false));
  });

  it('exports the loaded filtered entries of a server without statistics', async () => {
    await renderPage(path => (new URL(path, 'http://x').pathname.endsWith('/stats') ? json({ error: 'nf' }, 404) : json(many(45))));
    expect(await screen.findByText('change 0')).toBeTruthy();
    const before = pageCalls().length;
    await act(async () => fireEvent.click(exportButton()));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(pageCalls().length).toBe(before);
    expect((await readBlob(blobs[0])).trim().split('\r\n')).toHaveLength(46);
  });

  it('stops without downloading when the page unmounts during the export', async () => {
    const release: Array<() => void> = [];
    const inner = server(many(250));
    await renderPage(path => {
      if (new URL(path, 'http://x').searchParams.get('size') === '100') return new Promise<Response>(r => release.push(() => r(inner(path) as Response)));
      return inner(path);
    });
    expect(await screen.findByText('change 0')).toBeTruthy();
    await act(async () => fireEvent.click(exportButton()));
    unmount?.(); unmount = undefined;
    await act(async () => release.shift()!());
    expect(pageCalls().filter(c => c.get('size') === '100')).toHaveLength(1);
    expect(blobs).toHaveLength(0);
  });
});
