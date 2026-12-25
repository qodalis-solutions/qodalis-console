// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { NETWORKS, VOLUMES, container, dockerServer, type Options } from './test/fixtures';
import type { Image, Network, Registry, Stack, Volume } from './api';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderAt(path: string, options: Options = {}) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions: ALL, path });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const many = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i + 1));
const query = () => new URLSearchParams(fake.state.path.split('?')[1] ?? '');
const requests = (docker: Awaited<ReturnType<typeof renderAt>>, route: string) =>
  docker.calls.to('GET', route).map(c => new URLSearchParams(c.path.split('?')[1] ?? ''));

const image = (i: number): Image => ({ id: `sha256:i${i}`, shortId: `i${i}`, tags: [`img${i}:1`], sizeBytes: 1024, createdAt: null, containers: 0, dangling: false });
const volume = (i: number): Volume => ({ ...VOLUMES[1], name: `vol${i}` });
const network = (i: number): Network => ({ ...NETWORKS[2], id: `net-id-${i}`, name: `net${i}` });
const stack = (i: number): Stack => ({ name: `stk${i}`, state: 'running', containers: 1, running: 1, services: ['app'], workingDir: null, configFiles: [], composeFile: null, editable: true });
const event = (i: number) => ({ time: '2026-12-04T10:00:00Z', type: i % 2 ? 'container' : 'image', action: 'start', id: `e${i}`, name: `ev${i}`, attributes: {} });
const registry = (i: number): Registry => ({ server: `reg${String(i).padStart(2, '0')}.io`, username: 'octo', addedBy: 'admin', addedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' });

interface Case {
  name: string;
  /** The page's query before the list's own paging */
  path: string;
  route: string;
  /** The key prefix of the list's page and size in the URL */
  prefix: string;
  rows: (count: number) => Options;
  label: (i: number) => string;
  /** The search box, when the list has one */
  search?: { name: string; text: string; options: (count: number) => Options };
  /** Paged in the browser over the loaded rows */
  local?: boolean;
}

const CASES: Case[] = [
  {
    name: 'containers', path: '/?tab=containers', route: '/containers', prefix: '',
    rows: n => ({ containers: many(n, i => container(`box${i}`)) }),
    label: i => `box${i}`,
    search: { name: 'Search containers', text: 'box4', options: n => ({ containers: many(n, i => container(`box${i}`)) }) },
  },
  {
    name: 'images', path: '/?tab=images', route: '/images', prefix: '',
    rows: n => ({ images: many(n, image) }),
    label: i => `img${i}:1`,
    search: { name: 'Search images', text: 'img4', options: n => ({ images: many(n, image) }) },
  },
  {
    name: 'volumes', path: '/?tab=volumes', route: '/volumes', prefix: '',
    rows: n => ({ volumes: many(n, volume) }),
    label: i => `vol${i}`,
    search: { name: 'Search volumes', text: 'vol4', options: n => ({ volumes: many(n, volume) }) },
  },
  {
    name: 'networks', path: '/?tab=networks', route: '/networks', prefix: '',
    rows: n => ({ networks: many(n, network) }),
    label: i => `net${i}`,
    search: { name: 'Search networks', text: 'net4', options: n => ({ networks: many(n, network) }) },
  },
  {
    name: 'stacks', path: '/?tab=stacks', route: '/stacks', prefix: '',
    rows: n => ({ stacks: many(n, stack) }),
    label: i => `stk${i}`,
    search: { name: 'Search stacks', text: 'stk4', options: n => ({ stacks: many(n, stack) }) },
  },
  {
    name: 'engine events', path: '/?tab=system', route: '/events', prefix: 'ev',
    rows: n => ({ events: many(n, event) }),
    label: i => `ev${i}`,
  },
  {
    name: 'registries (paged in the browser)', path: '/?tab=registries', route: '/admin/registries', prefix: 'reg', local: true,
    rows: n => ({ registries: many(n, registry) }),
    label: i => `reg${String(i).padStart(2, '0')}.io`,
  },
];

describe.each(CASES)('Pagination: $name', c => {
  const key = (name: string) => `${c.prefix}${name}`;
  const open = (extra = '', options: Options = c.rows(45)) => renderAt(c.path + (c.path.endsWith('?') ? '' : '&') + extra, options);

  it('asks for page 1 of 20, pages on the pager and keeps page and size in the URL', async () => {
    const docker = await open();
    expect(await screen.findByText(c.label(1))).toBeTruthy();
    expect(screen.queryByText(c.label(21))).toBeNull();
    if (!c.local) {
      expect(requests(docker, c.route)[0].get('page')).toBe('1');
      expect(requests(docker, c.route)[0].get('size')).toBe('20');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(c.label(21))).toBeTruthy();
    expect(query().get(key('page'))).toBe('2');
    if (!c.local) expect(requests(docker, c.route).pop()!.get('page')).toBe('2');
    // Sizes are the ones the server accepts, and a new size goes back to the first page
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(query().get(key('size'))).toBe('50'));
    expect(query().get(key('page'))).toBeNull();
    expect(await screen.findByText(c.label(45))).toBeTruthy();
  });

  it('a link to page 3 opens page 3; a page past the end moves back to the last page', async () => {
    const docker = await open(`${key('page')}=3`);
    expect(await screen.findByText(c.label(41))).toBeTruthy();
    if (!c.local) expect(requests(docker, c.route)[0].get('page')).toBe('3');
    unmount?.();
    cleanup();
    await open(`${key('page')}=9`);
    expect(await screen.findByText(c.label(41))).toBeTruthy();
    await waitFor(() => expect(query().get(key('page'))).toBe('3'));
  });

  it('hides the pager when everything fits', async () => {
    await open('', c.rows(5));
    expect(await screen.findByText(c.label(5))).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).toBeNull();
  });

  if (!c.local) {
    it('a server that does not page yet is paged in the browser', async () => {
      await open('', { ...c.rows(45), oldServer: true });
      expect(await screen.findByText(c.label(1))).toBeTruthy();
      expect(screen.queryByText(c.label(21))).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(await screen.findByText(c.label(21))).toBeTruthy();
    });
  }

  if (c.search) {
    const search = c.search;
    it('searches on the server and goes back to the first page', async () => {
      const docker = await open(`${key('page')}=2`, search.options(45));
      expect(await screen.findByText(c.label(21))).toBeTruthy();
      fireEvent.change(screen.getByRole('searchbox', { name: search.name }), { target: { value: search.text } });
      await waitFor(() => expect(requests(docker, c.route).some(p => p.get('q') === search.text && p.get('page') === '1')).toBe(true));
      expect(query().get(key('page'))).toBeNull();
      // box4, box40..box45 match: the search covers rows that were not on the loaded page
      expect(await screen.findByText(c.label(41))).toBeTruthy();
      expect(screen.queryByText(c.label(1))).toBeNull();
    });
  }
});

