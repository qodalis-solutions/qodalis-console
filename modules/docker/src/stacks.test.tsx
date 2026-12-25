// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { containerColor } from './containerColor';
import { starterCompose } from './rules';
import { DOWN_STACK, PARTIAL_STACK, RUNNING_STACK, STOPPED_STACK, UNEDITABLE_STACK, dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];
const stacksTab = '/?tab=stacks';

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path: stacksTab, ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const rowOf = async (name: string) => (await screen.findByRole('button', { name })).closest('tr') as HTMLElement;
const openMenu = (row: HTMLElement) => fireEvent.click(within(row).getByRole('button', { name: 'More actions' }));
const menuItem = (name: string) => screen.getByRole('menuitem', { name });
const disabled = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true;
/** Waits until the compose probe has answered (Edit and Deploy appear in the menu). */
const composeReady = () => screen.findByRole('button', { name: 'New stack' });

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

type Expect = Record<'start' | 'stop' | 'restart' | 'pull' | 'edit' | 'deploy' | 'down' | 'delete', boolean | string>;
const NOT_RUNNING = 'No container is running';
const NO_CONTAINERS = 'The stack has no containers';
const NOT_DOWN = 'Only available while the stack is down';

/** Per state: true = enabled, a string = disabled with that tooltip. */
const STATES: Array<[string, typeof RUNNING_STACK, Expect]> = [
  ['running', RUNNING_STACK, { start: 'All 2 containers are already running', stop: true, restart: true, pull: true, edit: true, deploy: true, down: true, delete: NOT_DOWN }],
  ['partial', PARTIAL_STACK, { start: true, stop: true, restart: true, pull: true, edit: true, deploy: true, down: true, delete: NOT_DOWN }],
  ['stopped', STOPPED_STACK, { start: true, stop: NOT_RUNNING, restart: NOT_RUNNING, pull: true, edit: true, deploy: true, down: true, delete: NOT_DOWN }],
  ['down', DOWN_STACK, { start: NO_CONTAINERS, stop: NOT_RUNNING, restart: NOT_RUNNING, pull: NO_CONTAINERS, edit: true, deploy: true, down: NO_CONTAINERS, delete: true }],
  [
    'uneditable',
    UNEDITABLE_STACK,
    { start: 'The container is already running', stop: true, restart: true, pull: true, edit: UNEDITABLE_STACK.reason!, deploy: UNEDITABLE_STACK.reason!, down: true, delete: 'The stack has no compose file' },
  ],
];

describe('Stack list badge', () => {
  it('marks a stack that is not managed, with its reason as tooltip, and no other', async () => {
    await renderPage({ stacks: [RUNNING_STACK, UNEDITABLE_STACK] });
    await rowOf(UNEDITABLE_STACK.name);
    const badges = screen.getAllByText('Not managed');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('[title]')?.getAttribute('title')).toBe(UNEDITABLE_STACK.reason);
  });
});

