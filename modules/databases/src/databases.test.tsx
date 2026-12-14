// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension, type ConsoleExtensionContext } from '@qodalis/console-kit';
import extension from './index';
import { databasesTotals, type DatabaseSummary } from './api';
import { messages } from './messages';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const DATABASES = {
  databases: [
    {
      name: 'main', dialect: 'postgres', sources: ['ef', 'qcli-audit'], applied: 1, pending: 1, problems: 0, sizeBytes: 9_437_184,
      lastRun: { id: 'r1', direction: 'up', status: 'succeeded', startedAt: '2026-11-23T10:00:00.000Z', finishedAt: '2026-11-23T10:00:01.000Z', trigger: 'startup' },
    },
    { name: 'files', dialect: 'sqlite', sources: ['qcli-filesystem'], applied: 0, pending: 0, problems: 0, error: 'unable to open database file' },
  ],
};
const DETAIL = {
  name: 'main', dialect: 'postgres', sources: ['ef'],
  migrations: [
    { source: 'ef', id: '20260101000000_CreateNotes', name: 'CreateNotes', status: 'applied', appliedAt: '2026-11-23T10:00:00.000Z', durationMs: 12, appliedBy: 'root', hasDown: true },
    { source: 'ef', id: '20260102000000_CreateTags', name: 'CreateTags', status: 'pending', hasDown: true },
  ],
};
/** The migrations the fake server holds (DETAIL's, unless a test sets more). */
let migrationList: typeof DETAIL.migrations;
/** An older server: answers every migration as `{ migrations }`, whatever the query. */
let oldServer = false;
const isMigrationsList = (p: string) => /^\/api\/v1\/qcli\/databases\/main\/migrations(\?|$)/.test(p);
/** Like the Node server: `status` and `q` (id, name) filter, by id, then the page. */
function migrationsAnswer(p: string) {
  if (oldServer) return { ...DETAIL, migrations: migrationList };
  const query = new URL(p, 'http://host').searchParams;
  const q = (query.get('q') ?? '').toLowerCase();
  const status = query.get('status');
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page') ?? 1);
  const found = migrationList
    .filter((m) => (!status || m.status === status) && (!q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { name: DETAIL.name, dialect: DETAIL.dialect, sources: DETAIL.sources, items: found.slice((page - 1) * size, page * size), total: found.length };
}
let statsCalls = 0;
const stats = () => {
  statsCalls++;
  return {
    name: 'main', dialect: 'postgres', collectedAt: new Date(Date.UTC(2026, 10, 23, 12, 0, statsCalls * 10)).toISOString(),
    server: { version: 'PostgreSQL 17.2', uptimeSeconds: 90_000 },
    size: { bytes: 9_437_184, dataBytes: 8_388_608, indexBytes: 1_048_576 },
    connections: { active: 2, open: 7, max: 100 },
    counters: { transactions: 1000 + statsCalls * 50, commits: 990, rollbacks: 10 },
    countersScope: 'database',
    cacheHitRatio: 0.987,
    tables: [{ schema: 'public', name: 'Notes', rows: 1200, bytes: 2_097_152 }],
    unavailable: [{ metric: 'tables', error: 'nope' }],
  };
};
const RUN = {
  id: 'r2', direction: 'up', status: 'succeeded', trigger: 'api', actor: 'root', startedAt: '2026-11-23T11:00:00.000Z', finishedAt: '2026-11-23T11:00:00.040Z',
  applied: [{ source: 'ef', id: '20260102000000_CreateTags', name: 'CreateTags', durationMs: 40 }],
};

let requests: Array<{ path: string; init?: RequestInit }>;
let host: HTMLDivElement;
let unmount: (() => void) | void;
let path: string;
let pathListeners: Set<(p: string) => void>;
let permissions: string[];
let language: string;
const notify = vi.fn();
/** Answers a request before the defaults when it returns one (a held promise, a failure). */
let override: ((path: string) => Promise<Response> | Response | undefined) | null;
/** The page's server event listeners, to send it events. */
let serverListeners: Array<(event: Record<string, unknown>) => void>;

function context(): ConsoleExtensionContext {
  return {
    extension: { id: 'databases', title: 'Databases', entry: '/x.js' },
    apiBase: '',
    fetch: async (p: string, init?: RequestInit) => {
      requests.push({ path: p, init });
      const answer = override?.(p);
      if (answer) return answer;
      if (p === '/api/v1/qcli/databases') return json(DATABASES);
      if (p === '/api/v1/qcli/databases/main/stats') return json(stats());
      if (isMigrationsList(p)) return json(migrationsAnswer(p));
      if (p.startsWith('/api/v1/qcli/databases/main/migrations/runs')) return json({ items: [RUN], total: 1 });
      if (p.startsWith('/api/v1/qcli/databases/main/migrations/sql')) return json({ sql: '-- ef:20260102000000_CreateTags CreateTags (up)\nCREATE TABLE "Tags" ();' });
      if (p === '/api/v1/qcli/databases/main/migrations/up') return json(RUN);
      return json({ error: 'not found' }, 404);
    },
    user: { id: '1', name: 'root' },
    get permissions() { return permissions; },
    hasPermission: (p) => permissions.includes('*') || permissions.includes(p),
    theme: 'light',
    onThemeChange: () => () => {},
    get language() { return language; },
    onLanguageChange: () => () => {},
    get path() { return path; },
    navigate: (to) => {
      path = to;
      pathListeners.forEach((fn) => fn(to));
    },
    onPathChange: (fn) => {
      pathListeners.add(fn);
      return () => void pathListeners.delete(fn);
    },
    onServerEvent: (_pattern, listener) => {
      serverListeners.push(listener);
      return () => void (serverListeners = serverListeners.filter(l => l !== listener));
    },
    notify,
    confirm: async () => true,
    consoleVersion: 'test',
    dashboardVersion: 'test',
    apiVersion: 1,
  };
}

async function mount() {
  await act(async () => {
    unmount = await (extension as ConsoleExtension).mount(host, context());
  });
}

beforeEach(() => {
  migrationList = DETAIL.migrations;
  oldServer = false;
  requests = [];
  statsCalls = 0;
  path = '/';
  pathListeners = new Set();
  permissions = ['*'];
  language = 'en';
  override = null;
  serverListeners = [];
  notify.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => {
    if (typeof unmount === 'function') unmount();
  });
  host.remove();
});

describe('databases page', () => {
  it('lists the databases with their size, counts, last run and errors, and opens one', async () => {
    await mount();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('main')).toBeTruthy();
    expect(within(table).getByText('postgres')).toBeTruthy();
    expect(within(table).getByText('9 MB')).toBeTruthy();
    expect(within(table).getByText('Succeeded')).toBeTruthy();
    expect(within(table).getByText('Unavailable: unable to open database file')).toBeTruthy();

    await act(async () => fireEvent.click(within(table).getByText('main')));
    expect(path).toBe('/db/main');
    expect(await screen.findByText('Database: main')).toBeTruthy();
  });

  it("shows a database's overview: size, connections, rates after two samples, cache, tables", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      path = '/db/main';
      await mount();
      expect(await screen.findByText('Notes')).toBeTruthy();
      expect(screen.getByText('9 MB')).toBeTruthy();
      expect(screen.getByText('Data 8 MB · Indexes 1 MB')).toBeTruthy();
      expect(screen.getByText('2 active · 7 open · max 100')).toBeTruthy();
      expect(screen.getByText('98.7%')).toBeTruthy();
      expect(screen.getByText('PostgreSQL 17.2 · Uptime: 1 d 1 h')).toBeTruthy();
      expect(screen.getByText('Rates appear after the next sample.')).toBeTruthy();
      expect(screen.getByText('Not available: tables')).toBeTruthy();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      // 50 transactions in 10 s
      await waitFor(() => expect(screen.queryByText('Rates appear after the next sample.')).toBeNull());
      expect(screen.getAllByText('5').length).toBeGreaterThan(0);
      expect(statsCalls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a database's migrations, previews the SQL, applies and reports", async () => {
    path = '/db/main/migrations';
    await mount();
    expect(await screen.findByText('ef:20260102000000_CreateTags')).toBeTruthy();
    expect(screen.getAllByText('Applied').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);

    await act(async () => fireEvent.click(screen.getByText('Migrate to here')));
    expect(await screen.findByText(/CREATE TABLE "Tags"/)).toBeTruthy();
    expect(requests.some((r) => r.path === '/api/v1/qcli/databases/main/migrations/sql?direction=up&to=ef%3A20260102000000_CreateTags')).toBe(true);

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply' })));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Applied 1 migration', 'success'));
    const post = requests.find((r) => r.path === '/api/v1/qcli/databases/main/migrations/up');
    expect(JSON.parse(String(post?.init?.body))).toEqual({ to: 'ef:20260102000000_CreateTags', force: false });
  });

  it('keeps Apply disabled while the SQL preview loads and when it failed', async () => {
    path = '/db/main/migrations';
    let release!: () => void;
    override = p => p.startsWith('/api/v1/qcli/databases/main/migrations/sql')
      ? new Promise<Response>(resolve => { release = () => resolve(json({ sql: 'CREATE TABLE "Tags" ();' })); })
      : undefined;
    await mount();
    await screen.findByText('ef:20260102000000_CreateTags');
    await act(async () => fireEvent.click(screen.getByText('Migrate to here')));
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release());
    await screen.findByText(/CREATE TABLE "Tags"/);
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps Apply disabled when the preview of the SQL failed', async () => {
    path = '/db/main/migrations';
    override = p => (p.startsWith('/api/v1/qcli/databases/main/migrations/sql') ? json({ error: 'cannot script' }, 500) : undefined);
    await mount();
    await screen.findByText('ef:20260102000000_CreateTags');
    await act(async () => fireEvent.click(screen.getByText('Migrate to here')));
    await screen.findByText('cannot script');
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('hides the actions without databases:migrate', async () => {
    permissions = ['databases:read'];
    path = '/db/main/migrations';
    await mount();
    expect(await screen.findByText('ef:20260102000000_CreateTags')).toBeTruthy();
    expect(screen.queryByText('Migrate to here')).toBeNull();
    expect(screen.queryByText('Apply pending')).toBeNull();
    expect(screen.getByText('Running migrations needs the databases:migrate permission.')).toBeTruthy();
  });

  it('lists the runs and shows one', async () => {
    path = '/db/main/runs';
    await mount();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Console / API')).toBeTruthy();
    await act(async () => fireEvent.click(within(table).getByText('Console / API')));
    expect(await screen.findByText(/ef:20260102000000_CreateTags/)).toBeTruthy();
  });
});

