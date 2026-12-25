// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension, chooseOption } from '@qodalis/console-kit/testing';
import extension from './index';
import { OLD, WEB, dockerServer, type Options } from './test/fixtures';

/** The forms of the Docker module: Save is disabled while the form is invalid (with the reason), enabled when valid. */
const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, path = '/') {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (scope: HTMLElement | typeof screen, name: string | RegExp) => scope.getByRole('button', { name }) as HTMLButtonElement;
const reasonOf = (b: HTMLElement) => b.getAttribute('title');

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

describe('Create volume', () => {
  it('is disabled until the name is filled in, and says why', async () => {
    const docker = await renderPage({}, '/?tab=volumes');
    fireEvent.click(await screen.findByRole('button', { name: 'Create volume' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create volume' });
    const create = button(within(dialog), 'Create');
    expect(create.disabled).toBe(true);
    expect(reasonOf(create)).toBe('Fill in: Name');
    change(within(dialog).getByLabelText('Name'), '   ');
    expect(create.disabled).toBe(true);
    change(within(dialog).getByLabelText('Name'), 'cache');
    change(within(dialog).getByLabelText('Driver'), 'local');
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/volumes')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/volumes')[0].body).toEqual({ name: 'cache', driver: 'local' });
  });

  it('shows the error under the name once it was left blank', async () => {
    await renderPage({}, '/?tab=volumes');
    fireEvent.click(await screen.findByRole('button', { name: 'Create volume' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create volume' });
    fireEvent.blur(within(dialog).getByLabelText('Name'));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
  });
});

describe('Create network', () => {
  it('is disabled until the name is filled in; the payload is unchanged', async () => {
    const docker = await renderPage({}, '/?tab=networks');
    fireEvent.click(await screen.findByRole('button', { name: 'Create network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create network' });
    const create = button(within(dialog), 'Create');
    expect(create.disabled).toBe(true);
    expect(reasonOf(create)).toBe('Fill in: Name');
    change(within(dialog).getByLabelText('Name'), 'edge');
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/networks')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/networks')[0].body).toEqual({ name: 'edge' });
  });
});

describe('Connect container to a network', () => {
  it('is disabled until a container is chosen', async () => {
    const docker = await renderPage({}, '/?tab=networks');
    fireEvent.click(await screen.findByRole('button', { name: /^Details of shop_default/ }));
    const panel = (await screen.findByRole('region', { name: /shop_default/ })) as HTMLElement;
    await within(panel).findByText('172.20.0.2');
    const select = within(panel).getByRole('combobox', { name: 'Container' });
    await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
    const connect = button(within(panel), 'Connect');
    expect(connect.disabled).toBe(true);
    expect(reasonOf(connect)).toBe('Fill in: Container');
    await chooseOption('Container', 'old');
    expect(connect.disabled).toBe(false);
    fireEvent.click(connect);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/networks/n2/connect')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/networks/n2/connect')[0].body).toEqual({ container: OLD.id });
  });
});

describe('Pull image', () => {
  it('is disabled while the reference is blank', async () => {
    const docker = await renderPage({}, '/?tab=images');
    await screen.findByText('nginx:latest');
    const input = screen.getByRole('textbox', { name: 'Image to pull' });
    const pull = button(screen, 'Pull');
    expect(pull.disabled).toBe(true);
    change(input, '  ');
    expect(pull.disabled).toBe(true);
    change(input, ' redis:7 ');
    expect(pull.disabled).toBe(false);
    fireEvent.click(pull);
    await waitFor(() => expect(docker.calls.to('POST', '/images/pull')).toHaveLength(1));
    expect(docker.calls.to('POST', '/images/pull')[0].body).toEqual({ image: 'redis:7' });
  });
});

describe('Run command', () => {
  it('is disabled while the command is blank', async () => {
    const docker = await renderPage({}, '/?tab=containers');
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Run command' }));
    const run = button(screen, 'Run');
    expect(run.disabled).toBe(true);
    expect(reasonOf(run)).toBe('Fill in: Command');
    change(screen.getByRole('textbox', { name: 'Command' }), 'ls -la');
    change(screen.getByRole('textbox', { name: 'User' }), 'root');
    expect(run.disabled).toBe(false);
    fireEvent.click(run);
    expect(await screen.findByLabelText('stdout')).toBeTruthy();
    expect(docker.calls.to('POST', '/exec/' + WEB.id)[0].body).toEqual({ command: ['ls', '-la'], user: 'root' });
  });
});

describe('Registry dialog', () => {
  const open = async () => {
    const docker = await renderPage({}, '/?tab=registries');
    await screen.findByText('ghcr.io');
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }));
    return { docker, dialog: await screen.findByRole('dialog') };
  };

  it('needs server, username and password to add', async () => {
    const { docker, dialog } = await open();
    const save = button(within(dialog), 'Test and save');
    expect(save.disabled).toBe(true);
    expect(reasonOf(save)).toBe('Fill in: Server, Username, Password');
    change(within(dialog).getByLabelText('Server'), 'quay.io');
    change(within(dialog).getByLabelText('Username'), 'bob');
    expect(save.disabled).toBe(true);
    expect(reasonOf(save)).toBe('Fill in: Password');
    change(within(dialog).getByLabelText('Password'), 'pw');
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/registries')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/registries')[0].body).toEqual({ server: 'quay.io', username: 'bob', password: 'pw' });
  });

  it('an edit needs only the username (a blank password keeps the current one)', async () => {
    await renderPage({}, '/?tab=registries');
    const row = (await screen.findByText('ghcr.io')).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Edit ghcr.io' }));
    const dialog = await screen.findByRole('dialog');
    const save = button(within(dialog), 'Test and save');
    expect(save.disabled).toBe(false);
    change(within(dialog).getByLabelText('Username'), ' ');
    expect(save.disabled).toBe(true);
    expect(reasonOf(save)).toBe('Fill in: Username');
  });

  it('a refusal that is not about a field is shown as a banner in the dialog', async () => {
    unmount?.();
    cleanup();
    await renderPage({ registryLoginFails: true }, '/?tab=registries');
    await screen.findByText('ghcr.io');
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }));
    const dialog = await screen.findByRole('dialog');
    change(within(dialog).getByLabelText('Server'), 'quay.io');
    change(within(dialog).getByLabelText('Username'), 'bob');
    change(within(dialog).getByLabelText('Password'), 'pw');
    fireEvent.click(button(within(dialog), 'Test and save'));
    expect(await within(dialog).findByText(/login to quay\.io failed: unauthorized/)).toBeTruthy();
    expect(button(within(dialog), 'Test and save').disabled).toBe(false);
  });
});

