// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { messages } from './messages';
import { splitCommand, portsText, progressPercent, filterContainers } from './format';
import { DB, KEEP, LOCAL, OLD, WEB, dockerServer, operation, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string; language?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
const openMenu = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'More actions' }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Containers tab', () => {
  it('lists the containers with state, health, ports, stack and the CPU and memory of /stats', async () => {
    await renderPage();
    const web = await rowOf('web');
    expect(within(web).getByText('Running')).toBeTruthy();
    expect(within(web).getAllByText('Healthy').length).toBeGreaterThan(0);
    expect(within(web).getByText('0.0.0.0:8080→80/tcp')).toBeTruthy();
    expect(within(web).getByText('shop')).toBeTruthy();
    expect(within(web).getByText('1.5%')).toBeTruthy();
    expect(within(web).getByText('64 MB')).toBeTruthy();
    const db = await rowOf('db');
    expect(within(db).getAllByText('Unhealthy').length).toBeGreaterThan(0);
    const old = await rowOf('old');
    expect(within(old).getByText('Exited')).toBeTruthy();
    expect(screen.getByText('3 containers')).toBeTruthy();
  });

  it('searches and hides stopped containers', async () => {
    await renderPage();
    await rowOf('old');
    fireEvent.click(screen.getByRole('switch', { name: 'Show stopped' }));
    expect(screen.queryByText('old')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search containers' }), { target: { value: 'postgres' } });
    expect(screen.queryByText('web')).toBeNull();
    expect(screen.getByText('db')).toBeTruthy();
  });

  it('refreshes the list and the stats every 5 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const docker = await renderPage();
    await rowOf('web');
    const before = docker.calls.to('GET', '/containers').length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(5100)));
    expect(docker.calls.to('GET', '/containers').length).toBe(before + 1);
    expect(docker.calls.to('GET', '/stats').length).toBeGreaterThanOrEqual(2);
  });

  it('starts, stops and restarts with the right buttons per state, and posts the action', async () => {
    const docker = await renderPage();
    const web = await rowOf('web');
    expect(within(web).queryByRole('button', { name: 'Start web' })).toBeNull();
    fireEvent.click(within(web).getByRole('button', { name: 'Restart web' }));
    await waitFor(() => expect(docker.calls.to('POST', '/containers/' + WEB.id + '/restart')).toHaveLength(1));
    const old = await rowOf('old');
    expect(within(old).getByRole('button', { name: 'Start old' })).toBeTruthy();
    expect(within(old).queryByRole('button', { name: 'Stop old' })).toBeNull();
    expect(fake.state.notices.some(n => n.kind === 'success' && n.message.includes('web'))).toBe(true);
  });

  it('sends the host chosen in the picker with every request', async () => {
    const docker = await renderPage({ hosts: [LOCAL, { name: 'edge', endpoint: 'tcp://10.0.0.5:2376', default: false, reachable: true, version: '26.1.0' }] });
    await rowOf('web');
    fireEvent.click(screen.getByRole('combobox', { name: 'Host' }));
    fireEvent.click(await screen.findByRole('option', { name: /edge/ }));
    await waitFor(() => expect(docker.calls.to('GET', '/containers').some(c => c.path.includes('host=edge'))).toBe(true));
    expect(fake.state.path).toContain('host=edge');
  });
});