describe('databases on the Overview', () => {
  it('shows a stat card with the count, pending and problems', async () => {
    const card = (extension as ConsoleExtension).overview!.cards![0];
    expect(card).toMatchObject({ id: 'databases', size: 'stat' });
    await act(async () => {
      unmount = await card.mount(host, context());
    });
    expect(await screen.findByText('2')).toBeTruthy();
    expect(screen.getByText('1 pending · 1 problems')).toBeTruthy();
  });

  it('reports databases that are down or have pending migrations as attention items', async () => {
    const items = await (extension as ConsoleExtension).overview!.attention!(context());
    expect(items).toEqual([
      { id: 'main', level: 'warning', title: 'main', detail: '1 pending migration', path: '/db/main/migrations' },
      { id: 'files', level: 'error', title: 'files', detail: 'Unavailable: unable to open database file', path: '/db/files' },
    ]);
  });
});

describe('databases messages', () => {
  it('translate every English text in the 10 other languages', () => {
    const en = Object.keys(messages.databases.en);
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const { code } of LOCALES.filter((l) => l.code !== 'en')) {
      const own = messages.databases[code as Exclude<typeof code, 'en'>] ?? {};
      const missing = en.filter((key) => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
      expect({ code, missing }).toEqual({ code, missing: [] });
    }
  });
});