describe('Compose editor', () => {
  it('both buttons are disabled while the name or the file is invalid, and name the field', async () => {
    const docker = await renderPage({}, '/?tab=stacks');
    fireEvent.click(await screen.findByRole('button', { name: 'New stack' }));
    const dialog = await screen.findByRole('dialog', { name: 'New stack' });
    const save = button(within(dialog), 'Save');
    const deploy = button(within(dialog), 'Save and deploy');
    expect(save.disabled).toBe(true);
    expect(reasonOf(save)).toBe('Fill in: Stack name');
    change(within(dialog).getByLabelText('Stack name'), 'blog2');
    expect(save.disabled).toBe(false);
    change(within(dialog).getByLabelText('Compose file (YAML)'), '   ');
    expect(save.disabled).toBe(true);
    expect(deploy.disabled).toBe(true);
    expect(reasonOf(deploy)).toBe('Fill in: Compose file (YAML)');
    change(within(dialog).getByLabelText('Compose file (YAML)'), 'services: {}');
    fireEvent.click(deploy);
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/stacks/blog2/compose')).toHaveLength(1));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/stacks/blog2/up')).toHaveLength(1));
  });
});

describe('Container form', () => {
  it('Create is disabled until an image is given, and the reason names it', async () => {
    const docker = await renderPage({}, '/?form=new');
    const image = await screen.findByRole('combobox', { name: 'Image' });
    const create = button(screen, 'Create container');
    expect(create.disabled).toBe(true);
    expect(reasonOf(create)).toBe('Fill in: Image');
    // the message under the field waits for the person to leave it
    expect(screen.queryByText(/image is required/i)).toBeNull();
    change(image, 'nginx:alpine');
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(docker.calls.to('POST', '/admin/containers')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/containers')[0].body).toMatchObject({ spec: { image: 'nginx:alpine' }, start: true, pull: 'missing' });
  });

  it('a port out of range disables Create (the rule of validateSpec) and is shown in the section', async () => {
    await renderPage({}, '/?form=new');
    change(await screen.findByRole('combobox', { name: 'Image' }), 'nginx');
    fireEvent.click(screen.getByRole('button', { name: 'Add port' }));
    change(screen.getByRole('textbox', { name: /^Container port 1/ }), '70000');
    const create = button(screen, 'Create container');
    expect(create.disabled).toBe(true);
    expect(reasonOf(create)).toBe('Fix: Ports');
    expect(within(screen.getByRole('region', { name: 'Ports' })).getByRole('list')).toBeTruthy();
    change(screen.getByRole('textbox', { name: /^Container port 1/ }), '80');
    expect(create.disabled).toBe(false);
  });

  it('a relative working directory disables Create and the error is under the field', async () => {
    await renderPage({}, '/?form=new');
    change(await screen.findByRole('combobox', { name: 'Image' }), 'nginx');
    change(screen.getByRole('textbox', { name: /Working directory/ }), 'app');
    expect(button(screen, 'Create container').disabled).toBe(true);
    expect(reasonOf(button(screen, 'Create container'))).toBe('Fix: Working directory');
  });

  it('the JSON view disables Create for invalid JSON and for a spec without an image', async () => {
    await renderPage({}, '/?form=new');
    await screen.findByRole('combobox', { name: 'Image' });
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    const area = screen.getByLabelText('Container spec (JSON)') as HTMLTextAreaElement;
    const create = button(screen, 'Create container');
    expect(create.disabled).toBe(true);
    change(area, '{ nope');
    expect(create.disabled).toBe(true);
    change(area, '{"image":"redis"}');
    expect(create.disabled).toBe(false);
    change(area, '{"image":"redis","workdir":"x"}');
    expect(create.disabled).toBe(true);
  });

  it('shows a refusal of the server that is not about a field as a banner and keeps the form', async () => {
    await renderPage({ override: { 'POST /admin/containers': () => json({ error: 'name already in use' }, 409) } }, '/?form=new');
    change(await screen.findByRole('combobox', { name: 'Image' }), 'nginx');
    fireEvent.click(button(screen, 'Create container'));
    expect(await screen.findByText('name already in use')).toBeTruthy();
    expect(button(screen, 'Create container').disabled).toBe(false);
  });

  it('shows a refusal that names a field under the form', async () => {
    await renderPage({ override: { 'POST /admin/containers': () => json({ error: 'port 80 is taken', field: 'ports[0].public' }, 400) } }, '/?form=new');
    change(await screen.findByRole('combobox', { name: 'Image' }), 'nginx');
    fireEvent.click(button(screen, 'Create container'));
    expect(await screen.findByText('port 80 is taken')).toBeTruthy();
  });
});

describe('A server refusal naming a field shows under the field', () => {
  const refuse = (field: string) => () => json({ error: `bad ${field}`, field }, 400);

  it('volume name', async () => {
    await renderPage({ override: { 'POST /admin/volumes': refuse('name') } }, '/?tab=volumes');
    fireEvent.click(await screen.findByRole('button', { name: 'Create volume' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create volume' });
    change(within(dialog).getByLabelText('Name'), 'cache');
    fireEvent.click(button(within(dialog), 'Create'));
    const name = within(dialog).getByLabelText('Name');
    await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
    expect(within(dialog).getByText('bad name')).toBeTruthy();
  });

  it('network name', async () => {
    await renderPage({ override: { 'POST /admin/networks': refuse('name') } }, '/?tab=networks');
    fireEvent.click(await screen.findByRole('button', { name: 'Create network' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create network' });
    change(within(dialog).getByLabelText('Name'), 'edge');
    fireEvent.click(button(within(dialog), 'Create'));
    expect(await within(dialog).findByText('bad name')).toBeTruthy();
    expect(within(dialog).getByLabelText('Name').getAttribute('aria-invalid')).toBe('true');
  });

  it('pulled image', async () => {
    await renderPage({ override: { 'POST /images/pull': refuse('image') } }, '/?tab=images');
    await screen.findByText('nginx:latest');
    change(screen.getByRole('textbox', { name: 'Image to pull' }), 'redis:7');
    fireEvent.click(button(screen, 'Pull'));
    expect(await screen.findByText('bad image')).toBeTruthy();
  });
});
