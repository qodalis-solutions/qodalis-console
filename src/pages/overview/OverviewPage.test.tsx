// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { ConsoleExtension } from '@qodalis/console-kit';
import OverviewPage from './OverviewPage';
import { loadExtension } from '../extension/loadExtension';
import { AuthProvider } from '../../context/AuthContext';
import { ExtensionsProvider } from '../../context/ExtensionsContext';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { RestartProvider } from '../../context/RestartContext';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';

vi.mock('../extension/loadExtension', async original => ({
  ...(await original<typeof import('../extension/loadExtension')>()),
  loadExtension: vi.fn(),
}));

const JOBS = { id: 'jobs', title: 'Jobs', entry: '/jobs.js', widgets: ['overview'] };

const STATUS = {
  uptimeSeconds: 3700, startedAt: '2026-11-25T09:00:00.000Z', memoryUsageMb: 12.5, cpuUsagePercent: 1,
  platform: 'node', platformVersion: '22', activeWsConnections: 2, activeShellSessions: 0, registeredCommands: 7, os: 'linux',
};
const CAPS = { os: 'linux', platform: 'node', version: '1.0.0', shell: false, features: [] };
const HISTORY = { samples: [{ timestamp: '2026-11-25T10:00:00.000Z', memoryMb: 12, cpuPercent: 1, activeWsConnections: 2, activeShellSessions: 0 }] };

/** Requests held until the test answers them, by path (without the query). */
let held: Map<string, Array<() => void>>;
/** Paths answered at once (everything else waits in `held`), and their answers. */
let answers: Record<string, () => Response>;

function hold(path: string) {
  delete answers[path];
}
function release(path: string, response: () => Response) {
  answers[path] = response;
  for (const resolve of held.get(path) ?? []) resolve();
  held.delete(path);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  setToken('tok');
  FakeWebSocket.install();
  held = new Map();
  answers = {
    '/api/v1/qd/auth/mode': () => json({ mode: 'password' }),
    '/api/v1/qd/auth/me': () => json({ username: 'root', authenticatedAt: '' }),
    '/api/v1/qd/console/extensions': () => json({ extensions: [] }),
    '/api/v1/qd/sessions/current': () => json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] }),
    '/api/v1/qd/sessions/ws-ticket': () => json({ error: 'not found' }, 404),
    '/api/v1/qd/status': () => json(STATUS),
    '/api/v1/qd/capabilities': () => json(CAPS),
    '/api/v1/qd/status/history': () => json(HISTORY),
    '/api/v1/qd/logs': () => json({ entries: [], total: 0 }),
  };
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const path = String(input).split('?')[0];
    const answer = () => (answers[path] ?? (() => json({ error: 'not found' }, 404)))();
    if (path in answers || !['/api/v1/qd/status', '/api/v1/qd/capabilities', '/api/v1/qd/status/history', '/api/v1/qd/logs', '/api/v1/qd/sessions/current'].includes(path)) {
      return Promise.resolve(answer());
    }
    return new Promise<Response>(resolve => held.set(path, [...(held.get(path) ?? []), () => resolve(answer())]));
  }));
  vi.mocked(loadExtension).mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const where = { path: '' };
function LocationProbe() {
  const { pathname } = useLocation();
  useEffect(() => { where.path = pathname; }, [pathname]);
  return null;
}

function renderOverview() {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <ExtensionsProvider>
            <WebSocketProvider><OverviewPage /><LocationProbe /></WebSocketProvider>
          </ExtensionsProvider>
        </AuthProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
}

const attention = () => screen.getByText('Needs attention').closest('section')!;
const ALL_CLEAR = 'All clear: no failing jobs and no recent errors.';