describe('permissions', () => {
  it('shows no action to a viewer with docker:read only', async () => {
    await renderPage({}, { permissions: ['docker:read'] });
    const web = await rowOf('web');
    expect(within(web).queryByRole('button', { name: /Start|Stop|Restart|Pause|Kill|Remove/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('manage: start/stop/restart and pause/kill, but no remove; admin adds remove', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:manage'] });
    openMenu(await rowOf('web'));
    expect(screen.getByRole('menuitem', { name: 'Pause' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Kill' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    unmount?.();
    cleanup();
    await renderPage({}, { permissions: ['docker:read', 'docker:admin'] });
    const web = await rowOf('web');
    expect(within(web).queryByRole('button', { name: 'Restart web' })).toBeNull();
    openMenu(web);
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Kill' })).toBeNull();
  });

  it('read-only mode hides every change even for a viewer with every permission', async () => {
    await renderPage({ readOnly: true });
    await rowOf('web');
    expect(await screen.findByText('Read-only')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Start|Stop|Restart) / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Logs' });
    expect(screen.queryByRole('tab', { name: 'Run command' })).toBeNull();
  });

  it('protected containers show a badge and no actions', async () => {
    await renderPage({ containers: [KEEP, WEB] });
    const keeper = await rowOf('keeper');
    expect(within(keeper).getByText('Protected')).toBeTruthy();
    expect(within(keeper).queryByRole('button', { name: /Restart|Start|Stop/ })).toBeNull();
    expect(within(keeper).queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('volumes, networks and images show their create / remove / prune controls only to docker:admin', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:manage'], path: '/?tab=volumes' });
    await screen.findByText('pgdata');
    expect(screen.queryByRole('button', { name: 'Create volume' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove pgdata/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Images' }));
    await screen.findByText('nginx:latest');
    expect(screen.getByRole('button', { name: 'Pull' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prune dangling' })).toBeNull();
  });
});

describe('destructive actions', () => {
  it('asks before removing a container and does nothing on cancel', async () => {
    const docker = await renderPage();
    openMenu(await rowOf('web'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove web?' });
    expect(dialog.textContent).toContain('running');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(docker.calls.list.some(c => c.method === 'DELETE')).toBe(false);
  });

  it('removes a running container with force after the confirm, a stopped one without', async () => {
    const docker = await renderPage();
    openMenu(await rowOf('web'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/containers/' + WEB.id)).toHaveLength(1));
    expect(docker.calls.to('DELETE', '/admin/containers/' + WEB.id)[0].path).toContain('force=true');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    openMenu(await rowOf('old'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/containers/' + OLD.id)).toHaveLength(1));
    expect(docker.calls.to('DELETE', '/admin/containers/' + OLD.id)[0].path).toContain('force=false');
  });

  it('asks before kill, image removal, prune, volume removal and a stack down', async () => {
    const docker = await renderPage();
    openMenu(await rowOf('web'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Kill' }));
    expect(await screen.findByRole('dialog', { name: 'Kill web?' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('tab', { name: 'Images' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Prune dangling' }));
    expect(await screen.findByRole('dialog', { name: 'Prune dangling images?' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Prune' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/images/prune')).toHaveLength(1));
    expect(fake.state.notices.some(n => n.message.includes('reclaimed'))).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Prune unused' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Prune' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/images/prune')).toHaveLength(2));
    expect(docker.calls.to('POST', '/admin/images/prune')[1].body).toEqual({ all: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Volumes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove pgdata' }));
    expect(await screen.findByRole('dialog', { name: 'Remove volume pgdata?' })).toBeTruthy();
    expect(docker.calls.list.some(c => c.method === 'DELETE' && c.path.includes('volumes'))).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Stacks' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Down shop' }));
    expect(await screen.findByRole('dialog', { name: 'Bring shop down?' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Down' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/shop/down')).toHaveLength(1));
  });

  it('shows the server’s error when a change fails', async () => {
    await renderPage({ override: { ['DELETE /admin/containers/' + OLD.id]: () => json({ error: 'container old is protected' }, 409) } });
    openMenu(await rowOf('old'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message.includes('protected'))).toBe(true));
  });
});

describe('unreachable host', () => {
  it('shows the server’s text and a retry that asks the hosts again', async () => {
    let up = false;
    const docker = await renderPage({
      override: {
        'GET /hosts': () => json({ hosts: [{ ...LOCAL, reachable: up, error: up ? undefined : 'cannot reach Docker at local: connect ENOENT /var/run/docker.sock' }], readOnly: false }),
      },
    });
    const state = await screen.findByTestId('host-unreachable');
    expect(state.textContent).toContain('Cannot reach Docker on local');
    expect(state.textContent).toContain('connect ENOENT');
    expect(docker.calls.to('GET', '/containers')).toHaveLength(0);
    up = true;
    fireEvent.click(within(state).getByRole('button', { name: 'Retry' }));
    await rowOf('web');
    expect(screen.queryByTestId('host-unreachable')).toBeNull();
  });

  it('marks an unreachable host in the picker', async () => {
    await renderPage({ hosts: [LOCAL, { name: 'edge', endpoint: 'tcp://10.0.0.5:2376', default: false, reachable: false, error: 'timeout' }] });
    await rowOf('web');
    fireEvent.click(screen.getByRole('combobox', { name: 'Host' }));
    expect(await screen.findByRole('option', { name: /edge · unreachable/ })).toBeTruthy();
  });

  it('a tab failing with 502 shows the text and retries', async () => {
    let fail = true;
    await renderPage({ override: { 'GET /containers': () => (fail ? json({ error: 'cannot reach Docker at local: timeout' }, 502) : json({ host: 'local', containers: [WEB] })) } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('cannot reach Docker at local: timeout');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await rowOf('web');
  });
});

describe('Container detail', () => {
  const open = async (name = 'web') => {
    await renderPage({}, {});
    fireEvent.click(await screen.findByRole('button', { name }));
    await screen.findByRole('tab', { name: 'Summary' });
  };

  it('shows the summary: ports, mounts, networks and the masked environment', async () => {
    await open();
    expect(await screen.findByText('nginx -g daemon off;')).toBeTruthy();
    expect(screen.getByText('/var/lib/postgresql/data')).toBeTruthy();
    expect(screen.getByText('172.20.0.2')).toBeTruthy();
    expect(screen.getByText(/DB_PASSWORD=••••••/)).toBeTruthy();
    expect(fake.state.path).toContain('container=');
  });

  it('goes back to the list', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await rowOf('db');
    expect(fake.state.path).not.toContain('container=');
  });

  it('follows the logs by polling with ?since= the last line, dropping the lines it already has', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls: URLSearchParams[] = [];
    const docker = await (async () => {
      const d = dockerServer({
        logs: query => {
          calls.push(query);
          if (!query.get('since')) return [{ stream: 'stdout', time: '2026-12-04T10:00:01.100Z', text: 'first' }, { stream: 'stderr', time: '2026-12-04T10:00:02.200Z', text: 'second' }];
          // The engine's `since` has a resolution of a second: the last line comes again
          return [{ stream: 'stderr', time: '2026-12-04T10:00:02.200Z', text: 'second' }, { stream: 'stdout', time: '2026-12-04T10:00:03.300Z', text: 'third' }];
        },
      });
      fake = fakeConsole('docker', { server: d.server, permissions: ALL });
      unmount = await mountExtension(module, fake.context);
      return d;
    })();
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Logs' }));
    const logs = await screen.findByLabelText('Logs', { selector: 'pre' });
    await waitFor(() => expect(logs.textContent).toContain('second'));
    expect(calls[0].get('tail')).toBe('100');
    expect(calls[0].get('since')).toBeNull();
    expect(calls[0].get('timestamps')).toBe('true');

    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    await waitFor(() => expect(logs.textContent).toContain('third'));
    expect(calls[1].get('since')).toBe('2026-12-04T10:00:02.200Z');
    expect(logs.textContent?.match(/second/g)).toHaveLength(1);
    expect(docker.calls.to('GET', '/containers/' + WEB.id + '/logs').length).toBeGreaterThanOrEqual(2);

    // Following off: no more requests
    fireEvent.click(screen.getByRole('switch', { name: 'Follow' }));
    const count = calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    expect(calls.length).toBe(count);
  });

  it('draws CPU and memory charts from the polled samples', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
    expect(await screen.findByRole('heading', { name: 'CPU usage' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Memory usage' })).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(3100)));
    expect(screen.getByText('5')).toBeTruthy(); // processes
  });

  it('runs a one-off command (needs docker:exec) and shows stdout and the exit code', async () => {
    const docker = await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Run command' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Command' }), { target: { value: `echo "hello world" 'a b'` } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByLabelText('stdout')).toBeTruthy();
    expect(screen.getByLabelText('stdout').textContent).toBe('hello\n');
    expect(docker.calls.to('POST', '/exec/' + WEB.id)[0].body).toEqual({ command: ['echo', 'hello world', 'a b'] });
  });

  it('does not offer the command without docker:exec', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:manage', 'docker:admin'] });
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Summary' });
    expect(screen.queryByRole('tab', { name: 'Run command' })).toBeNull();
  });

  it('says so when the container is gone', async () => {
    await renderPage({}, { path: '/?container=zzz' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy();
  });
});

describe('Stacks tab', () => {
  it('lists the stacks and opens one with its containers and compose file', async () => {
    const docker = await renderPage({}, { path: '/?tab=stacks' });
    fireEvent.click(await screen.findByRole('button', { name: 'shop' }));
    expect((await screen.findAllByText('/srv/shop/compose.yaml')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Compose file', { selector: 'pre' }).textContent).toContain('image: nginx');
    expect(screen.getByRole('button', { name: 'web' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restart shop' }));
    await waitFor(() => expect(docker.calls.to('POST', '/stacks/shop/restart')).toHaveLength(1));
  });

  it('reports the containers a stack action could not change', async () => {
    await renderPage({ override: { 'POST /stacks/shop/stop': () => json({ ok: false, results: [{ container: 'web', ok: true }, { container: 'db', ok: false, error: 'container db is protected' }] }) } }, { path: '/?tab=stacks' });
    fireEvent.click(await screen.findByRole('button', { name: 'Stop shop' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message.includes('db: container db is protected'))).toBe(true));
  });

  it('shows no compose file when the server has none', async () => {
    await renderPage({ override: { 'GET /stacks/shop': () => json({ host: 'local', stack: { name: 'shop', state: 'running', containers: 1, running: 1, services: ['web'], workingDir: null, configFiles: [] }, containers: [WEB], composeFile: null }) } }, { path: '/?tab=stacks&stack=shop', permissions: [...ALL, 'config:read'] });
    expect(await screen.findByText(/composeRoots setting/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open the Docker settings/ }).getAttribute('href')).toBe('/config?provider=docker');
  });
});

describe('Images tab', () => {
  it('lists the images with size and use', async () => {
    await renderPage({}, { path: '/?tab=images' });
    const nginx = await rowOf('nginx:latest');
    expect(within(nginx).getByText('150 MB')).toBeTruthy();
    const dangling = (await screen.findByText('<none>')).closest('tr') as HTMLElement;
    expect(within(dangling).getByText('Dangling')).toBeTruthy();
  });

  it('shows the progress of a pull from docker:operation events', async () => {
    const docker = await renderPage({}, { path: '/?tab=images' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Image to pull' }), { target: { value: ' nginx ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
    await waitFor(() => expect(docker.calls.to('POST', '/images/pull')).toHaveLength(1));
    expect(docker.calls.to('POST', '/images/pull')[0].body).toEqual({ image: 'nginx' });
    expect(await screen.findByText('Pull nginx:latest')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');

    fake.emit({ type: 'docker:operation', data: operation({ progress: { current: 50 * 1024 * 1024, total: 100 * 1024 * 1024 } }) });
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByText(/50 MB \/ 100 MB · 50%/)).toBeTruthy();

    const imageCalls = docker.calls.to('GET', '/images').length;
    fake.emit({ type: 'docker:operation', data: operation({ state: 'done', progress: null, finishedAt: '2026-12-04T10:01:00Z', message: 'Pulled nginx:latest' }) });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Done')).toBeTruthy();
    await waitFor(() => expect(docker.calls.to('GET', '/images').length).toBe(imageCalls + 1));
  });

  it('polls the operation while it runs when no event arrives, and shows a failure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: 'running' | 'failed' = 'running';
    const docker = await renderPage({ operationById: () => (state === 'running' ? operation({ progress: { current: 25, total: 100 } }) : operation({ state: 'failed', progress: null, error: 'pull access denied' })) }, { path: '/?tab=images' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Image to pull' }), { target: { value: 'private/app' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
    await screen.findByRole('progressbar');
    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    await waitFor(() => expect(docker.calls.to('GET', '/operations/op1').length).toBeGreaterThanOrEqual(1));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    state = 'failed';
    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    expect(await screen.findByText('pull access denied')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
  });

  it('shows a pull started elsewhere (the CLI) from the server’s operations', async () => {
    await renderPage({ operations: [operation({ id: 'cli', title: 'Pull redis:7', progress: { current: 10, total: 40 } })] }, { path: '/?tab=images' });
    expect(await screen.findByText('Pull redis:7')).toBeTruthy();
  });
});

describe('unprotected server', () => {
  const TEXT = 'the Docker plugin needs a protected server (sign-in); see its allowUnprotected setting';

  it('shows the server’s text as a full-page state with a link to the settings, not failed tabs', async () => {
    await renderPage({ override: { 'GET /hosts': () => json({ error: TEXT }, 403) } }, { permissions: [...ALL, 'config:read'] });
    const state = await screen.findByTestId('unprotected');
    expect(state.textContent).toContain(TEXT);
    expect(state.textContent).toContain('The Docker plugin needs a protected server');
    expect(within(state).getByRole('link', { name: /Open the Docker settings/ }).getAttribute('href')).toBe('/config?provider=docker');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('alert', { name: /Could not load/ })).toBeNull();
  });

  it('leaves out the link without config:read', async () => {
    await renderPage({ override: { 'GET /hosts': () => json({ error: TEXT }, 403) } }, { permissions: ['docker:read'] });
    const state = await screen.findByTestId('unprotected');
    expect(within(state).queryByRole('link')).toBeNull();
  });
});

describe('failed changes show the server’s text', () => {
  it('a pull that cannot start', async () => {
    await renderPage({ override: { 'POST /images/pull': () => json({ error: 'too many operations are running (5 at most)' }, 409) } }, { path: '/?tab=images' });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Image to pull' }), { target: { value: 'nginx' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'too many operations are running (5 at most)', kind: 'error' }));
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('a stats request with too many ids does not break the list', async () => {
    await renderPage({ override: { 'GET /stats': () => json({ error: 'too many ids (100 at most)' }, 400) } });
    const web = await rowOf('web');
    expect(within(web).getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('layout', () => {
  it('truncates the image on one line with the full text as title; names do not wrap', async () => {
    await renderPage({ containers: [{ ...WEB, name: 'kaf5732-mssql', image: 'mcr.microsoft.com/mssql/server:2022-latest' }] });
    const image = await screen.findByTitle('mcr.microsoft.com/mssql/server:2022-latest');
    expect(image.className).toContain('truncate');
    expect(screen.getByRole('button', { name: 'kaf5732-mssql' }).className).toContain('whitespace-nowrap');
  });

  it('on a phone shows the state next to the name and every action in the row’s menu', async () => {
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn) }));
    await renderPage();
    const web = await rowOf('web');
    expect(within(web).getAllByText('Running').length).toBeGreaterThan(0);
    expect(within(web).getAllByText('web:latest').length).toBeGreaterThan(0);
    expect(within(web).queryByRole('button', { name: 'Restart web' })).toBeNull();
    openMenu(web);
    expect(screen.getByRole('menuitem', { name: 'Restart' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Stop' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe('Volumes, Networks and System', () => {
  it('creates a volume', async () => {
    const docker = await renderPage({}, { path: '/?tab=volumes' });
    fireEvent.click(await screen.findByRole('button', { name: 'Create volume' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create volume' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'cache' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/volumes')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/volumes')[0].body).toEqual({ name: 'cache' });
  });

  it('creates a network and offers no removal for the built-in ones', async () => {
    const docker = await renderPage({}, { path: '/?tab=networks' });
    const bridge = (await screen.findByText('Built-in')).closest('tr') as HTMLElement;
    expect(within(bridge).getByText('172.17.0.0/16')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove bridge' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove shop_default' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create network' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'edge-net' } });
    fireEvent.change(within(dialog).getByLabelText('Subnet'), { target: { value: '172.30.0.0/16' } });
    fireEvent.click(within(dialog).getByLabelText(/Internal network/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/networks')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/networks')[0].body).toEqual({ name: 'edge-net', internal: true, subnet: '172.30.0.0/16' });
  });

  it('shows the engine, the disk usage with reclaimable sizes and the events', async () => {
    await renderPage({}, { path: '/?tab=system' });
    expect(await screen.findByText('27.3.1 (API 1.47)')).toBeTruthy();
    expect(screen.getByText('3 total · 2 running · 0 paused · 1 stopped')).toBeTruthy();
    expect(await screen.findByText('5 MB reclaimable · 2 items')).toBeTruthy();
    expect(await screen.findByText('start')).toBeTruthy();
  });
});

describe('Overview card and the page declaration', () => {
  it('shows running / total containers of the default host and the unhealthy count', async () => {
    const docker = dockerServer();
    const card = fakeConsole('docker', { server: docker.server, permissions: ALL });
    const un = await mountExtension({ mount: module.overview!.cards![0].mount } as unknown as ConsoleExtension, card.context);
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    expect(screen.getByText('1 unhealthy')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open the Docker page: 2 of 3 containers running, 1 unhealthy/ })).toBeTruthy();
    expect(docker.calls.to('GET', '/containers')[0].path).toBe('/api/v1/qcli/docker/containers?all=true');
    fireEvent.click(screen.getByRole('button'));
    expect(card.state.path).toBe('/');
    un();
  });

  it('says it could not load when the host is unreachable', async () => {
    const docker = dockerServer({ override: { 'GET /containers': () => json({ error: 'cannot reach Docker at local: down' }, 502) } });
    const card = fakeConsole('docker', { server: docker.server, permissions: ALL });
    const un = await mountExtension({ mount: module.overview!.cards![0].mount } as unknown as ConsoleExtension, card.context);
    expect(await screen.findByText('Could not load Docker')).toBeTruthy();
    un();
  });
});

describe('messages', () => {
  it('has every English key in each of the 11 languages (plural forms count by their base)', () => {
    const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');
    for (const [ns, all] of Object.entries(messages)) {
      const en = Object.keys(all.en);
      for (const { code } of LOCALES.filter(l => l.code !== 'en')) {
        const own = (all as Record<string, Record<string, string> | undefined>)[code] ?? {};
        const missing = en.filter(key => !(key in own) && !(base(key) !== key && `${base(key)}_other` in own));
        expect({ ns, code, missing }).toEqual({ ns, code, missing: [] });
      }
    }
  });

  it('keeps the placeholders of every translation', () => {
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    const all = messages.docker as unknown as Record<string, Record<string, string>>;
    for (const [code, own] of Object.entries(all)) {
      if (code === 'en') continue;
      for (const [key, text] of Object.entries(own)) {
        const en = all.en[key] ?? all.en[key.replace(/_(zero|one|two|few|many|other)$/, '_other')];
        if (en === undefined) continue;
        const expected = holes(en);
        // A plural form may drop {count} when the form is singular ("one apple")
        expect({ code, key, holes: holes(text).filter(h => h !== 'count' || expected.includes(h)) }).toEqual({ code, key, holes: holes(text).filter(h => expected.includes(h)) });
        expect(holes(text).filter(h => !expected.includes(h)), `${code}.${key}`).toEqual([]);
      }
    }
  });

  it('renders the page in another language', async () => {
    await renderPage({}, { language: 'de' });
    expect(await screen.findByRole('tab', { name: 'Container' })).toBeTruthy();
  });
});

describe('helpers', () => {
  it('splits a command line with quotes and escapes', () => {
    expect(splitCommand(`ls -la  /app`)).toEqual(['ls', '-la', '/app']);
    expect(splitCommand(`sh -c "echo 'a b' && exit 3"`)).toEqual(['sh', '-c', "echo 'a b' && exit 3"]);
    expect(splitCommand(`echo a\\ b ''`)).toEqual(['echo', 'a b', '']);
    expect(splitCommand('   ')).toEqual([]);
  });

  it('folds IPv4 and IPv6 bindings of a port into one', () => {
    expect(portsText([{ ip: '0.0.0.0', private: 80, public: 8080, type: 'tcp' }, { ip: '::', private: 80, public: 8080, type: 'tcp' }, { private: 53, type: 'udp' }])).toBe('0.0.0.0:8080→80/tcp, 53/udp');
  });

  it('computes a progress percentage', () => {
    expect(progressPercent(null)).toBeNull();
    expect(progressPercent({ current: 1, total: 0 })).toBeNull();
    expect(progressPercent({ current: 150, total: 100 })).toBe(100);
    expect(progressPercent({ current: 1, total: 3 })).toBe(33);
  });

  it('filters by every word and by state', () => {
    expect(filterContainers([WEB, DB, OLD], 'shop db', true).map(c => c.name)).toEqual(['db']);
    expect(filterContainers([WEB, DB, OLD], '', false).map(c => c.name)).toEqual(['web', 'db']);
  });
});
