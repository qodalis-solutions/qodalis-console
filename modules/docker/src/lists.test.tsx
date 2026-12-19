// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension, chooseOption } from '@qodalis/console-kit/testing';
import extension from './index';
import { registryOf } from './ImagesTab';
import { IMAGES, NETWORKS, OLD, VOLUMES, WEB, dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderTab(tab: string, options: Options = {}, permissions: string[] = ALL) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions, path: `/?tab=${tab}` });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;
const openMenu = (scope: HTMLElement) => fireEvent.click(within(scope).getByRole('button', { name: 'More actions' }));
const currentQuery = () => new URLSearchParams(fake.state.path.split('?')[1] ?? '');

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

describe('registryOf', () => {
  it('reads the registry from the image reference', () => {
    expect(registryOf('nginx:latest')).toBe('docker.io');
    expect(registryOf('octo/app')).toBe('docker.io');
    expect(registryOf('ghcr.io/octo/app:1')).toBe('ghcr.io');
    expect(registryOf('localhost/app')).toBe('localhost');
    expect(registryOf('registry.local:5000/app')).toBe('registry.local:5000');
  });
});

describe('Images', () => {
  it('disables Remove for an image in use, with the reason as the tooltip', async () => {
    await renderTab('images');
    const used = within(await rowOf('nginx:latest')).getByRole('button', { name: /^Remove nginx:latest/ });
    expect(used).toHaveProperty('disabled', true);
    expect(used.getAttribute('title')).toBe('Used by 1 container');
    expect(within(await rowOf('redis:7')).getByRole('button', { name: /^Remove redis:7/ })).toHaveProperty('disabled', false);
  });

  it('filters by tag or id and keeps the search', async () => {
    await renderTab('images');
    await screen.findByText('nginx:latest');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search images' }), { target: { value: 'ccc3' } });
    await waitFor(() => expect(screen.queryByText('nginx:latest')).toBeNull());
    expect(screen.getByText('redis:7')).toBeTruthy();
    expect(localStorage.getItem('docker.images.query')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search images' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
  });

  it('Run opens the new container form with the image', async () => {
    await renderTab('images');
    fireEvent.click(within(await rowOf('redis:7')).getByRole('button', { name: 'Run redis:7' }));
    const q = currentQuery();
    expect(q.get('form')).toBe('new');
    expect(q.get('image')).toBe('redis:7');
    expect(q.get('tab')).toBe('containers');
  });

  it('disables Run and Pull for an image without a tag', async () => {
    await renderTab('images');
    const dangling = (await screen.findByText('<none>')).closest('tr') as HTMLElement;
    expect(within(dangling).queryByRole('button', { name: /^Run/ })).toBeNull();
    expect(within(dangling).queryByRole('button', { name: /^Pull/ })).toBeNull();
  });

  it('pulls a tag again and says which login was used', async () => {
    const ghcr = { ...IMAGES[2], id: 'sha256:ddd', shortId: 'ddd444', tags: ['ghcr.io/octo/app:1'] };
    const docker = await renderTab('images', { override: { 'GET /images': () => json({ host: 'local', images: [IMAGES[2], ghcr] }) } });
    fireEvent.click(within(await rowOf('redis:7')).getByRole('button', { name: 'Pull redis:7' }));
    await waitFor(() => expect(docker.calls.to('POST', '/images/pull')).toHaveLength(1));
    expect(docker.calls.to('POST', '/images/pull')[0].body).toEqual({ image: 'redis:7' });
    expect(await screen.findByText('Pull nginx:latest')).toBeTruthy();
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Pulling redis:7')).toBe(true));

    fireEvent.click(within(await rowOf('ghcr.io/octo/app:1')).getByRole('button', { name: 'Pull ghcr.io/octo/app:1' }));
    await waitFor(() => expect(docker.calls.to('POST', '/images/pull')).toHaveLength(2));
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Pulling ghcr.io/octo/app:1 (using the login for ghcr.io)')).toBe(true));
  });

  it('forces the removal of an image in use only from the menu, after a confirm', async () => {
    const docker = await renderTab('images');
    openMenu(await rowOf('nginx:latest'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Force remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Force remove nginx:latest?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Force remove' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/images/sha256%3Aaaa')).toHaveLength(1));
    expect(docker.calls.to('DELETE', '/admin/images/sha256%3Aaaa')[0].path).toContain('force=true');
  });

  it('removes an unused image without force', async () => {
    const docker = await renderTab('images');
    fireEvent.click(within(await rowOf('redis:7')).getByRole('button', { name: /^Remove redis:7/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(docker.calls.to('DELETE', '/admin/images/sha256%3Accc')).toHaveLength(1));
    expect(docker.calls.to('DELETE', '/admin/images/sha256%3Accc')[0].path).toContain('force=false');
  });

  it('hides Run, Remove and the menu without docker:admin, and everything in read-only mode', async () => {
    await renderTab('images', {}, ['docker:read', 'docker:manage']);
    const row = await rowOf('redis:7');
    expect(within(row).getByRole('button', { name: 'Pull redis:7' })).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Run/ })).toBeNull();
    expect(within(row).queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'More actions' })).toBeNull();
    unmount?.();
    cleanup();
    await renderTab('images', { readOnly: true });
    const ro = await rowOf('redis:7');
    expect(within(ro).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('Volumes', () => {
  it('filters by name', async () => {
    await renderTab('volumes');
    await screen.findByText('pgdata');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search volumes' }), { target: { value: 'scr' } });
    await waitFor(() => expect(screen.queryByText('pgdata')).toBeNull());
    expect(screen.getByText('scratch')).toBeTruthy();
  });

  it('truncates a long name and mount point, with the full text as the tooltip', async () => {
    const name = 'a-very-long-volume-name-'.repeat(6);
    const mountpoint = `/var/lib/docker/volumes/${name}/_data`;
    await renderTab('volumes', { override: { 'GET /volumes': () => json({ host: 'local', volumes: [{ ...VOLUMES[1], name, mountpoint }] }) } });
    const shown = await screen.findByTitle(name);
    expect(shown.className).toContain('truncate');
    expect(screen.getByTitle(mountpoint).className).toContain('truncate');
    // the actions stay in the row
    expect(within(shown.closest('tr') as HTMLElement).getByRole('button', { name: `Remove ${name}` })).toBeTruthy();
  });

  it('shows the details with the containers that use the volume, linked to them', async () => {
    const docker = await renderTab('volumes');
    fireEvent.click(await screen.findByRole('button', { name: 'Details of pgdata' }));
    const panel = await screen.findByRole('region', { name: 'Details of pgdata' });
    await waitFor(() => expect(docker.calls.to('GET', '/volumes/pgdata')).toHaveLength(1));
    expect(await within(panel).findByText('/var/lib/docker/volumes/pgdata/_data')).toBeTruthy();
    expect(within(panel).getByText('Used by')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'db' }));
    const q = currentQuery();
    expect(q.get('tab')).toBe('containers');
    expect(q.get('container')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
  });

  it('disables Remove while a container uses the volume', async () => {
    await renderTab('volumes');
    const used = within(await rowOf('pgdata')).getByRole('button', { name: /^Remove pgdata/ });
    expect(used).toHaveProperty('disabled', true);
    expect(used.getAttribute('title')).toBe('The volume is in use');
    fireEvent.click(screen.getByRole('button', { name: 'Details of pgdata' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Details of pgdata' })).queryByText('db')).toBeTruthy());
    await waitFor(() => expect(within(screen.getAllByRole('row').find(r => r.textContent?.includes('pgdata') && r.querySelector('button[aria-label^="Remove"]')) as HTMLElement).getByRole('button', { name: /^Remove pgdata/ }).getAttribute('title')).toBe('Used by 1 container'));
    expect(within(await rowOf('scratch')).getByRole('button', { name: /^Remove scratch/ })).toHaveProperty('disabled', false);
  });

  it('hides Remove without docker:admin', async () => {
    await renderTab('volumes', {}, ['docker:read', 'docker:manage']);
    const row = await rowOf('scratch');
    expect(within(row).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});

describe('Networks', () => {
  const panelOf = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Details of ${name}` }));
    return screen.findByRole('region', { name: `Details of ${name}` });
  };

  it('filters by name', async () => {
    await renderTab('networks');
    await screen.findByText('spare');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search networks' }), { target: { value: 'spar' } });
    await waitFor(() => expect(screen.queryByText('shop_default')).toBeNull());
    expect(screen.getByText('spare')).toBeTruthy();
  });

  it('shows the details with the attached containers and their IPs', async () => {
    await renderTab('networks');
    const panel = await panelOf('shop_default');
    expect(await within(panel).findByText('172.20.0.2')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'web' })).toBeTruthy();
    expect(within(panel).getByText('172.20.0.0/16')).toBeTruthy();
  });

  it('connects a container that is not attached yet, with an alias', async () => {
    const docker = await renderTab('networks');
    const panel = await panelOf('shop_default');
    await within(panel).findByText('172.20.0.2');
    const select = within(panel).getByRole('combobox', { name: 'Container' });
    await waitFor(() => expect((select as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(select);
    expect(screen.queryByRole('option', { name: 'old' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'web' })).toBeNull();
    await chooseOption('Container', 'old');
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Alias (optional)' }), { target: { value: 'cache, store' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/networks/n2/connect')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/networks/n2/connect')[0].body).toEqual({ container: OLD.id, aliases: ['cache', 'store'] });
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'old connected to shop_default')).toBe(true));
  });

  it('disconnects a container after a confirm', async () => {
    const docker = await renderTab('networks');
    const panel = await panelOf('shop_default');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Disconnect web' }));
    const dialog = await screen.findByRole('dialog', { name: 'Disconnect web?' });
    expect(docker.calls.to('POST', '/admin/networks/n2/disconnect')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(docker.calls.to('POST', '/admin/networks/n2/disconnect')).toHaveLength(1));
    expect(docker.calls.to('POST', '/admin/networks/n2/disconnect')[0].body).toEqual({ container: WEB.id });
  });

  it('disables Remove for built-in networks and networks in use, with the reason', async () => {
    await renderTab('networks');
    const netRow = async (name: string) => (await screen.findByRole('button', { name: `Details of ${name}` })).closest('tr') as HTMLElement;
    const bridge = within(await netRow('bridge')).getByRole('button', { name: /^Remove bridge/ });
    expect(bridge).toHaveProperty('disabled', true);
    expect(bridge.getAttribute('title')).toBe('bridge is a built-in network');
    const shop = within(await netRow('shop_default')).getByRole('button', { name: /^Remove shop_default/ });
    expect(shop).toHaveProperty('disabled', true);
    expect(shop.getAttribute('title')).toBe('Used by 2 containers');
    expect(within(await netRow('spare')).getByRole('button', { name: /^Remove spare/ })).toHaveProperty('disabled', false);
  });

  it('locks connect and disconnect on built-in networks other than bridge', async () => {
    const host = { id: 'n4', shortId: 'n4', name: 'host', driver: 'host', scope: 'local', internal: false, createdAt: null, subnets: [], containers: 1, stack: null, builtin: true };
    await renderTab('networks', {
      override: {
        'GET /networks': () => json({ host: 'local', networks: [NETWORKS[0], host] }),
        'GET /networks/n4': () => json({ host: 'local', network: host, containers: [{ id: WEB.id, name: 'web', ip: '' }] }),
      },
    });
    const panel = await panelOf('host');
    const disconnect = await within(panel).findByRole('button', { name: 'Disconnect web' });
    expect(disconnect).toHaveProperty('disabled', true);
    expect(disconnect.getAttribute('title')).toBe('host is a built-in network');
    expect(within(panel).getByRole('button', { name: 'Connect' }).getAttribute('title')).toBe('host is a built-in network');
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    const bridgePanel = await panelOf('bridge');
    expect(await within(bridgePanel).findByRole('button', { name: 'Disconnect web' })).toHaveProperty('disabled', false);
  });

  it('hides Connect, Disconnect and Remove without docker:admin', async () => {
    await renderTab('networks', {}, ['docker:read', 'docker:manage']);
    const panel = await panelOf('shop_default');
    await within(panel).findByText('172.20.0.2');
    expect(within(panel).queryByRole('button', { name: /^Disconnect/ })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('hides them in read-only mode', async () => {
    await renderTab('networks', { readOnly: true });
    const panel = await panelOf('shop_default');
    await within(panel).findByText('172.20.0.2');
    expect(within(panel).queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});