describe('Overview loading', () => {
  it('holds the places of the stat cards, server info, resource charts and attention list until the server answers', async () => {
    for (const path of ['/api/v1/qd/status', '/api/v1/qd/capabilities', '/api/v1/qd/status/history', '/api/v1/qd/logs']) hold(path);
    renderOverview();

    await waitFor(() => expect(held.size).toBe(4));
    // Stat cards, server info, resources and attention: four loading statuses, no "—" values
    expect(screen.getAllByRole('status')).toHaveLength(4);
    expect(screen.queryByText('Uptime')).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    expect(within(attention()).getByRole('status')).toBeTruthy();
    expect(screen.queryByText(ALL_CLEAR)).toBeNull();
    // The resource charts' place has their 100px plots
    expect(document.querySelectorAll('.h-\\[100px\\]')).toHaveLength(3);

    await act(async () => {
      release('/api/v1/qd/status', () => json(STATUS));
      release('/api/v1/qd/capabilities', () => json(CAPS));
      release('/api/v1/qd/status/history', () => json(HISTORY));
      release('/api/v1/qd/logs', () => json({ entries: [], total: 0 }));
    });

    expect(await screen.findByText('Uptime')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('Server resources')).toBeTruthy();
    expect(await screen.findByText(ALL_CLEAR)).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByRole('status')).toHaveLength(0));
  });

  it('shows "All clear" only once the error log has answered', async () => {
    hold('/api/v1/qd/logs');
    renderOverview();
    expect(await screen.findByText('Uptime')).toBeTruthy();
    // The error log is being asked for (it is not known to be held before the session is read)
    await waitFor(() => expect(held.has('/api/v1/qd/logs')).toBe(true));
    expect(screen.queryByText(ALL_CLEAR)).toBeNull();
    expect(within(attention()).getByRole('status')).toBeTruthy();

    await act(async () => release('/api/v1/qd/logs', () => json({ entries: [{ timestamp: '2026-11-25T10:00:00.000Z', level: 'ERROR', message: 'disk failed' }] })));
    expect(await screen.findByText('disk failed')).toBeTruthy();
    expect(screen.queryByText(ALL_CLEAR)).toBeNull();
    // The error opens Logs on that entry, not on every error
    const href = screen.getByText('disk failed').closest('a')!.getAttribute('href')!;
    const params = new URL(href, 'http://x').searchParams;
    expect(params.get('level')).toBe('ERROR');
    expect(params.get('range')).toBe('custom');
    expect(params.get('at')).toBe('2026-11-25T10:00:00.000Z');
  });

  it('never shows "All clear" in a render before the error log has answered, even when the session arrives after the status', async () => {
    hold('/api/v1/qd/logs');
    hold('/api/v1/qd/sessions/current');
    // Every node added to the page is looked at as it is added, not after the test's own waits
    let shown = false;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const nodes = [...record.addedNodes, ...(record.type === 'characterData' ? [record.target] : [])];
        if (nodes.some(node => node.textContent?.includes(ALL_CLEAR))) shown = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    try {
      renderOverview();
      expect(await screen.findByText('Uptime')).toBeTruthy();
      await waitFor(() => expect(held.has('/api/v1/qd/sessions/current')).toBe(true));
      const logsBefore = shown;
      // The session arrives: the page may read the logs now, and must not claim "all clear" until they are in
      await act(async () => release('/api/v1/qd/sessions/current', () => json({ user: { id: 'u1', name: 'root' }, permissions: ['*'] })));
      await waitFor(() => expect(held.has('/api/v1/qd/logs')).toBe(true));
      expect({ beforeSession: logsBefore, afterSession: shown }).toEqual({ beforeSession: false, afterSession: false });
      expect(within(attention()).getByRole('status')).toBeTruthy();

      await act(async () => release('/api/v1/qd/logs', () => json({ entries: [{ timestamp: '2026-11-25T10:00:00.000Z', level: 'ERROR', message: 'disk failed' }] })));
      expect(await screen.findByText('disk failed')).toBeTruthy();
      expect(shown).toBe(false);
    } finally {
      observer.disconnect();
    }
  });

  it('leaves the error log out for a user without logs:read (the logs page is not theirs)', async () => {
    answers['/api/v1/qd/sessions/current'] = () => json({ user: { id: 'u2', name: 'bob' }, permissions: ['admin:access'] });
    renderOverview();
    expect(await screen.findByText(ALL_CLEAR)).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).startsWith('/api/v1/qd/logs'))).toBe(false);
  });

  it('shows "All clear" only once every module has answered its attention check', async () => {
    let answerAttention!: (items: []) => void;
    const module: ConsoleExtension = {
      mount: () => {},
      overview: { attention: () => new Promise(resolve => { answerAttention = resolve; }) },
    };
    answers['/api/v1/qd/console/extensions'] = () => json({ extensions: [JOBS] });
    vi.mocked(loadExtension).mockResolvedValue(module);
    renderOverview();

    expect(await screen.findByText('Uptime')).toBeTruthy();
    await waitFor(() => expect(answerAttention).toBeTypeOf('function'));
    expect(screen.queryByText(ALL_CLEAR)).toBeNull();

    await act(async () => answerAttention([]));
    expect(await screen.findByText(ALL_CLEAR)).toBeTruthy();
  });

  it("holds a module card's place until the module has mounted it", async () => {
    let finishMount!: () => void;
    const module: ConsoleExtension = {
      mount: () => {},
      overview: {
        cards: [{
          id: 'runs', size: 'half',
          mount: el => new Promise<void>(resolve => { el.textContent = 'Runs chart'; finishMount = resolve; }),
        }],
      },
    };
    answers['/api/v1/qd/console/extensions'] = () => json({ extensions: [JOBS] });
    vi.mocked(loadExtension).mockResolvedValue(module);
    renderOverview();

    await waitFor(() => expect(finishMount).toBeTypeOf('function'));
    // A chart-card skeleton named after the module
    expect(screen.getByText('Jobs', { selector: '.sr-only' }).closest('[role=status]')).toBeTruthy();
    expect((document.querySelector('[data-extension-card="jobs:runs"]') as HTMLElement).hidden).toBe(true);

    await act(async () => finishMount());
    expect(screen.queryByText('Jobs', { selector: '.sr-only' })).toBeNull();
    expect((document.querySelector('[data-extension-card="jobs:runs"]') as HTMLElement).hidden).toBe(false);
    expect(screen.getByText('Runs chart')).toBeTruthy();
  });
});