describe('Stack actions follow the state of the stack', () => {
  it.each(STATES)('%s: enables what makes sense and says why for the rest', async (_state, stack, want) => {
    await renderPage({ stacks: [stack] });
    await composeReady();
    const row = await rowOf(stack.name);
    const check = (label: string, el: HTMLElement, expected: boolean | string) => {
      if (expected === true) expect(disabled(el), `${label} enabled`).toBe(false);
      else {
        expect(disabled(el), `${label} disabled`).toBe(true);
        expect(el.getAttribute('title'), `${label} tooltip`).toBe(expected);
      }
    };
    check('start', within(row).getByRole('button', { name: `Start ${stack.name}` }), want.start);
    check('stop', within(row).getByRole('button', { name: `Stop ${stack.name}` }), want.stop);
    check('restart', within(row).getByRole('button', { name: `Restart ${stack.name}` }), want.restart);
    // the rest is in the menu, not on the row
    for (const label of ['Pull', 'Edit', 'Deploy', 'Down', 'Delete file']) expect(within(row).queryByRole('button', { name: `${label} ${stack.name}` })).toBeNull();
    await waitFor(() => expect(within(row).getByRole('button', { name: 'More actions' })).toBeTruthy());
    openMenu(row);
    await screen.findByRole('menuitem', { name: 'Edit' });
    check('pull', menuItem('Pull'), want.pull);
    check('edit', menuItem('Edit'), want.edit);
    check('deploy', menuItem('Deploy'), want.deploy);
    check('down', menuItem('Down'), want.down);
    check('delete', menuItem('Delete file'), want.delete);
  });

  it('keeps Edit and Deploy as buttons in the header of the stack page, with the same rules', async () => {
    await renderPage({ stacks: [UNEDITABLE_STACK] }, { path: `${stacksTab}&stack=x` });
    const edit = (await screen.findByRole('button', { name: 'Edit x' })) as HTMLButtonElement;
    const deploy = screen.getByRole('button', { name: 'Deploy x' }) as HTMLButtonElement;
    expect(edit.disabled && deploy.disabled).toBe(true);
    expect(edit.title).toBe(UNEDITABLE_STACK.reason);
    expect((screen.getByRole('button', { name: 'Stop x' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Start x' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('runs an enabled action and does nothing for a disabled one', async () => {
    const docker = await renderPage({ stacks: [RUNNING_STACK] });
    const row = await rowOf('api');
    fireEvent.click(within(row).getByRole('button', { name: 'Start api' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Stop api' }));
    await waitFor(() => expect(docker.calls.to('POST', '/stacks/api/stop')).toHaveLength(1));
    expect(docker.calls.to('POST', '/stacks/api/start')).toHaveLength(0);
  });

  it('hides Edit, Deploy, Down and Delete file from a viewer without docker:admin, keeping the manage actions', async () => {
    await renderPage({ stacks: [DOWN_STACK, RUNNING_STACK] }, { permissions: ['docker:read', 'docker:manage'] });
    const row = await rowOf('api');
    expect(within(row).getByRole('button', { name: 'Restart api' })).toBeTruthy();
    openMenu(row);
    expect(menuItem('Pull')).toBeTruthy();
    for (const item of ['Edit', 'Deploy', 'Down', 'Delete file']) expect(screen.queryByRole('menuitem', { name: item })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New stack' })).toBeNull();
  });

  it('shows no change at all in read-only mode', async () => {
    await renderPage({ stacks: [DOWN_STACK, RUNNING_STACK], readOnly: true });
    const row = await rowOf('api');
    expect(within(row).queryByRole('button', { name: /^(Start|Stop|Restart) / })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New stack' })).toBeNull();
  });
});

describe('Stacks: empty states', () => {
  it('names the action that fills the list when compose is available and the viewer is an admin', async () => {
    await renderPage({ stacks: [] });
    expect(await screen.findByText('No stacks yet.')).toBeTruthy();
    expect(screen.getByText('Create one with New stack.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New stack' })).toBeTruthy();
  });

  it('shows the reason compose is not available instead of the hint to create a stack', async () => {
    await renderPage({ stacks: [], compose: { available: false, roots: [], error: 'no composeRoots are set' } });
    expect(await screen.findByText('No stacks yet.')).toBeTruthy();
    // the banner and the empty state both carry the reason
    await waitFor(() => expect(screen.getAllByText('no composeRoots are set')).toHaveLength(2));
    expect(screen.queryByText('Create one with New stack.')).toBeNull();
    expect(screen.queryByText(/create one with docker compose/i)).toBeNull();
  });

  it('says only "No stacks yet." to a viewer who may not create one', async () => {
    await renderPage({ stacks: [] }, { permissions: ['docker:read', 'docker:manage'] });
    expect(await screen.findByText('No stacks yet.')).toBeTruthy();
    expect(screen.queryByText('Create one with New stack.')).toBeNull();
  });
});

describe('Stack page', () => {
  it('shows why a stack cannot be edited as a notice', async () => {
    await renderPage({ stacks: [UNEDITABLE_STACK] }, { path: `${stacksTab}&stack=x` });
    const notice = await screen.findByText(UNEDITABLE_STACK.reason!);
    expect(notice.getAttribute('role')).toBe('status');
  });

  it('shows no notice for a stack that can be edited', async () => {
    await renderPage({ stacks: [RUNNING_STACK] }, { path: `${stacksTab}&stack=api` });
    await screen.findByText('Compose files');
    expect(screen.queryByText(/outside the compose folders/)).toBeNull();
  });

  it('lists the real compose file and never the plugin’s private files', async () => {
    const stack = { ...RUNNING_STACK, configFiles: ['/var/folders/ab/T/qodalis-docker-1a2b/compose.yaml', '/srv/api/compose.yaml', '/srv/api/override.yaml'] };
    await renderPage({ override: { 'GET /stacks/api': () => json({ host: 'local', stack, containers: [], composeFile: { path: '/srv/api/compose.yaml', content: 'services: {}\n' } }) } }, { path: `${stacksTab}&stack=api` });
    const files = (await screen.findByText('Compose files')).nextElementSibling as HTMLElement;
    expect(files.textContent).toBe('/srv/api/compose.yaml, /srv/api/override.yaml');
    expect(document.body.textContent).not.toContain('qodalis-docker');
    fireEvent.click(screen.getByRole('tab', { name: 'Compose file' }));
    expect(screen.getByLabelText('Compose file', { selector: 'pre' }).textContent).toContain('services: {}');
  });

  it('has Containers, Compose file and Logs tabs, the containers first', async () => {
    await renderPage({ stacks: [RUNNING_STACK] }, { path: `${stacksTab}&stack=api` });
    const tabs = within(await screen.findByRole('tablist', { name: 'Stack sections' })).getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(['Containers', 'Compose file', 'Logs']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('button', { name: 'web' })).toBeTruthy();
  });
});

describe('New stack editor', () => {
  it('starts from the editable starter file, not a placeholder', async () => {
    await renderPage({ stacks: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'New stack' }));
    const area = (await screen.findByLabelText('Compose file (YAML)')) as HTMLTextAreaElement;
    expect(area.value).toBe(starterCompose());
    expect(area.value).toContain('nginx:alpine');
    expect(area.hasAttribute('placeholder')).toBe(false);
    // it is ordinary content: the name makes it saveable at once, and it can be changed
    fireEvent.change(screen.getByLabelText('Stack name'), { target: { value: 'site' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Stack logs', () => {
  const lines = [
    { container: 'web', service: 'web', stream: 'stdout' as const, time: '2026-12-04T10:00:01.100Z', text: 'listening on :80' },
    { container: 'db', service: 'db', stream: 'stderr' as const, time: '2026-12-04T10:00:02.200Z', text: 'ready to accept connections' },
    { container: 'web', service: 'web', stream: 'stdout' as const, time: '2026-12-04T10:00:03.300Z', text: 'GET / 200' },
  ];

  it('fetches the merged logs with the default tail and prefixes each line with its container', async () => {
    const docker = await renderPage({ stackLogs: lines }, { path: `${stacksTab}&stack=shop` });
    fireEvent.click(await screen.findByRole('tab', { name: 'Logs' }));
    const log = await screen.findByLabelText('Logs', { selector: 'pre' });
    await waitFor(() => expect(log.textContent).toContain('GET / 200'));
    expect(docker.calls.to('GET', '/stacks/shop/logs')[0].path).toContain('tail=100');
    const prefixes = Array.from(log.querySelectorAll<HTMLElement>('[data-container]'));
    expect(prefixes.map(p => p.textContent)).toEqual(['web', 'db', 'web']);
    // a stable colour per container, different between containers
    expect(prefixes[0].style.color).toBe(prefixes[2].style.color);
    expect(prefixes[0].style.color).not.toBe(prefixes[1].style.color);
    expect(prefixes[0].style.color).toBe(containerColor('web'));
    // stderr is distinguishable
    const rows = Array.from(log.querySelectorAll<HTMLElement>('[data-stream]'));
    expect(rows.map(r => r.dataset.stream)).toEqual(['stdout', 'stderr', 'stdout']);
    expect(rows[1].className).toContain('text-warning');
    expect(rows[0].className).not.toContain('text-warning');
  });

  it('reloads with another tail', async () => {
    const docker = await renderPage({ stackLogs: lines }, { path: `${stacksTab}&stack=shop` });
    fireEvent.click(await screen.findByRole('tab', { name: 'Logs' }));
    await screen.findByLabelText('Logs', { selector: 'pre' });
    fireEvent.click(screen.getByRole('switch', { name: 'Follow' })); // pause
    fireEvent.click(screen.getByRole('combobox', { name: 'Lines' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Last 500 lines' }));
    await waitFor(() => expect(docker.calls.to('GET', '/stacks/shop/logs').some(c => c.path.includes('tail=500'))).toBe(true));
  });

  it('gives the same container the same colour every time', () => {
    expect(containerColor('web')).toBe(containerColor('web'));
    expect(new Set(['web', 'db', 'cache', 'worker', 'proxy', 'mail', 'queue', 'search'].map(containerColor)).size).toBeGreaterThan(3);
  });
});
