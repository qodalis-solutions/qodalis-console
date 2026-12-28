// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { messages } from './messages';
import { splitCommand, portsText, progressPercent, filterContainers } from './format';
import { DB, DOWN_STACK, HISTORY_OFF, KEEP, LOCAL, OLD, STACKS, WEB, container, dockerServer, operation, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string; language?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path: '/?tab=containers', ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
const openMenu = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'More actions' }));
/** Picks an item of a row's "⋯" menu. */
const rowAction = async (row: string, item: string) => {
  openMenu(await rowOf(row));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};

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
    await waitFor(() => expect(screen.queryByText('old')).toBeNull());
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search containers' }), { target: { value: 'postgres' } });
    await waitFor(() => expect(screen.queryByText('web')).toBeNull());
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
    // Logs are for every viewer; no change action is offered
    openMenu(web);
    expect(screen.getByRole('menuitem', { name: 'Logs' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Pause|Kill|Remove|Edit|Duplicate|Terminal/ })).toBeNull();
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
    expect(screen.queryByRole('button', { name: /^(Start|Stop|Restart) / })).toBeNull();
    openMenu(await rowOf('web'));
    expect(screen.queryByRole('menuitem', { name: /Pause|Kill|Remove|Edit|Duplicate|Terminal/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Logs' });
    expect(screen.queryByRole('tab', { name: 'Run command' })).toBeNull();
  });

  it('protected containers show a badge and only disabled actions', async () => {
    await renderPage({ containers: [KEEP, WEB] });
    const keeper = await rowOf('keeper');
    expect(within(keeper).getByText('Protected')).toBeTruthy();
    for (const name of ['Stop keeper', 'Restart keeper']) {
      const button = within(keeper).getByRole('button', { name });
      expect(button).toHaveProperty('disabled', true);
      expect(button.getAttribute('title')).toBeTruthy();
    }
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
    fireEvent.click(await screen.findByRole('button', { name: 'Remove scratch' }));
    expect(await screen.findByRole('dialog', { name: 'Remove volume scratch?' })).toBeTruthy();
    expect(docker.calls.list.some(c => c.method === 'DELETE' && c.path.includes('volumes'))).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Stacks' }));
    await rowAction('shop', 'Down');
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
      fake = fakeConsole('docker', { server: d.server, permissions: ALL, path: '/?tab=containers' });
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
    fireEvent.click(screen.getByRole('tab', { name: 'Compose file' }));
    expect(screen.getByLabelText('Compose file', { selector: 'pre' }).textContent).toContain('image: nginx');
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Stack sections' })).getByRole('tab', { name: 'Containers' }));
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
    fireEvent.click(await screen.findByRole('tab', { name: 'Compose file' }));
    expect(await screen.findByText(/composeRoots setting/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open the Docker settings/ }).getAttribute('href')).toBe('/system/config?provider=docker');
  });
});

