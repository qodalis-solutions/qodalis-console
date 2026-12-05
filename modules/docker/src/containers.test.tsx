// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { COMPOSE, OLD, WEB, containerOp, dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

// An input with a suggestion list is a combobox to the accessibility tree
const field = (name: string | RegExp) => (screen.queryByRole('textbox', { name }) ?? screen.getByRole('combobox', { name })) as HTMLInputElement;
const type = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('who sees the container actions', () => {
  it('shows "New container" with docker:admin', async () => {
    await renderPage();
    expect(await screen.findByRole('button', { name: 'New container' })).toBeTruthy();
  });

  it('hides it without docker:admin and in read-only mode', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:manage', 'docker:exec'] });
    await screen.findByText('web');
    expect(screen.queryByRole('button', { name: 'New container' })).toBeNull();
    unmount?.();
    cleanup();
    await renderPage({ readOnly: true });
    await screen.findByText('web');
    expect(screen.queryByRole('button', { name: 'New container' })).toBeNull();
  });

  it('does not open the form from the address without docker:admin', async () => {
    await renderPage({}, { permissions: ['docker:read'], path: '/?form=new' });
    expect(await screen.findByText('web')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Image' })).toBeNull();
  });

  it('adds Edit and Duplicate to a container the server says is editable', async () => {
    await renderPage({}, { path: '/?container=old' });
    expect(await screen.findByRole('button', { name: 'Edit old' })).toHaveProperty('disabled', false);
    expect(screen.getByRole('button', { name: 'Duplicate old' })).toBeTruthy();
  });

  it('offers "Edit stack" instead of Edit when the container belongs to a managed stack, and still offers Duplicate', async () => {
    await renderPage({}, { path: '/?container=web' });
    expect(await screen.findByRole('button', { name: 'Edit stack shop' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit web/ })).toBeNull();
    expect(screen.queryByText(/Edit is not available/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Duplicate web' })).toBeTruthy();
  });

  it('disables Edit with the reason when the container is not editable and its stack is not managed', async () => {
    await renderPage({ specs: { web: { stackEditable: false } } }, { path: '/?container=web' });
    const edit = await screen.findByRole('button', { name: /^Edit web/ });
    expect(edit).toHaveProperty('disabled', true);
    expect(edit.getAttribute('aria-label')).toContain("belongs to stack shop; change the stack's compose file");
    expect(screen.getByText(/Edit is not available: container web belongs to stack shop/)).toBeTruthy();
  });

  it('shows the protected reason and no Edit without docker:admin', async () => {
    await renderPage({ containers: [WEB, { ...OLD, name: 'keeper', protected: true }] }, { path: '/?container=keeper' });
    expect((await screen.findByRole('button', { name: /^Edit keeper/ })).getAttribute('aria-label')).toContain('container keeper is protected');
    unmount?.();
    cleanup();
    const docker = await renderPage({}, { permissions: ['docker:read', 'docker:manage'], path: '/?container=old' });
    await screen.findByRole('tab', { name: 'Logs' });
    expect(screen.queryByRole('button', { name: /^(Edit|Duplicate)/ })).toBeNull();
    expect(docker.calls.to('GET', '/admin/containers/old/spec')).toHaveLength(0);
  });

  it('shows neither when the server has no spec route (older server)', async () => {
    await renderPage({ override: { 'GET /admin/containers/old/spec': () => json({ error: 'no route' }, 404) } }, { path: '/?container=old' });
    await screen.findByRole('tab', { name: 'Logs' });
    expect(screen.queryByRole('button', { name: /^(Edit|Duplicate)/ })).toBeNull();
  });
});

describe('the form sections', () => {
  it('shows every section, and says Security is off without allowPrivileged', async () => {
    await renderPage({}, { path: '/?form=new' });
    await screen.findByRole('combobox', { name: 'Image' });
    for (const name of ['General', 'Ports', 'Environment', 'Volumes', 'Network', 'Restart and resources', 'Health check', 'Advanced', 'Security']) {
      expect(screen.getByRole('region', { name })).toBeTruthy();
    }
    const security = screen.getByRole('region', { name: 'Security' });
    expect(within(security).getByText(/are off on this server/)).toBeTruthy();
    expect(within(security).queryByRole('switch', { name: 'Privileged' })).toBeNull();
  });

  it('shows the Security settings with allowPrivileged', async () => {
    await renderPage({ compose: { ...COMPOSE, allowPrivileged: true } }, { path: '/?form=new' });
    const security = await screen.findByRole('region', { name: 'Security' });
    await waitFor(() => expect(within(security).getByRole('switch', { name: 'Privileged' })).toBeTruthy());
    expect(within(security).getByRole('textbox', { name: 'Add capabilities' })).toBeTruthy();
    expect(within(security).queryByText(/are off on this server/)).toBeNull();
  });

  it('says what bind mounts are allowed', async () => {
    await renderPage({ compose: { ...COMPOSE, bindMounts: ['/srv', '/data'] } }, { path: '/?form=new' });
    expect(await screen.findByText('Bind mounts are allowed under: /srv, /data')).toBeTruthy();
    unmount?.();
    cleanup();
    await renderPage({ compose: { ...COMPOSE, bindMounts: [] } }, { path: '/?form=new' });
    expect(await screen.findByText(/Bind mounts are off on this server/)).toBeTruthy();
  });

  it('suggests volume names and networks from the lists', async () => {
    await renderPage({}, { path: '/?form=new' });
    await screen.findByRole('combobox', { name: 'Image' });
    fireEvent.click(screen.getByRole('button', { name: 'Add mount' }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach network' }));
    await waitFor(() => expect(document.querySelector('#docker-list-volumes option[value="pgdata"]')).toBeTruthy());
    expect(document.querySelector('#docker-list-networks option[value="shop_default"]')).toBeTruthy();
    expect(document.querySelector('#docker-list-images option[value="nginx:latest"]')).toBeTruthy();
    expect(field(/^Source 1/).getAttribute('list')).toBe('docker-list-volumes');
    expect(field(/^Network 1/).getAttribute('list')).toBe('docker-list-networks');
  });

  it('shows the tmpfs size only for tmpfs and no source for it', async () => {
    await renderPage({}, { path: '/?form=new' });
    fireEvent.click(await screen.findByRole('button', { name: 'Add mount' }));
    expect(screen.queryByRole('textbox', { name: /^Size 1/ })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Mount type 1' }), { target: { value: 'tmpfs' } });
    expect(screen.getByRole('textbox', { name: /^Size 1/ })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /^Source 1/ })).toBeNull();
  });

  it('shows retries only with on-failure, and the health check fields only when custom', async () => {
    await renderPage({}, { path: '/?form=new' });
    await screen.findByRole('combobox', { name: 'Image' });
    expect(screen.queryByRole('textbox', { name: 'Maximum retries' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Restart policy' }), { target: { value: 'on-failure' } });
    expect(screen.getByRole('textbox', { name: 'Maximum retries' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Check' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Health check' }), { target: { value: 'custom' } });
    expect(screen.getByRole('textbox', { name: 'Check' })).toBeTruthy();
  });

  it('hides the platform on an edit', async () => {
    await renderPage({}, { path: '/?container=old&form=edit' });
    await screen.findByDisplayValue('nginx:latest');
    expect(screen.queryByRole('textbox', { name: 'Platform' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Start after creating' })).toBeNull();
  });
});

describe('creating', () => {
  it('opens from the button, validates, posts the spec and follows the operation to the new container', async () => {
    const docker = await renderPage({ containers: [WEB, OLD] });
    fireEvent.click(await screen.findByRole('button', { name: 'New container' }));
    const create = await screen.findByRole('button', { name: 'Create container' });
    expect(fake.state.path).toContain('form=new');

    type('Image', 'nginx:alpine');
    type('Name', 'web2');
    type('Command', `sh -c "sleep 1d"`);
    fireEvent.click(screen.getByRole('button', { name: 'Add port' }));
    type(/^Host port 1/, '8081');
    type(/^Container port 1/, '80');
    fireEvent.click(screen.getByRole('button', { name: 'Add variable' }));
    type(/^Variable name 1/, 'MODE');
    type(/^Value 1/, 'prod');
    type('Memory limit', '512m');
    fireEvent.click(create);

    await waitFor(() => expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/containers')[0].body).toEqual({
      spec: {
        image: 'nginx:alpine', name: 'web2', command: ['sh', '-c', 'sleep 1d'], env: ['MODE=prod'], ports: [{ private: 80, public: 8081 }],
        restartPolicy: 'no', memoryBytes: 536870912,
      },
      start: true,
      pull: 'missing',
    });
    expect(await screen.findByText('Create web2')).toBeTruthy();
    expect(screen.getByText('creating web2')).toBeTruthy();

    fake.emit({ type: 'docker:operation', data: containerOp({ message: 'starting web2' }) });
    expect(await screen.findByText('starting web2')).toBeTruthy();
    fake.emit({ type: 'docker:operation', data: containerOp({ state: 'done', message: 'started', result: { container: OLD } }) });
    await waitFor(() => expect(fake.state.path).toContain('container='));
    expect(fake.state.path).not.toContain('form=');
    expect(await screen.findByRole('tab', { name: 'Logs' })).toBeTruthy();
  });

  it('sends the pull policy and "start after creating" off', async () => {
    const docker = await renderPage({}, { path: '/?form=new' });
    type('Image', 'redis');
    fireEvent.change(screen.getByRole('combobox', { name: 'Pull the image' }), { target: { value: 'always' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Start after creating' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/containers')[0].body).toMatchObject({ start: false, pull: 'always', spec: { image: 'redis' } });
  });

  it('refuses early what the limits refuse, and nothing is sent', async () => {
    const docker = await renderPage({}, { path: '/?form=new' });
    const create = await screen.findByRole('button', { name: 'Create container' });
    expect(create).toHaveProperty('disabled', true);
    expect(screen.queryByText('The image is required')).toBeNull();
    fireEvent.blur(field('Image'));
    expect(await screen.findByText('The image is required')).toBeTruthy();
    type('Image', 'nginx');
    expect(create).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: 'Add port' }));
    type(/^Container port 1/, '99999');
    expect(await screen.findByText('Row 1: The container port must be 1-65535')).toBeTruthy();
    expect(create).toHaveProperty('disabled', true);
    expect(screen.getByText('1 to fix before saving')).toBeTruthy();
    fireEvent.click(create);
    type(/^Container port 1/, '80');
    type('Memory limit', '5x');
    expect(await screen.findByText(/Not a valid size/)).toBeTruthy();
    type('Memory limit', '1m');
    expect(await screen.findByText('Memory must be 0 (no limit) or at least 6 MB')).toBeTruthy();
    expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(0);
  });

  it('refuses a bind mount outside the allowed folders', async () => {
    await renderPage({}, { path: '/?form=new' });
    type('Image', 'nginx');
    fireEvent.click(await screen.findByRole('button', { name: 'Add mount' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Mount type 1' }), { target: { value: 'bind' } });
    type(/^Source 1/, '/etc');
    type(/^Destination 1/, '/host');
    expect(await screen.findByText('Row 1: Bind mount /etc is outside the allowed folders')).toBeTruthy();
    type(/^Source 1/, '/srv/www');
    await waitFor(() => expect(screen.queryByText(/outside the allowed folders/)).toBeNull());
  });

  it('refuses a host-power setting typed into the network mode without allowPrivileged', async () => {
    await renderPage({}, { path: '/?form=new' });
    type('Image', 'nginx');
    type('Network mode', 'host');
    expect(await screen.findByText('networkMode needs the allowPrivileged setting')).toBeTruthy();
  });

  it('shows the server’s refusal on the form and keeps what was typed', async () => {
    const docker = await renderPage({ override: { 'POST /admin/containers': () => json({ error: 'a container named web already exists' }, 409) } }, { path: '/?form=new' });
    type('Image', 'nginx');
    type('Name', 'web');
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    expect(await screen.findByText('a container named web already exists')).toBeTruthy();
    expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1);
    expect(field('Name').value).toBe('web');
    expect(screen.getByRole('button', { name: 'Create container' })).toHaveProperty('disabled', false);
  });

  it('shows a failed operation on the form, with a way to open the container that was created', async () => {
    const docker = await renderPage({ containers: [WEB, OLD] }, { path: '/?form=new' });
    type('Image', 'nginx');
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    await screen.findByText('Create web2');
    fake.emit({ type: 'docker:operation', data: containerOp({ state: 'failed', error: 'port is already allocated', result: { container: OLD } }) });
    expect(await screen.findByText('port is already allocated')).toBeTruthy();
    expect(field('Image').value).toBe('nginx');
    fireEvent.click(screen.getByRole('button', { name: 'Open old' }));
    await waitFor(() => expect(fake.state.path).toContain('container='));
    expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1);
  });

  it('polls the operation when no event arrives', async () => {
    const docker = await renderPage({ operationById: () => containerOp({ state: 'failed', error: 'no space left on device' }) }, { path: '/?form=new' });
    type('Image', 'nginx');
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    await screen.findByText('Create web2');
    expect(await screen.findByText('no space left on device', {}, { timeout: 4000 })).toBeTruthy();
    expect(docker.calls.to('GET', '/operations/cop1').length).toBeGreaterThan(0);
  });
});

describe('editing and duplicating', () => {
  it('fills the form from the spec, keeps the masked value and sends only the change as the whole spec', async () => {
    const docker = await renderPage({ containers: [WEB, OLD] }, { path: '/?container=old&form=edit' });
    expect(await screen.findByDisplayValue('nginx:latest')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Edit old' })).toBeTruthy();
    expect(field('Name').value).toBe('old');
    expect(field('Memory limit').value).toBe('512m');
    expect(field(/^Value 2/).placeholder).toContain('kept unless you type a new value');
    expect(field(/^Value 2/).value).toBe('');
    expect(field(/^Source 1/).value).toBe('pgdata');
    expect(screen.getByDisplayValue('/usr/share/nginx/html')).toBeTruthy();
    expect(field('Interval').value).toBe('30s');
    expect(screen.getByText(/saving recreates the container/)).toBeTruthy();

    type('Memory limit', '1g');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/containers/old')).toHaveLength(1));
    const body = docker.calls.to('PUT', '/admin/containers/old')[0].body as { spec: Record<string, unknown>; pull: string };
    expect(body.pull).toBe('missing');
    expect(body.spec).toMatchObject({ name: 'old', image: 'nginx:latest', env: ['MODE=prod', 'DB_PASSWORD=••••••'], memoryBytes: 1073741824, restartPolicy: 'unless-stopped' });
    expect(body.spec.healthcheck).toEqual({ test: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'], intervalSeconds: 30, timeoutSeconds: 5, retries: 3 });
    expect(await screen.findByText('Update old')).toBeTruthy();
  });

  it('sends a new value for a masked variable once typed', async () => {
    const docker = await renderPage({}, { path: '/?container=old&form=edit' });
    await screen.findByDisplayValue('nginx:latest');
    type(/^Value 2/, 'new-secret');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/containers/old')).toHaveLength(1));
    expect((docker.calls.to('PUT', '/admin/containers/old')[0].body as { spec: { env: string[] } }).spec.env).toEqual(['MODE=prod', 'DB_PASSWORD=new-secret']);
  });

  it('keeps what the container already has without allowPrivileged (an existing privileged container)', async () => {
    const docker = await renderPage({}, { path: '/?container=old&form=edit' });
    await screen.findByDisplayValue('nginx:latest');
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toHaveProperty('disabled', false);
    fireEvent.click(save);
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/containers/old')).toHaveLength(1));
    expect((docker.calls.to('PUT', '/admin/containers/old')[0].body as { spec: { privileged: boolean } }).spec.privileged).toBe(true);
  });

  it('sends "no limit" when an edit empties a limit', async () => {
    const docker = await renderPage({}, { path: '/?container=old&form=edit' });
    await screen.findByDisplayValue('nginx:latest');
    type('Memory limit', '');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/containers/old')).toHaveLength(1));
    expect((docker.calls.to('PUT', '/admin/containers/old')[0].body as { spec: { memoryBytes: number } }).spec.memoryBytes).toBe(0);
  });

  it('does not open the editor for a container the server says is not editable', async () => {
    await renderPage({}, { path: '/?container=web&form=edit' });
    expect(await screen.findByText(/belongs to stack shop; change the stack's compose file/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('duplicates: no name, a create, and the hidden values asked for again', async () => {
    const docker = await renderPage({ containers: [WEB, OLD] }, { path: '/?container=web&form=duplicate' });
    expect(await screen.findByDisplayValue('nginx:latest')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Duplicate web' })).toBeTruthy();
    expect(field('Name').value).toBe('');
    expect(screen.getByRole('switch', { name: 'Start after creating' })).toBeTruthy();
    const create = screen.getByRole('button', { name: 'Create container' });
    expect(create).toHaveProperty('disabled', true);
    expect(screen.getByText('Row 2: DB_PASSWORD: enter a value (the original’s is hidden)')).toBeTruthy();
    type(/^Value 2/, 'pw');
    type('Name', 'web-copy');
    await waitFor(() => expect(create).toHaveProperty('disabled', false));
    fireEvent.click(create);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/containers')[0].body).toMatchObject({ start: true, spec: { name: 'web-copy', env: ['MODE=prod', 'DB_PASSWORD=pw'] } });
    expect(docker.calls.to('PUT', '/admin/containers/web')).toHaveLength(0);
  });

  it('opens Edit and Duplicate from the detail view', async () => {
    await renderPage({}, { path: '/?container=old' });
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicate old' }));
    expect(await screen.findByRole('heading', { name: 'Duplicate old' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit old' }));
    expect(await screen.findByRole('heading', { name: 'Edit old' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(await screen.findByRole('tab', { name: 'Logs' })).toBeTruthy();
  });
});

describe('the JSON view', () => {
  it('shows the spec as JSON, and edits made there come back into the form', async () => {
    await renderPage({}, { path: '/?form=new' });
    type('Image', 'nginx');
    type('Memory limit', '256m');
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    const area = (await screen.findByRole('textbox', { name: 'Container spec (JSON)' })) as HTMLTextAreaElement;
    expect(JSON.parse(area.value)).toEqual({ image: 'nginx', restartPolicy: 'no', memoryBytes: 268435456 });
    fireEvent.change(area, { target: { value: JSON.stringify({ image: 'redis:7', env: ['A=1'], ports: [{ private: 6379, public: 6379 }] }) } });
    fireEvent.click(screen.getByRole('button', { name: 'Form' }));
    expect(await screen.findByDisplayValue('redis:7')).toBeTruthy();
    expect(field(/^Variable name 1/).value).toBe('A');
    expect(field(/^Container port 1/).value).toBe('6379');
    expect(field('Memory limit').value).toBe('');
  });

  it('saves the JSON as written, with the limits checked', async () => {
    const docker = await renderPage({}, { path: '/?form=new' });
    type('Image', 'nginx');
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    const area = await screen.findByRole('textbox', { name: 'Container spec (JSON)' });
    fireEvent.change(area, { target: { value: '{ "image": "nginx", "ports": [{ "private": 0 }] }' } });
    expect(await screen.findByText('Row 1: The container port must be 1-65535')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create container' })).toHaveProperty('disabled', true);
    fireEvent.change(area, { target: { value: '{ "image": "nginx", "surprise": true }' } });
    expect(await screen.findByText('Unknown field: surprise')).toBeTruthy();
    fireEvent.change(area, { target: { value: '{ "image": "nginx", "labels": { "a": "b" } }' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create container' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/containers')[0].body).toEqual({ spec: { image: 'nginx', labels: { a: 'b' } }, start: true, pull: 'missing' });
  });

  it('stays in JSON and says why when the text is not valid JSON', async () => {
    await renderPage({}, { path: '/?form=new' });
    fireEvent.click(await screen.findByRole('button', { name: 'JSON' }));
    const area = await screen.findByRole('textbox', { name: 'Container spec (JSON)' });
    fireEvent.change(area, { target: { value: '{ nope' } });
    expect(await screen.findByText(/Invalid JSON/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Form' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Container spec (JSON)' })).toBeTruthy();
  });
});