describe('databases loading and failures', () => {
  it('shows a table skeleton with the list\'s 7 columns until the databases arrive', async () => {
    let answer!: (r: Response) => void;
    override = p => (p === '/api/v1/qcli/databases' ? new Promise<Response>(r => { answer = r; }) : undefined);
    await mount();

    const skeleton = screen.getAllByRole('status').find(s => s.textContent === 'Loading…')!;
    expect(skeleton.querySelectorAll(':scope > div')[1].children).toHaveLength(7);
    expect(screen.queryByRole('table')).toBeNull();

    await act(async () => answer(json(DATABASES)));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('shows a failed list with Retry, and Retry loads it', async () => {
    let fail = true;
    override = p => (p === '/api/v1/qcli/databases' && fail ? json({ error: 'pool exhausted' }, 500) : undefined);
    await mount();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('pool exhausted');
    fail = false;
    await act(async () => fireEvent.click(within(alert).getByRole('button', { name: 'Retry' })));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when there are no databases', async () => {
    override = p => (p === '/api/v1/qcli/databases' ? json({ databases: [] }) : undefined);
    await mount();
    expect(await screen.findByText('No databases are registered with the databases plugin.')).toBeTruthy();
  });

  it("holds the stats' place (cards and the load chart) until the first sample arrives", async () => {
    let answer!: (r: Response) => void;
    override = p => (p === '/api/v1/qcli/databases/main/stats' ? new Promise<Response>(r => { answer = r; }) : undefined);
    path = '/db/main';
    await mount();

    await waitFor(() => expect(answer).toBeTypeOf('function'));
    const cards = screen.getAllByRole('status');
    expect(cards[0].querySelectorAll('.rounded-xl')).toHaveLength(4);
    expect(cards[1].querySelector('[style*="height: 160px"]')).not.toBeNull();

    await act(async () => answer(json(stats())));
    expect(await screen.findByText('PostgreSQL 17.2', { exact: false })).toBeTruthy();
  });

  it('shows a migrations table skeleton until the migrations arrive', async () => {
    let answer!: (r: Response) => void;
    override = p => (isMigrationsList(p) && p.includes('page=1&size=20') ? new Promise<Response>(r => { answer = r; }) : undefined);
    path = '/db/main/migrations';
    await mount();

    await waitFor(() => expect(answer).toBeTypeOf('function'));
    const skeleton = screen.getAllByRole('status').find(s => s.querySelectorAll(':scope > div').length === 7)!;
    expect(skeleton.querySelectorAll(':scope > div')[1].children).toHaveLength(6);

    await act(async () => answer(json(migrationsAnswer('/api/v1/qcli/databases/main/migrations?page=1&size=20'))));
    expect(await screen.findByText('CreateTags')).toBeTruthy();
  });

  it('keeps only the latest answer: a slow earlier load never replaces a newer one', async () => {
    const answers: Array<(r: Response) => void> = [];
    override = p => (p === '/api/v1/qcli/databases' ? new Promise<Response>(r => { answers.push(r); }) : undefined);
    await mount();
    await waitFor(() => expect(answers).toHaveLength(1));

    // A migration run reloads the list while the first load is still on its way
    vi.useFakeTimers();
    try {
      act(() => serverListeners.forEach(l => l({ type: 'databases:migration-run' })));
      await act(async () => { vi.advanceTimersByTime(600); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => answers[1](json({ databases: [{ ...DATABASES.databases[0], name: 'newer' }] })));
    expect(await screen.findByText('newer')).toBeTruthy();
    await act(async () => answers[0](json({ databases: [{ ...DATABASES.databases[0], name: 'older' }] })));
    expect(screen.getByText('newer')).toBeTruthy();
    expect(screen.queryByText('older')).toBeNull();
  });
});

describe('databases statistics', () => {
  /** The statistics' cards: label, value and sub, in their order. */
  async function cards() {
    const section = await screen.findByRole('region', { name: 'Statistics' });
    return [...section.children].map(card => [...card.children].map(line => line.textContent));
  }

  const db = (name: string, more: Partial<DatabaseSummary> = {}): DatabaseSummary =>
    ({ name, dialect: 'postgres', sources: [], applied: 0, pending: 0, problems: 0, ...more });

  it('total the databases: dialects, size and the largest, pending in how many databases, problems, unreachable', () => {
    expect(databasesTotals([
      db('a', { sizeBytes: 100, pending: 2 }),
      db('b', { dialect: 'sqlite', sizeBytes: 300, pending: 1, problems: 2 }),
      db('c', { dialect: 'mssql' }),
      db('d', { dialect: 'sqlite', error: 'down' }),
    ])).toEqual({
      databases: 4, dialects: ['mssql', 'postgres', 'sqlite'], sizeBytes: 400, largest: 'b', pending: 3, pendingDatabases: 2, problems: 2, unreachable: 1,
    });
    expect(databasesTotals([])).toEqual({
      databases: 0, dialects: [], sizeBytes: undefined, largest: undefined, pending: 0, pendingDatabases: 0, problems: 0, unreachable: 0,
    });
  });

  it('shows the databases, total size, pending migrations and what needs attention above the list', async () => {
    await mount();
    expect(await cards()).toEqual([
      ['Databases', '2', 'postgres · sqlite'],
      ['Total size', '9 MB', 'Largest: main'],
      ['Pending migrations', '1', 'In 1 database'],
      ['Needs attention', '1', '1 unreachable · 0 problems'],
    ]);
    const section = screen.getByRole('region', { name: 'Statistics' });
    expect(section.children[2].lastElementChild!.className).toContain('text-warning');
    expect(section.children[3].lastElementChild!.className).toContain('text-error');
    expect(section.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says all is well, without highlights, when nothing waits', async () => {
    override = p => (p === '/api/v1/qcli/databases'
      ? json({ databases: [db('main', { sizeBytes: 2048, applied: 3 })] })
      : undefined);
    await mount();
    expect(await cards()).toEqual([
      ['Databases', '1', 'postgres'],
      ['Total size', '2 KB'],
      ['Pending migrations', '0', 'All up to date'],
      ['Needs attention', '0', 'All healthy'],
    ]);
    const section = screen.getByRole('region', { name: 'Statistics' });
    expect(section.children[2].lastElementChild!.className).not.toContain('text-warning');
    expect(section.children[3].lastElementChild!.className).not.toContain('text-error');
  });

  it('counts problems with unreachable databases, and a size no database reports', async () => {
    override = p => (p === '/api/v1/qcli/databases'
      ? json({ databases: [db('a', { pending: 2, problems: 1 }), db('b', { pending: 3 }), db('c', { error: 'down' }), db('d', { error: 'timeout' })] })
      : undefined);
    await mount();
    expect(await cards()).toEqual([
      ['Databases', '4', 'postgres'],
      ['Total size', '–', 'Not reported'],
      ['Pending migrations', '5', 'In 2 databases'],
      ['Needs attention', '3', '2 unreachable · 1 problems'],
    ]);
  });

  it('holds the cards\' place with four skeletons until the databases arrive', async () => {
    let answer!: (r: Response) => void;
    override = p => (p === '/api/v1/qcli/databases' ? new Promise<Response>(r => { answer = r; }) : undefined);
    await mount();

    const skeleton = screen.getAllByRole('status').find(s => s.textContent === 'Loading statistics…')!;
    expect(skeleton.querySelectorAll('.rounded-xl')).toHaveLength(4);
    expect(screen.queryByRole('region', { name: 'Statistics' })).toBeNull();

    await act(async () => answer(json(DATABASES)));
    expect((await cards())[0]).toEqual(['Databases', '2', 'postgres · sqlite']);
    expect(screen.queryByText('Loading statistics…')).toBeNull();
  });

  it('shows no cards for an empty list, and none beside a failed list', async () => {
    override = p => (p === '/api/v1/qcli/databases' ? json({ databases: [] }) : undefined);
    await mount();
    expect(await screen.findByText('No databases are registered with the databases plugin.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Statistics' })).toBeNull();

    act(() => { if (typeof unmount === 'function') unmount(); });
    unmount = undefined;
    override = p => (p === '/api/v1/qcli/databases' ? json({ error: 'pool exhausted' }, 500) : undefined);
    await mount();
    expect((await screen.findByRole('alert')).textContent).toContain('pool exhausted');
    expect(screen.queryByRole('region', { name: 'Statistics' })).toBeNull();
    expect(screen.queryByText('Loading statistics…')).toBeNull();
  });

  it('updates the numbers after a migration run, keeping the cards while the list reloads', async () => {
    let list = DATABASES;
    let answer: ((r: Response) => void) | null = null;
    override = p => {
      if (p !== '/api/v1/qcli/databases') return undefined;
      if (list === DATABASES) return json(list);
      return new Promise<Response>(r => { answer = r; });
    };
    await mount();
    expect((await cards())[2]).toEqual(['Pending migrations', '1', 'In 1 database']);

    list = { databases: [{ ...DATABASES.databases[0], applied: 2, pending: 0 }, DATABASES.databases[1]] };
    vi.useFakeTimers();
    try {
      act(() => serverListeners.forEach(l => l({ type: 'databases:migration-run' })));
      await act(async () => { vi.advanceTimersByTime(600); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(answer).toBeTypeOf('function'));
    // Reloading: the cards stay, no skeleton
    expect((await cards())[2]).toEqual(['Pending migrations', '1', 'In 1 database']);
    expect(screen.queryByText('Loading statistics…')).toBeNull();

    await act(async () => answer!(json(list)));
    await waitFor(async () => expect((await cards())[2]).toEqual(['Pending migrations', '0', 'All up to date']));
  });

  it('is translated', async () => {
    language = 'ro';
    await mount();
    const section = await screen.findByRole('region', { name: 'Statistici' });
    expect(within(section).getByText('Dimensiune totală')).toBeTruthy();
    expect(within(section).getByText('În 1 bază de date')).toBeTruthy();
  });
});

describe('databases pagination', () => {
  const migration = (i: number, status = 'applied') => ({
    source: 'ef', id: `2026${String(i).padStart(4, '0')}_Step${i}`, name: `Step${i}`, status, hasDown: true,
    ...(status === 'applied' ? { appliedAt: '2026-11-23T10:00:00.000Z', durationMs: 5, appliedBy: 'root' } : {}),
  });
  // 45 migrations: 40 applied, 5 pending
  const many = () => Array.from({ length: 45 }, (_, i) => migration(i + 1, i < 40 ? 'applied' : 'pending'));
  const lists = () => requests.map((r) => r.path).filter((p) => isMigrationsList(p) && p.includes('size=20') && !p.includes('status='));
  const last = () => lists().at(-1)!;

  it('asks the first page, pages with Next and keeps the page in the URL', async () => {
    migrationList = many();
    path = '/db/main/migrations';
    await mount();
    expect(await screen.findByText('ef:20260001_Step1')).toBeTruthy();
    expect(lists()[0]).toBe('/api/v1/qcli/databases/main/migrations?page=1&size=20');
    expect(screen.queryByText('ef:20260021_Step21')).toBeNull();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('ef:20260021_Step21')).toBeTruthy();
    expect(path).toContain('page=2');
    expect(last()).toContain('page=2&size=20');
  });

  it('counts every status without the list, and offers "roll back to here" for all but the last applied', async () => {
    migrationList = many();
    path = '/db/main/migrations';
    await mount();
    await screen.findByText('ef:20260001_Step1');
    // The cards come from the counts, not from the loaded page
    await waitFor(() => expect(screen.getByText('40')).toBeTruthy());
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getAllByText('Roll back to here')).toHaveLength(20);
    // The last applied one (Step40) is on page 2: no roll back offered there
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    await screen.findByText('ef:20260021_Step21');
    expect(screen.getAllByText('Roll back to here')).toHaveLength(19);
  });

  it('goes back to the first page when the page size changes', async () => {
    migrationList = many();
    path = '/db/main/migrations?page=2';
    await mount();
    await screen.findByText('ef:20260021_Step21');
    await act(async () => fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i })));
    await act(async () => fireEvent.click(await screen.findByRole('option', { name: '50' })));
    await waitFor(() => expect(path).toContain('size=50'));
    expect(path).not.toContain('page=');
    expect(await screen.findByText('ef:20260045_Step45')).toBeTruthy();
  });

  it('sends the search as q and the status filter to the server, and returns to the first page', async () => {
    migrationList = many();
    path = '/db/main/migrations?page=2';
    await mount();
    await screen.findByText('ef:20260021_Step21');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search…' }), { target: { value: 'Step4' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(path).toContain('q=Step4'));
    expect(path).not.toContain('page=');
    expect(requests.some((r) => r.path.includes('page=1&size=20&q=Step4'))).toBe(true);
    expect(await screen.findByText('ef:20260045_Step45')).toBeTruthy();
    expect(screen.queryByText('ef:20260001_Step1')).toBeNull();

    await act(async () => fireEvent.click(screen.getByRole('combobox', { name: 'Status' })));
    await act(async () => fireEvent.click(await screen.findByRole('option', { name: 'Pending' })));
    await waitFor(() => expect(path).toContain('status=pending'));
    expect(requests.some((r) => r.path.includes('page=1&size=20&status=pending&q=Step4'))).toBe(true);
    expect(await screen.findByText('ef:20260041_Step41')).toBeTruthy();
    expect(screen.queryByText('ef:20260040_Step40')).toBeNull();
  });

  it('moves back when the page is past the end', async () => {
    migrationList = many();
    path = '/db/main/migrations?page=9';
    await mount();
    expect(await screen.findByText('ef:20260041_Step41')).toBeTruthy();
    expect(path).toContain('page=3');
  });

  it('filters, orders and pages the migrations of an older server in the browser', async () => {
    migrationList = many().reverse();
    oldServer = true;
    path = '/db/main/migrations';
    await mount();
    expect(await screen.findByText('ef:20260001_Step1')).toBeTruthy();
    expect(screen.queryByText('ef:20260021_Step21')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('ef:20260021_Step21')).toBeTruthy();
    // The counts came from the same whole answer
    expect(screen.getAllByText('Roll back to here')).toHaveLength(19);
  });

  it('shows no pager when the migrations fit one page', async () => {
    path = '/db/main/migrations';
    await mount();
    await screen.findByText('ef:20260102000000_CreateTags');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('pages the run history with the page in the URL', async () => {
    const runsOf = (p: string) => {
      const query = new URL(p, 'http://host').searchParams;
      const size = Number(query.get('size')); const page = Number(query.get('page'));
      const all = Array.from({ length: 45 }, (_, i) => ({ ...RUN, id: `run-${String(i).padStart(2, '0')}`, trigger: 'api', actor: `user${i}` }));
      return json({ items: all.slice((page - 1) * size, page * size), total: all.length });
    };
    override = (p) => (p.startsWith('/api/v1/qcli/databases/main/migrations/runs') ? runsOf(p) : undefined);
    path = '/db/main/runs';
    await mount();
    expect(await screen.findByText('user0')).toBeTruthy();
    expect(requests.some((r) => r.path === '/api/v1/qcli/databases/main/migrations/runs?page=1&size=20')).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('user20')).toBeTruthy();
    expect(path).toContain('page=2');
    await act(async () => fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i })));
    await act(async () => fireEvent.click(await screen.findByRole('option', { name: '50' })));
    await waitFor(() => expect(path).toContain('size=50'));
    expect(path).not.toContain('page=');
  });

  it('pages the databases list in the browser, only past one page', async () => {
    const dbs = Array.from({ length: 25 }, (_, i) => ({ ...DATABASES.databases[1], name: `db-${String(i).padStart(2, '0')}`, error: undefined }));
    override = (p) => (p === '/api/v1/qcli/databases' ? json({ databases: dbs }) : undefined);
    await mount();
    expect(await screen.findByText('db-00')).toBeTruthy();
    expect(screen.queryByText('db-20')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })));
    expect(await screen.findByText('db-20')).toBeTruthy();
    expect(path).toContain('page=2');
  });
});