describe('Stacks: compose', () => {
  const STACKS_WITH_DOWN = [...STACKS, DOWN_STACK];
  const up = (extra: Partial<ReturnType<typeof operation>> = {}) => operation({ id: 'up1', kind: 'stack-up', title: 'Deploy blog', progress: null, log: [], ...extra });
  const stacksTab = { path: '/?tab=stacks' };
  const typeInto = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const newStackForm = async (name: string, yaml: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'New stack' }));
    const dialog = await screen.findByRole('dialog', { name: 'New stack' });
    typeInto('Stack name', name);
    typeInto('Compose file (YAML)', yaml);
    return dialog;
  };

  it('shows the server’s reason when compose is not available, with the settings link only for those who may open them', async () => {
    await renderPage({ compose: { available: false, roots: [], error: 'no composeRoots are set' } }, { ...stacksTab, permissions: [...ALL, 'config:read'] });
    expect(await screen.findByText('no composeRoots are set')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open the Docker settings/ }).getAttribute('href')).toBe('/system/config?provider=docker');
    expect(screen.queryByRole('button', { name: 'New stack' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit shop' })).toBeNull();
    // down without the compose CLI stays the plain Engine API one, without the volumes switch
    await rowAction('shop', 'Down');
    expect(within(await screen.findByRole('dialog')).queryByRole('switch')).toBeNull();
  });

  it('shows no settings link to a viewer who may not open them, and no banner when compose works', async () => {
    cleanup();
    await renderPage({ compose: { available: false, roots: [], error: 'the docker compose CLI was not found on this server' } }, stacksTab);
    expect(await screen.findByText('the docker compose CLI was not found on this server')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open the Docker settings/ })).toBeNull();
    unmount?.();
    cleanup();
    await renderPage({}, stacksTab);
    await screen.findByRole('button', { name: 'New stack' });
    expect(screen.queryByText('Compose is not available')).toBeNull();
  });

  it('lists a stack that is down with its state and offers only the file actions', async () => {
    await renderPage({ stacks: STACKS_WITH_DOWN }, stacksTab);
    const row = await rowOf('blog');
    expect(within(row).getAllByText('Down').length).toBeGreaterThan(0);
    openMenu(row);
    expect(screen.getByRole('menuitem', { name: 'Edit' }).getAttribute('aria-disabled')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Deploy' }).getAttribute('aria-disabled')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Delete file' }).getAttribute('aria-disabled')).toBeNull();
    // what makes no sense for a stack that is down is disabled, not offered
    expect((within(row).getByRole('button', { name: 'Start blog' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Down' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // a stack with containers cannot lose its file
    openMenu(await rowOf('shop'));
    expect(screen.getByRole('menuitem', { name: 'Delete file' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Edit' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('validates the name of a new stack', async () => {
    const docker = await renderPage({}, stacksTab);
    await newStackForm('Bad Name', 'services: {}');
    fireEvent.blur(screen.getByLabelText('Stack name'));
    expect(screen.getByText(/Use lowercase letters, digits/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    typeInto('Stack name', 'shop');
    fireEvent.blur(screen.getByLabelText('Stack name'));
    expect(screen.getByText('A stack with this name already exists.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save and deploy' }) as HTMLButtonElement).disabled).toBe(true);
    typeInto('Stack name', 'good-name_1');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(docker.calls.to('PUT', '/admin/stacks/good-name_1/compose')).toHaveLength(0);
  });

  it('saves a new stack without deploying it, and refreshes the list', async () => {
    const docker = await renderPage({}, stacksTab);
    await newStackForm('blog', 'services:\n  web:\n    image: nginx\n');
    const before = docker.calls.to('GET', '/stacks').length;
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/stacks/blog/compose')).toHaveLength(1));
    expect(docker.calls.to('PUT', '/admin/stacks/blog/compose')[0].body).toEqual({ content: 'services:\n  web:\n    image: nginx\n' });
    expect(docker.calls.to('POST', '/admin/stacks/blog/up')).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(docker.calls.to('GET', '/stacks').length).toBeGreaterThan(before));
    expect(fake.state.notices.some(n => n.kind === 'success' && n.message.includes('blog'))).toBe(true);
  });

  it('saves and deploys: the file, then the up, with the output of the operation shown and the list refreshed when it ends', async () => {
    const docker = await renderPage({ override: { 'POST /admin/stacks/blog/up': () => json({ operation: up({ log: ['Network blog_default Creating'], message: 'Network blog_default Creating' }) }, 202) } }, stacksTab);
    await newStackForm('blog', 'services:\n  web:\n    image: nginx\n');
    fireEvent.click(screen.getByRole('button', { name: 'Save and deploy' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/blog/up')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/stacks/blog/up')[0].body).toEqual({ pull: false });
    expect(docker.calls.list.findIndex(c => c.method === 'PUT')).toBeLessThan(docker.calls.list.findIndex(c => c.path.includes('/up')));
    const log = await screen.findByLabelText('Output of Deploy blog');
    expect(log.tagName).toBe('PRE');
    expect(log.className).toContain('font-mono');
    expect(log.textContent).toContain('Network blog_default Creating');
    expect(screen.getAllByText('Network blog_default Creating').length).toBeGreaterThan(1); // the last line is the status
    // the event socket adds lines
    act(() => fake.emit({ type: 'docker:operation', data: up({ log: ['Network blog_default Creating', 'Container blog-web-1 Starting'], message: 'Container blog-web-1 Starting' }) }));
    await waitFor(() => expect(screen.getByLabelText('Output of Deploy blog').textContent).toContain('Container blog-web-1 Starting'));
    const before = docker.calls.to('GET', '/stacks').length;
    act(() => fake.emit({ type: 'docker:operation', data: up({ state: 'done', finishedAt: '2026-12-04T10:01:00Z', log: ['Container blog-web-1 Started'], message: 'Container blog-web-1 Started' }) }));
    await waitFor(() => expect(docker.calls.to('GET', '/stacks').length).toBeGreaterThan(before));
  });

  it('polls the operation every 2 s when no event arrives, and keeps the log of a failed one with its error', async () => {
    const docker = await renderPage({
      override: { 'POST /admin/stacks/shop/up': () => json({ operation: up({ title: 'Deploy shop', log: ['Pulling web'] }) }, 202) },
      operationById: () => up({ title: 'Deploy shop', state: 'failed', log: ['Pulling web', 'pull access denied'], error: 'compose exited with code 1' }),
    }, stacksTab);
    await rowAction('shop', 'Deploy');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Deploy shop?' })).getByRole('button', { name: 'Deploy' }));
    await screen.findByLabelText('Output of Deploy shop');
    await waitFor(() => expect(docker.calls.to('GET', '/operations/up1').length).toBeGreaterThan(0), { timeout: 4000 });
    expect(await screen.findByText('compose exited with code 1')).toBeTruthy();
    expect(screen.getByLabelText('Output of Deploy shop').textContent).toContain('pull access denied');
  });

  it('shows compose’s message under the editor and keeps the text when the file is refused', async () => {
    const message = 'services.web.image must be a string\nline 3: invalid';
    const docker = await renderPage({ override: { 'PUT /admin/stacks/blog/compose': () => json({ error: message }, 400) } }, stacksTab);
    await newStackForm('blog', 'services:\n  web:\n    image: 1\n');
    fireEvent.click(screen.getByRole('button', { name: 'Save and deploy' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(alert.className).toContain('font-mono');
    expect(alert.className).toContain('whitespace-pre-wrap');
    expect((screen.getByLabelText('Compose file (YAML)') as HTMLTextAreaElement).value).toBe('services:\n  web:\n    image: 1\n');
    expect(screen.getByRole('dialog', { name: 'New stack' })).toBeTruthy();
    expect(docker.calls.to('POST', '/admin/stacks/blog/up')).toHaveLength(0);
  });

  it('edits the file of a stack, loaded from the stack, and Tab indents with two spaces', async () => {
    const docker = await renderPage({}, stacksTab);
    await rowAction('shop', 'Edit');
    const area = (await screen.findByDisplayValue(/image: nginx/)) as HTMLTextAreaElement;
    expect(area.className).toContain('font-mono');
    expect(area.className).toContain('min-h-');
    area.focus();
    area.setSelectionRange(0, 0);
    fireEvent.keyDown(area, { key: 'Tab' });
    expect(area.value.startsWith('  services:')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/stacks/shop/compose')).toHaveLength(1));
    expect((docker.calls.to('PUT', '/admin/stacks/shop/compose')[0].body as { content: string }).content.startsWith('  services:')).toBe(true);
    expect(screen.queryByLabelText('Stack name')).toBeNull();
  });

  it('deploys after a confirm, with the pull switch', async () => {
    const docker = await renderPage({}, stacksTab);
    await rowAction('shop', 'Deploy');
    const dialog = await screen.findByRole('dialog', { name: 'Deploy shop?' });
    expect(docker.calls.to('POST', '/admin/stacks/shop/up')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Pull images first' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deploy' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/shop/up')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/stacks/shop/up')[0].body).toEqual({ pull: true });
    expect(docker.calls.to('POST', '/admin/stacks/shop/up')[0].path).not.toContain('host=');
  });

  it('brings a stack with a file down with or without its volumes; a stack without a file keeps the plain down', async () => {
    const docker = await renderPage({ stacks: [...STACKS, { ...DOWN_STACK, name: 'legacy', state: 'running', containers: 1, running: 1, composeFile: null }] }, stacksTab);
    await rowAction('shop', 'Down');
    let dialog = await screen.findByRole('dialog', { name: 'Bring shop down?' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: "Also remove the stack's volumes" }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Down' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/shop/down')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/stacks/shop/down')[0].body).toEqual({ volumes: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await rowAction('shop', 'Down');
    dialog = await screen.findByRole('dialog', { name: 'Bring shop down?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Down' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/shop/down')).toHaveLength(2));
    expect(docker.calls.to('POST', '/admin/stacks/shop/down')[1].body).toEqual({ volumes: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await rowAction('legacy', 'Down');
    dialog = await screen.findByRole('dialog', { name: 'Bring legacy down?' });
    expect(within(dialog).queryByRole('switch')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Down' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/legacy/down')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/stacks/legacy/down')[0].body).toBeUndefined();
  });

  it('deletes the file of a stack that is down after a confirm', async () => {
    const docker = await renderPage({ stacks: STACKS_WITH_DOWN }, stacksTab);
    await rowAction('blog', 'Delete file');
    const dialog = await screen.findByRole('dialog', { name: 'Delete the compose file of blog?' });
    expect(docker.calls.to('DELETE', '/admin/stacks/blog/compose')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete file' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/stacks/blog/compose')).toHaveLength(1));
  });

  it('shows the server’s refusal of a deploy as it is', async () => {
    await renderPage({ override: { 'POST /admin/stacks/shop/up': () => json({ error: 'stack shop is already being updated' }, 409) } }, stacksTab);
    await rowAction('shop', 'Deploy');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Deploy' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message === 'stack shop is already being updated')).toBe(true));
  });

  it('offers none of it without docker:admin or in read-only mode', async () => {
    for (const options of [{ permissions: ['docker:read', 'docker:manage', 'docker:exec'] }, { permissions: ALL, readOnly: true }]) {
      await renderPage({ stacks: STACKS_WITH_DOWN, readOnly: options.readOnly }, { path: stacksTab.path, permissions: options.permissions });
      await rowOf('blog');
      for (const name of ['Edit shop', 'Deploy shop', 'Edit blog', 'Delete file blog', 'Down shop']) expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByRole('button', { name: 'New stack' })).toBeNull();
      unmount?.();
      unmount = undefined;
      cleanup();
    }
  });

  it('keeps every compose action reachable on a phone, in the row’s menu', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await renderPage({ stacks: STACKS_WITH_DOWN }, stacksTab);
    expect(await screen.findByRole('button', { name: 'New stack' })).toBeTruthy();
    const shop = await rowOf('shop');
    expect(within(shop).queryByRole('button', { name: 'Edit shop' })).toBeNull();
    openMenu(shop);
    for (const item of ['Start', 'Stop', 'Restart', 'Edit', 'Deploy', 'Down', 'Delete file']) expect(screen.getByRole('menuitem', { name: item })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    openMenu(await rowOf('blog'));
    expect((await screen.findByRole('menuitem', { name: 'Delete file' })).getAttribute('aria-disabled')).toBeNull();
    vi.unstubAllGlobals();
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
    expect(within(state).getByRole('link', { name: /Open the Docker settings/ }).getAttribute('href')).toBe('/system/config?provider=docker');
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

  it('creates a network and disables removal for the built-in ones', async () => {
    const docker = await renderPage({}, { path: '/?tab=networks' });
    const bridge = (await screen.findByText('Built-in')).closest('tr') as HTMLElement;
    expect(within(bridge).getByText('172.17.0.0/16')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Remove bridge/ })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Remove spare' })).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: 'Create network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create network' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'edge-net' } });
    fireEvent.change(within(dialog).getByLabelText('Subnet'), { target: { value: '172.30.0.0/16' } });
    expect(within(dialog).getByRole('switch', { name: /Internal network/ }).getAttribute('aria-checked')).toBe('false');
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
  const mountCard = async (options: Options = {}) => {
    const docker = dockerServer(options);
    const card = fakeConsole('docker', { server: docker.server, permissions: ALL });
    const un = await mountExtension({ mount: module.overview!.cards![0].mount } as unknown as ConsoleExtension, card.context);
    return { docker, card, un };
  };

  it('shows running / total containers of the default host and the unhealthy count', async () => {
    const { docker, card, un } = await mountCard();
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    expect(screen.getByText('1 unhealthy')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open the Docker page: 2 of 3 containers running, 1 unhealthy, 0 restarting/ })).toBeTruthy();
    // The total and the restarting ones are counts (size 1); the running ones are read for the unhealthy count
    expect(docker.calls.to('GET', '/containers').map(c => c.path).sort()).toEqual([
      '/api/v1/qcli/docker/containers?all=true&page=1&size=1',
      '/api/v1/qcli/docker/containers?all=true&state=restarting&page=1&size=1',
      '/api/v1/qcli/docker/containers?all=true&state=running&page=1&size=100',
    ].sort());
    fireEvent.click(screen.getByRole('button'));
    expect(card.state.path).toBe('/');
    un();
  });

  it('draws the CPU and memory of the last hour from the history, and counts the restarting containers', async () => {
    const { docker, un } = await mountCard({ containers: [WEB, DB, container('flaky', { state: 'restarting' })] });
    expect(await screen.findByText('1 restarting')).toBeTruthy();
    const trends = await screen.findByTestId('card-trends');
    expect(within(trends).getByRole('img', { name: 'CPU · last hour' }).querySelector('path')!.getAttribute('d')).toMatch(/^M/);
    expect(within(trends).getByRole('img', { name: 'Memory · last hour' })).toBeTruthy();
    const [call] = docker.calls.to('GET', '/stats/history');
    const q = new URLSearchParams(call.path.split('?')[1]);
    expect(Number(q.get('to')) - Number(q.get('from'))).toBe(3600);
    un();
  });

  it('has no trends, but still the counts, on a server without the history or with the sampler off', async () => {
    const old = await mountCard({ override: { 'GET /stats/history': () => json({ error: 'no route' }, 404) } });
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    expect(screen.queryByTestId('card-trends')).toBeNull();
    old.un();
    cleanup();
    const off = await mountCard({ history: HISTORY_OFF });
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    expect(screen.queryByTestId('card-trends')).toBeNull();
    off.un();
  });

  it('lists unhealthy containers and out-of-memory kills of the last 24 hours under "Needs attention", linking to each', async () => {
    const docker = dockerServer();
    const context = fakeConsole('docker', { server: docker.server, permissions: ALL }).context;
    const items = await module.overview!.attention!(context);
    expect(items.map(i => [i.id, i.level, i.title, i.detail])).toEqual([
      [`unhealthy:${DB.id}`, 'error', 'db', 'Unhealthy'],
      [`oom:${DB.id}`, 'warning', 'db', '2 out-of-memory kills · last 24 hours'],
    ]);
    expect(items[0].path).toBe(`/?tab=containers&container=${DB.id}`);
  });

  it('lists the unhealthy containers alone on a server without the events summary', async () => {
    const docker = dockerServer({ override: { 'GET /events/summary': () => json({ error: 'no route' }, 404) } });
    const context = fakeConsole('docker', { server: docker.server, permissions: ALL, language: 'de' }).context;
    const items = await module.overview!.attention!(context);
    expect(items.map(i => i.title)).toEqual(['db']);
    expect(items[0].detail).toBe('Fehlerhaft');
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