describe('Search on networks and volumes also covers subnets and stacks', () => {
  it('sends the typed subnet as q (the server matches subnets and stack names)', async () => {
    const docker = await renderAt('/?tab=networks', { networks: [{ ...network(1), subnets: ['10.9.0.0/16'] }, network(2)] });
    expect(await screen.findByText('net1')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search networks' }), { target: { value: '10.9.' } });
    await waitFor(() => expect(requests(docker, '/networks').some(p => p.get('q') === '10.9.')).toBe(true));
    expect(await screen.findByText('net1')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('net2')).toBeNull());
  });
});

describe('Pagination: containers, the rest', () => {
  it('asks for the stats of the containers on the page only', async () => {
    const docker = await renderAt('/?tab=containers', { containers: many(25, i => container(`box${i}`)) });
    await screen.findByText('box1');
    await waitFor(() => expect(requests(docker, '/stats').length).toBeGreaterThan(0));
    const ids = (p: URLSearchParams) => (p.get('ids') ?? '').split(',');
    expect(ids(requests(docker, '/stats')[0])).toHaveLength(20);
    expect(ids(requests(docker, '/stats')[0])).toContain(container('box1').id);
    expect(ids(requests(docker, '/stats')[0])).not.toContain(container('box21').id);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('box21');
    await waitFor(() => expect(ids(requests(docker, '/stats').pop()!)).toHaveLength(5));
  });

  it('Show stopped goes to the server and back to the first page', async () => {
    const docker = await renderAt('/?tab=containers&page=2', { containers: [...many(20, i => container(`up${i}`)), ...many(10, i => container(`down${i}`, { state: 'exited' }))] });
    await screen.findByText('down1');
    fireEvent.click(screen.getByRole('switch', { name: 'Show stopped' }));
    await waitFor(() => expect(requests(docker, '/containers').some(p => p.get('all') === 'false' && p.get('page') === '1')).toBe(true));
    expect(query().get('page')).toBeNull();
    await screen.findByText('up1');
    expect(screen.queryByText('down1')).toBeNull();
  });

  it('keeps polling the current page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const docker = await renderAt('/?tab=containers&page=2', { containers: many(45, i => container(`box${i}`)) });
      await screen.findByText('box21');
      const before = requests(docker, '/containers').length;
      await vi.advanceTimersByTimeAsync(5100);
      const after = requests(docker, '/containers');
      expect(after.length).toBe(before + 1);
      expect(after.pop()!.get('page')).toBe('2');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Pagination: pickers read every page', () => {
  it('the container form offers every volume, network and image', async () => {
    const docker = await renderAt('/?form=new', { volumes: many(150, volume), networks: many(120, network), images: many(130, image) });
    await screen.findByRole('button', { name: /Create/ });
    for (const route of ['/volumes', '/networks', '/images']) {
      await waitFor(() => expect(requests(docker, route).length).toBeGreaterThanOrEqual(2));
      expect(requests(docker, route).map(p => [p.get('page'), p.get('size')])).toEqual([['1', '100'], ['2', '100']]);
    }
    await waitFor(() => expect(document.querySelectorAll('#docker-list-volumes option')).toHaveLength(150));
    expect(document.querySelectorAll('#docker-list-images option')).toHaveLength(130);
  });

  it('the connect picker of a network offers every container', async () => {
    const docker = await renderAt('/?tab=networks', { containers: many(130, i => container(`box${i}`)) });
    fireEvent.click(await screen.findByRole('button', { name: 'Details of spare' }));
    const region = await screen.findByRole('region', { name: 'Details of spare' });
    const trigger = within(region).getByRole('combobox', { name: 'Container' }) as HTMLButtonElement;
    await waitFor(() => expect(trigger.disabled).toBe(false));
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getAllByRole('option').length).toBe(130));
    expect(requests(docker, '/containers').map(p => [p.get('page'), p.get('size')])).toEqual([['1', '100'], ['2', '100']]);
  });
});