describe('Overview server info failure', () => {
  it('says so with Retry, and Retry loads it', async () => {
    let fail = true;
    answers['/api/v1/qd/capabilities'] = () => (fail ? json({ error: 'down' }, 500) : json(CAPS));
    renderOverview();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Unable to load server info.');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('OS')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Overview memory', () => {
  const memoryRow = async () => (await screen.findByText('12.5 MB')).closest('div')!;

  it('the process memory with the machine total and how much of it is used', async () => {
    answers['/api/v1/qd/status'] = () => json({ ...STATUS, systemMemoryTotalMb: 16384, systemMemoryUsedMb: 10035, memoryLimited: false });
    renderOverview();
    expect((await memoryRow()).textContent).toContain('of 16 GB · machine 61% used');
  });

  it('the container limit and its usage when limited', async () => {
    answers['/api/v1/qd/status'] = () => json({ ...STATUS, systemMemoryTotalMb: 512, systemMemoryUsedMb: 300, memoryLimited: true });
    renderOverview();
    expect((await memoryRow()).textContent).toContain('container limit 512 MB · 59% used');
  });

  it('the process memory alone when the server does not report the machine memory', async () => {
    answers['/api/v1/qd/status'] = () => json({ ...STATUS, systemMemoryTotalMb: null, systemMemoryUsedMb: null, memoryLimited: null });
    renderOverview();
    await memoryRow();
    expect(screen.queryByTestId('system-memory')).toBeNull();
  });
});

describe('Overview server information: Restart server', () => {
  function renderWithRestart() {
    return render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/']}>
          <AuthProvider>
            <WebSocketProvider>
              <ExtensionsProvider>
                <RestartProvider><OverviewPage /></RestartProvider>
              </ExtensionsProvider>
            </WebSocketProvider>
          </AuthProvider>
        </MemoryRouter>
      </I18nProvider>,
    );
  }
  const serverInfo = async () => (await screen.findByText('Server information')).parentElement!.parentElement!;
  /** The restart status and the session (permissions) have answered. */
  const restartLoaded = () => waitFor(() => {
    const paths = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(paths.filter(p => p === '/api/v1/qd/server/restart').length).toBeGreaterThan(0);
    expect(paths.filter(p => p === '/api/v1/qd/sessions/current').length).toBeGreaterThan(0);
  }).then(() => act(async () => {}));
  const restartStatus = (supported: boolean) => () => json({ supported, mode: 'exit', supervisor: 'docker', startedAt: STATUS.startedAt, pending: [] });

  it('opens the restart confirmation from the server information card', async () => {
    answers['/api/v1/qd/server/restart'] = restartStatus(true);
    renderWithRestart();
    const button = await within(await serverInfo()).findByRole('button', { name: /Restart server/ });
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Restart the server?' });
    expect(within(dialog).getByText('No changes are waiting for a restart.')).toBeTruthy();
  });

  it('is not offered when the server cannot restart itself or the user lacks server:restart', async () => {
    answers['/api/v1/qd/server/restart'] = restartStatus(false);
    renderWithRestart();
    await screen.findByText('linux');
    await restartLoaded();
    expect(within(await serverInfo()).queryByRole('button', { name: /Restart server/ })).toBeNull();
    cleanup();

    answers['/api/v1/qd/server/restart'] = restartStatus(true);
    answers['/api/v1/qd/sessions/current'] = () => json({ user: { id: 'u1', name: 'root' }, permissions: ['admin:access'] });
    renderWithRestart();
    await screen.findByText('linux');
    await restartLoaded();
    expect(within(await serverInfo()).queryByRole('button', { name: /Restart server/ })).toBeNull();
  });
});

describe('Overview versions', () => {
  it("shows the dashboard's own version next to the server's", async () => {
    renderOverview();
    const row = (await screen.findByTestId('console-version')).closest('div')!;
    expect(row.textContent).toContain('Console');
    expect(row.textContent).toContain(__CONSOLE_VERSION__);
    expect(__CONSOLE_VERSION__).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('Overview cards', () => {
  it('lays the stat cards, and their skeletons, out in a grid of at most four columns', async () => {
    hold('/api/v1/qd/status');
    renderOverview();
    const grid = () => document.querySelector('.grid-cols-2')!;
    await waitFor(() => expect(grid()).toBeTruthy());
    for (const el of [grid()]) {
      expect(el.className).toContain('sm:grid-cols-3');
      expect(el.className).toContain('xl:grid-cols-4');
      expect(el.className).not.toMatch(/grid-cols-(5|6)/);
    }
    // The skeletons are items of the same grid
    expect(grid().querySelectorAll('[role="status"]').length).toBeGreaterThan(0);
    await act(async () => release('/api/v1/qd/status', () => json(STATUS)));
    expect(await screen.findByText('Uptime')).toBeTruthy();
    expect(grid().children).toHaveLength(3);
  });

  it('opens the page of each built-in card', async () => {
    renderOverview();
    await screen.findByText('Uptime');
    // Until the session is read the logs page is not known to be allowed
    await waitFor(() => expect(screen.getByRole('link', { name: 'Uptime' })).toBeTruthy());
    for (const [name, path] of [['Uptime', '/logs'], ['Commands', '/commands'], ['WS clients', '/events']] as const) {
      await act(async () => fireEvent.click(screen.getByRole('link', { name })));
      expect(where.path).toBe(path);
    }
  });

  it('does not open a page the user may not open', async () => {
    answers['/api/v1/qd/sessions/current'] = () => json({ user: { id: 'u1', name: 'bob' }, permissions: ['admin:access'] });
    renderOverview();
    await screen.findByText('Uptime');
    // The session is read once Commands (allowed to everyone with admin:access) is a link; only then is Uptime known not to be
    expect(await screen.findByRole('link', { name: 'Commands' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Uptime' })).toBeNull();
    fireEvent.click(screen.getByText('Uptime'));
    expect(where.path).not.toBe('/logs');
  });

  it('links the server information to the Plugins page', async () => {
    renderOverview();
    const link = await screen.findByRole('link', { name: /^Plugins/ });
    expect(link.getAttribute('href')).toBe('/plugins');
  });
});

describe('Overview server health', () => {
  const APP = { name: 'RateBell', version: '1.7.0', builtAt: '2026-12-16T10:00:00.000Z', startedAt: '2026-11-25T09:00:00.000Z' };
  const SERVICES = [
    { id: 'mail', name: 'Mail', state: 'failing', lastOkAt: '2026-12-17T08:00:00.000Z', lastFailureAt: '2026-12-17T09:00:00.000Z', lastError: 'SMTP refused', failuresInRow: 3, checks24h: 10, failures24h: 4 },
    { id: 'push', name: 'Push', state: 'ok', lastOkAt: '2026-12-17T09:30:00.000Z', checks24h: 20, failures24h: 0 },
  ];

  it('shows the App card and the Outside services card', async () => {
    answers['/api/v1/qd/status'] = () => json({ ...STATUS, app: APP });
    answers['/api/v1/qd/status/services'] = () => json({ items: SERVICES });
    renderOverview();

    const app = await screen.findByTestId('app-card');
    expect(within(app).getByText('RateBell')).toBeTruthy();
    expect(within(app).getByText('1.7.0')).toBeTruthy();
    const services = await screen.findByTestId('services-card');
    expect(within(services).getByRole('link', { name: 'All health entries' }).getAttribute('href')).toBe('/system/health');
    const mail = within(services).getByText('Mail').closest('li')!;
    expect(within(mail).getByText('Failing')).toBeTruthy();
    expect(within(mail).getByText('4 of 10 failed in 24 h')).toBeTruthy();
    expect(within(mail).getByText('SMTP refused')).toBeTruthy();
    expect(within(services).getByText('Push').closest('li')!.textContent).toContain('No failures in 24 h');
  });

  it('hides both cards on an older server and when the registry is empty', async () => {
    renderOverview();
    expect(await screen.findByText(ALL_CLEAR)).toBeTruthy();
    expect(screen.queryByTestId('app-card')).toBeNull();
    expect(screen.queryByTestId('services-card')).toBeNull();
    cleanup();

    answers['/api/v1/qd/status/services'] = () => json({ items: [] });
    renderOverview();
    expect(await screen.findByText(ALL_CLEAR)).toBeTruthy();
    expect(screen.queryByTestId('services-card')).toBeNull();
  });

  it("lists the server's attention items; absolute URLs open in a new tab", async () => {
    answers['/api/v1/qd/attention'] = () => json({ generatedAt: '', items: [
      { id: 'mail', level: 'error', title: 'Mail failing', detail: 'SMTP refused', source: 'services', path: 'https://status.example.com/mail' },
      { id: 'job-1', level: 'warning', title: 'Sync rates', count: 3, source: 'jobs', path: '/x/jobs/job-1' },
    ] });
    renderOverview();

    const link = (await within(await screen.findByText('Needs attention').then(el => el.closest('section')!)).findByText('Mail failing')).closest('a')!;
    expect(link.getAttribute('href')).toBe('https://status.example.com/mail');
    expect(link.getAttribute('target')).toBe('_blank');
    const job = within(attention()).getByText(/Sync rates/).closest('a')!;
    expect(job.getAttribute('href')).toBe('/x/jobs/job-1');
    expect(job.getAttribute('target')).toBeNull();
    expect(within(attention()).queryByText(ALL_CLEAR)).toBeNull();
  });

  it("drops the jobs module's item when the server reports jobs items", async () => {
    const module: ConsoleExtension = {
      mount: () => {},
      overview: { attention: async () => [{ id: 'job-1', level: 'error', title: 'Module job item' }] },
    };
    answers['/api/v1/qd/console/extensions'] = () => json({ extensions: [JOBS] });
    answers['/api/v1/qd/attention'] = () => json({ generatedAt: '', items: [{ id: 'job-1', level: 'warning', title: 'Server job item', source: 'jobs' }] });
    vi.mocked(loadExtension).mockResolvedValue(module);
    renderOverview();

    expect(await screen.findByText('Server job item')).toBeTruthy();
    await waitFor(() => expect(vi.mocked(loadExtension)).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText('Module job item')).toBeNull();
  });
});

describe('Overview server health refresh', () => {
  it('asks /attention and /status/services again every minute and shows the new state', async () => {
    let attentionTitle = 'First problem';
    let state = 'ok';
    answers['/api/v1/qd/attention'] = () => json({ generatedAt: '', items: [{ id: 'a', level: 'error', title: attentionTitle, source: 'x' }] });
    answers['/api/v1/qd/status/services'] = () => json({ items: [{ id: 'mail', name: 'Mail', state }] });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderOverview();
      expect(await screen.findByText('First problem')).toBeTruthy();
      expect(within(await screen.findByTestId('services-card')).getByText('Working')).toBeTruthy();

      attentionTitle = 'Second problem';
      state = 'failing';
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(await screen.findByText('Second problem')).toBeTruthy();
      expect(screen.queryByText('First problem')).toBeNull();
      expect(within(screen.getByTestId('services-card')).getAllByText('Failing').length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
