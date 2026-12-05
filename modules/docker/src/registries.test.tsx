// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];
const SECRET = 's3cret-pass';

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path: '/?tab=registries', ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const row = async () => (await screen.findByText('ghcr.io')).closest('tr') as HTMLElement;
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

describe('Registries tab', () => {
  it('is a tab only with docker:admin, and ?tab=registries falls back to containers without it', async () => {
    await renderPage();
    expect(await screen.findByRole('tab', { name: 'Registries' })).toBeTruthy();
    unmount?.();
    cleanup();
    await renderPage({}, { permissions: ['docker:read', 'docker:manage'] });
    await screen.findByRole('tab', { name: 'Containers' });
    expect(screen.queryByRole('tab', { name: 'Registries' })).toBeNull();
    expect(screen.queryByText('ghcr.io')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Containers' }).getAttribute('aria-selected')).toBe('true');
  });

  it('lists the registries with the user, who added them and the update time', async () => {
    await renderPage();
    const r = await row();
    expect(within(r).getByText('octo')).toBeTruthy();
    expect(within(r).getByText('admin')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add registry' })).toBeTruthy();
  });

  it('shows the empty state with the hint', async () => {
    await renderPage({ registries: [] });
    expect(await screen.findByText('No registries yet. Add one to pull from private registries.')).toBeTruthy();
  });

  it('adds a registry: the password is sent, and shown nowhere afterwards', async () => {
    const docker = await renderPage();
    await row();
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }));
    const dialog = await screen.findByRole('dialog');
    expect(field('Password').type).toBe('password');
    expect(field('Password').autocomplete).toBe('new-password');
    fill('Server', 'quay.io');
    fill('Username', 'bob');
    fill('Password', SECRET);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/registries')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/registries')[0].body).toEqual({ server: 'quay.io', username: 'bob', password: SECRET });
    expect(await screen.findByText('quay.io')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toContain(SECRET);
    expect(fake.state.notices.some(n => n.kind === 'success' && n.message.includes('quay.io'))).toBe(true);
  });

  it('shows the engine refusal in the form and does not add the entry', async () => {
    await renderPage({ registryLoginFails: true });
    await row();
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }));
    const dialog = await screen.findByRole('dialog');
    fill('Server', 'quay.io');
    fill('Username', 'bob');
    fill('Password', SECRET);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test and save' }));
    expect(await within(dialog).findByText(/login to quay\.io failed: unauthorized/)).toBeTruthy();
    expect(screen.queryByText('quay.io', { selector: 'span' })).toBeNull();
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it('shows a duplicate (409)', async () => {
    await renderPage();
    await row();
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }));
    const dialog = await screen.findByRole('dialog');
    fill('Server', 'ghcr.io');
    fill('Username', 'x');
    fill('Password', SECRET);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test and save' }));
    expect(await within(dialog).findByText(/already exists/)).toBeTruthy();
  });

  it('edits without pre-filling the password and omits it when empty', async () => {
    const docker = await renderPage();
    const r = await row();
    fireEvent.click(within(r).getByRole('button', { name: 'Edit ghcr.io' }));
    const dialog = await screen.findByRole('dialog');
    expect(field('Password').value).toBe('');
    expect(field('Password').placeholder).toBe('Leave empty to keep the current password');
    expect(field('Username').value).toBe('octo');
    fill('Username', 'octocat');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/registries/ghcr.io')).toHaveLength(1));
    expect(docker.calls.to('PUT', '/admin/registries/ghcr.io')[0].body).toEqual({ username: 'octocat' });
    expect(await screen.findByText('octocat')).toBeTruthy();
  });

  it('sends a new password on an edit', async () => {
    const docker = await renderPage();
    const r = await row();
    fireEvent.click(within(r).getByRole('button', { name: 'Edit ghcr.io' }));
    const dialog = await screen.findByRole('dialog');
    fill('Password', SECRET);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(docker.calls.to('PUT', '/admin/registries/ghcr.io')).toHaveLength(1));
    expect(docker.calls.to('PUT', '/admin/registries/ghcr.io')[0].body).toEqual({ username: 'octo', password: SECRET });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it('tests a registry: a success toast, and a failure toast with the engine message (ok: false is a 200)', async () => {
    const docker = await renderPage();
    fireEvent.click(within(await row()).getByRole('button', { name: 'Test ghcr.io' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'success' && n.message.includes('ghcr.io'))).toBe(true));
    expect(docker.calls.to('POST', '/admin/registries/ghcr.io/test')).toHaveLength(1);
    unmount?.();
    cleanup();
    await renderPage({ registryTestFails: true });
    fireEvent.click(within(await row()).getByRole('button', { name: 'Test ghcr.io' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message.includes('unauthorized: incorrect username or password'))).toBe(true));
  });

  it('removes after a confirm', async () => {
    const docker = await renderPage();
    const r = await row();
    fireEvent.click(within(r).getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove registry ghcr.io?' });
    expect(docker.calls.to('DELETE', '/admin/registries/ghcr.io')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/registries/ghcr.io')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('octo')).toBeNull());
  });

  it('is a plain list in read-only mode', async () => {
    await renderPage({ readOnly: true });
    const r = await row();
    expect(screen.queryByRole('button', { name: 'Add registry' })).toBeNull();
    expect(within(r).queryByRole('button')).toBeNull();
  });
});
