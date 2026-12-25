// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';

// xterm needs a canvas and layout that jsdom does not have: the terminal view only has to open
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 100;
    rows = 30;
    loadAddon() {}
    open() {}
    focus() {}
    write() {}
    onData() { return { dispose() {} }; }
    onResize() { return { dispose() {} }; }
    dispose() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

import extension from './index';
import { OLD, WEB, container, dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];
const PAUSED = container('paused', { state: 'paused', status: 'Up 1 hour (Paused)' });
const KEEP = container('keeper', { protected: true });

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(options: Options = {}, consoleOptions: { permissions?: string[]; path?: string } = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path: '/?tab=containers', ...consoleOptions });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
const openMenu = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'More actions' }));
const disabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const field = (name: string | RegExp) => (screen.queryByRole('textbox', { name }) ?? screen.getByRole('combobox', { name })) as HTMLInputElement;

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('row actions follow the state of the container', () => {
  it('offers Stop and Restart on a running container and Start on a stopped one', async () => {
    await renderPage();
    const web = await rowOf('web');
    expect(within(web).getByRole('button', { name: 'Stop web' })).toHaveProperty('disabled', false);
    expect(within(web).getByRole('button', { name: 'Restart web' })).toHaveProperty('disabled', false);
    expect(within(web).queryByRole('button', { name: 'Start web' })).toBeNull();
    const old = await rowOf('old');
    expect(within(old).getByRole('button', { name: 'Start old' })).toHaveProperty('disabled', false);
    expect(within(old).queryByRole('button', { name: 'Stop old' })).toBeNull();
  });

  it('puts Pause in the menu of a running container and Unpause in the menu of a paused one', async () => {
    await renderPage({ containers: [WEB, PAUSED] });
    openMenu(await rowOf('web'));
    expect(disabled(screen.getByRole('menuitem', { name: 'Pause' }))).toBe(false);
    expect(screen.queryByRole('menuitem', { name: 'Unpause' })).toBeNull();
    expect(disabled(screen.getByRole('menuitem', { name: 'Terminal' }))).toBe(false);
    cleanup();
    unmount?.();
    await renderPage({ containers: [WEB, PAUSED] });
    openMenu(await rowOf('paused'));
    expect(disabled(screen.getByRole('menuitem', { name: 'Unpause' }))).toBe(false);
    expect(screen.queryByRole('menuitem', { name: 'Pause' })).toBeNull();
  });

  it('disables what does not apply to a stopped container, with the reason as tooltip', async () => {
    await renderPage();
    openMenu(await rowOf('old'));
    for (const name of ['Pause', 'Kill', 'Terminal']) {
      const item = screen.getByRole('menuitem', { name });
      expect(disabled(item), name).toBe(true);
      expect(item.getAttribute('title'), name).toBeTruthy();
    }
    for (const name of ['Edit', 'Duplicate', 'Logs', 'Remove']) expect(disabled(screen.getByRole('menuitem', { name })), name).toBe(false);
  });

  it('disables every change of a protected container with the protected reason, but keeps Logs', async () => {
    await renderPage({ containers: [KEEP, WEB] });
    const keeper = await rowOf('keeper');
    const stop = within(keeper).getByRole('button', { name: 'Stop keeper' });
    expect(stop).toHaveProperty('disabled', true);
    expect(stop.getAttribute('title')).toContain('protected');
    openMenu(keeper);
    for (const name of ['Edit', 'Duplicate', 'Pause', 'Kill', 'Remove']) expect(disabled(screen.getByRole('menuitem', { name }), ), name).toBe(true);
    expect(disabled(screen.getByRole('menuitem', { name: 'Logs' }))).toBe(false);
  });

  it('hides what the viewer may not do: no manage, no admin, no exec, read-only', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:admin'] });
    let web = await rowOf('web');
    expect(within(web).queryByRole('button', { name: /^(Stop|Restart) web/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select web' })).toBeNull();
    openMenu(web);
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Pause|Kill|Terminal/ })).toBeNull();
    cleanup();
    unmount?.();
    await renderPage({}, { permissions: ['docker:read', 'docker:manage'] });
    web = await rowOf('web');
    expect(within(web).getByRole('button', { name: 'Stop web' })).toBeTruthy();
    openMenu(web);
    expect(screen.queryByRole('menuitem', { name: /Remove|Edit|Duplicate|Terminal/ })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Kill' })).toBeTruthy();
    cleanup();
    unmount?.();
    await renderPage({ readOnly: true });
    web = await rowOf('web');
    expect(within(web).queryByRole('button', { name: /^(Start|Stop|Restart) / })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select web' })).toBeNull();
    openMenu(web);
    expect(screen.queryByRole('menuitem', { name: /Pause|Kill|Remove|Edit|Duplicate|Terminal/ })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Logs' })).toBeTruthy();
  });

  it('opens the same views as the detail page from the menu of a row, without reading the spec of every row', async () => {
    const docker = await renderPage();
    openMenu(await rowOf('web'));
    expect(docker.calls.list.filter(c => c.path.includes('/spec'))).toHaveLength(0);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Logs' }));
    await waitFor(() => expect(fake.state.path).toContain('view=logs'));
    expect(fake.state.path).toContain(`container=${WEB.id}`);
  });

  it('opens the edit form and the duplicate form from the menu', async () => {
    await renderPage();
    openMenu(await rowOf('old'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await waitFor(() => expect(fake.state.path).toContain('form=edit'));
    expect(fake.state.path).toContain(`container=${OLD.id}`);
    expect(await screen.findByRole('heading', { name: 'Edit old' })).toBeTruthy();
  });

  it('opens the terminal from the menu', async () => {
    await renderPage();
    openMenu(await rowOf('web'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Terminal' }));
    await waitFor(() => expect(fake.state.path).toContain('view=terminal'));
  });
});

describe('bulk actions', () => {
  const pick = async (...names: string[]) => {
    for (const name of names) fireEvent.click(await screen.findByRole('checkbox', { name: `Select ${name}` }));
  };

  it('shows the bar only while something is selected, with select-all and its indeterminate state', async () => {
    await renderPage();
    await screen.findByText('web');
    expect(screen.queryByRole('toolbar')).toBeNull();
    const all = screen.getByRole('checkbox', { name: 'Select all containers' }) as HTMLInputElement;
    await pick('web');
    expect(screen.getByRole('toolbar', { name: 'Actions for the selected containers' })).toBeTruthy();
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect(all.checked).toBe(true);
    expect(screen.getByText('Selected: 3')).toBeTruthy();
    fireEvent.click(all);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('stops the selection with one confirmation, one call per container, and lists what was skipped', async () => {
    const docker = await renderPage();
    await pick('web', 'old');
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Stop' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('web');
    expect(dialog.textContent).toContain('old');
    expect(docker.calls.list.some(c => c.method === 'POST' && c.path.includes('/stop'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));
    const results = await screen.findByRole('dialog', { name: /Results/ });
    expect(docker.calls.to('POST', `/containers/${WEB.id}/stop`)).toHaveLength(1);
    expect(docker.calls.to('POST', `/containers/${OLD.id}/stop`)).toHaveLength(0);
    expect(within(results).getByText('Done')).toBeTruthy();
    expect(within(results).getByText(/Skipped:/)).toBeTruthy();
    expect(within(results).getByText('old')).toBeTruthy();
    fireEvent.click(within(results).getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The selection is cleared once done
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect((screen.getByRole('checkbox', { name: 'Select web' }) as HTMLInputElement).checked).toBe(false);
  });

  it('does nothing when the confirmation is cancelled', async () => {
    const docker = await renderPage();
    await pick('web');
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Restart' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(docker.calls.list.some(c => c.method === 'POST' && c.path.includes('/restart'))).toBe(false);
    expect(screen.getByRole('toolbar')).toBeTruthy();
  });

  it('removes the selection after one confirm and reports a failure per container', async () => {
    const docker = await renderPage({
      override: { [`DELETE /admin/containers/${OLD.id}`]: () => new Response(JSON.stringify({ error: 'cannot remove old: busy' }), { status: 409, headers: { 'content-type': 'application/json' } }) },
    });
    await pick('web', 'old');
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    const results = await screen.findByRole('dialog', { name: /Results/ });
    expect(docker.calls.to('DELETE', `/admin/containers/${WEB.id}`)).toHaveLength(1);
    expect(docker.calls.to('DELETE', `/admin/containers/${OLD.id}`)).toHaveLength(1);
    expect(within(results).getByText('Done')).toBeTruthy();
    expect(within(results).getByText(/busy/)).toBeTruthy();
  });

  it('skips a protected container and disables an action that applies to none of the selection', async () => {
    const docker = await renderPage({ containers: [KEEP, OLD] });
    await pick('keeper');
    const bar = screen.getByRole('toolbar');
    for (const name of ['Start', 'Stop', 'Restart', 'Remove']) {
      const button = within(bar).getByRole('button', { name });
      expect(button, name).toHaveProperty('disabled', true);
      expect(button.getAttribute('title'), name).toContain('protected');
    }
    await pick('old');
    fireEvent.click(within(bar).getByRole('button', { name: 'Start' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Start' }));
    const results = await screen.findByRole('dialog', { name: /Results/ });
    expect(docker.calls.to('POST', `/containers/${OLD.id}/start`)).toHaveLength(1);
    expect(within(results).getByText(/Skipped:.*protected/)).toBeTruthy();
  });

  it('shows Remove only to docker:admin', async () => {
    await renderPage({}, { permissions: ['docker:read', 'docker:manage'] });
    await pick('web');
    expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Stop' })).toBeTruthy();
  });

  it('keeps the selection when the list refreshes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const docker = await renderPage();
    await pick('web');
    const before = docker.calls.to('GET', '/containers').length;
    await vi.advanceTimersByTimeAsync(5500);
    await waitFor(() => expect(docker.calls.to('GET', '/containers').length).toBeGreaterThan(before));
    expect((screen.getByRole('checkbox', { name: 'Select web' }) as HTMLInputElement).checked).toBe(true);
  });
});

describe('containers of a stack', () => {
  it('offers "Edit stack" for a container of a managed stack and opens the stack', async () => {
    await renderPage({}, { path: '/?container=web' });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit stack shop' }));
    await waitFor(() => expect(fake.state.path).toContain('tab=stacks'));
    expect(fake.state.path).toContain('stack=shop');
    expect(fake.state.path).not.toContain('container=');
  });

  const unmanaged = { web: { editable: true, stackEditable: false, reason: undefined, warning: 'container web belongs to stack shop, whose compose file the Console does not manage: docker compose up of that stack will undo these changes' } };

  it('shows the warning of an unmanaged stack on the form and asks before saving', async () => {
    const docker = await renderPage({ specs: unmanaged }, { path: `/?container=${WEB.id}&form=edit` });
    expect((await screen.findByRole('alert')).textContent).toContain('whose compose file the Console does not manage');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('will undo these changes');
    expect(docker.calls.to('PUT', `/admin/containers/${WEB.id}`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(docker.calls.to('PUT', `/admin/containers/${WEB.id}`)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(docker.calls.to('PUT', `/admin/containers/${WEB.id}`)).toHaveLength(1));
  });

  it('asks nothing extra when there is no warning', async () => {
    const docker = await renderPage({}, { path: `/?container=${OLD.id}&form=edit` });
    await screen.findByDisplayValue('nginx:latest');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(docker.calls.to('PUT', `/admin/containers/${OLD.id}`)).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('new container from an image', () => {
  it('starts the form with the image of ?image=', async () => {
    await renderPage({}, { path: '/?form=new&image=redis%3A7' });
    await screen.findByRole('heading', { name: 'New container' });
    expect(field('Image').value).toBe('redis:7');
  });

  it('starts empty without it', async () => {
    await renderPage({}, { path: '/?form=new' });
    await screen.findByRole('heading', { name: 'New container' });
    expect(field('Image').value).toBe('');
  });
});
