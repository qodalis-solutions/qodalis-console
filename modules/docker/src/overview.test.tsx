// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import extension from './index';
import { tabOf } from './DockerPage';
import { sinceOf } from './SystemTab';
import { DB, EVENTS_NOW_HOUR, EVENTS_SUMMARY, HISTORY, HISTORY_OFF, WEB, dockerServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['docker:read', 'docker:manage', 'docker:exec', 'docker:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeAll(() => {
  // jsdom has no layout: the charts measure their container
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
});

async function renderAt(path: string, options: Options = {}, permissions: string[] = ALL) {
  const docker = dockerServer(options);
  fake = fakeConsole('docker', { server: docker.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return docker;
}

const query = () => new URLSearchParams(fake.state.path.split('?')[1] ?? '');
const panel = async (name: string) => within(await screen.findByRole('region', { name }));
const noRoute = () => json({ error: 'no route' }, 404);
const historyCalls = (docker: ReturnType<typeof dockerServer>) => docker.calls.to('GET', '/stats/history');

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('which tab a URL opens', () => {
  const tab = (query: string, allowed?: Parameters<typeof tabOf>[1]) => tabOf(new URLSearchParams(query), allowed);

  it('opens the Overview without a tab, and the tab that is named', () => {
    expect(tab('')).toBe('overview');
    expect(tab('host=remote&range=6h')).toBe('overview');
    expect(tab('tab=volumes')).toBe('volumes');
    expect(tab('tab=overview')).toBe('overview');
  });

  it('keeps the old links working: container, view, form and image open Containers, stack opens Stacks', () => {
    for (const q of ['container=web', 'container=web&view=logs', 'form=new', 'image=nginx', 'view=stats']) expect(tab(q)).toBe('containers');
    expect(tab('stack=shop')).toBe('stacks');
    // A named tab wins over what else is in the URL
    expect(tab('tab=system&container=web')).toBe('system');
  });

  it('does not open a tab the viewer may not use', () => {
    expect(tab('tab=registries', ['overview', 'containers'])).toBe('overview');
    expect(tab('tab=nonsense')).toBe('overview');
  });

  it('reads ?evsince= as seconds back, an hour for anything else', () => {
    expect(sinceOf('7200')).toBe(7200);
    expect(sinceOf('86400')).toBe(86400);
    for (const bad of [null, '', '0', '-5', '86401', '1.5', 'abc']) expect(sinceOf(bad)).toBe(3600);
  });
});

describe('Overview tab', () => {
  it('is the first tab and the default one', async () => {
    await renderAt('/');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs[0].textContent).toBe('Overview');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByTestId('docker-overview')).toBeTruthy();
  });

  it('opens Containers for an old deep link and keeps it there when the container closes', async () => {
    await renderAt('/?container=web');
    expect(await screen.findByRole('tab', { name: 'Summary' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Containers' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await screen.findByRole('switch', { name: 'Show stopped' });
    expect(query().get('tab')).toBe('containers');
    expect(screen.getByRole('tab', { name: 'Containers' }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens Stacks for an old stack link', async () => {
    await renderAt('/?stack=shop');
    await screen.findByRole('tab', { name: 'Stacks' });
    expect(screen.getByRole('tab', { name: 'Stacks' }).getAttribute('aria-selected')).toBe('true');
  });

  it('leaves ?tab= out of the URL for the Overview and writes it for the others', async () => {
    await renderAt('/?tab=system');
    fireEvent.click(await screen.findByRole('tab', { name: 'Overview' }));
    await waitFor(() => expect(query().has('tab')).toBe(false));
    fireEvent.click(screen.getByRole('tab', { name: 'Containers' }));
    await waitFor(() => expect(query().get('tab')).toBe('containers'));
  });

  describe('summary tiles', () => {
    it('counts the containers by state, the images, volumes and networks, and shows the engine and the host', async () => {
      await renderAt('/');
      const tiles = within(await screen.findByTestId('overview-tiles'));
      const value = (label: string) => tiles.getByText(label).parentElement!.querySelector('[data-testid="stat-value"]')!.textContent;
      await waitFor(() => expect(value('Running')).toBe('2'));
      expect(value('Stopped')).toBe('1');
      expect(value('Unhealthy')).toBe('1');
      expect(value('Restarting')).toBe('0');
      await waitFor(() => expect(value('Images')).toBe('2'));
      expect(value('Volumes')).toBe('2');
      expect(value('Networks')).toBe('3');
      expect(value('Docker version')).toBe('27.3.1');
      expect(value('CPUs')).toBe('8');
      expect(value('Host memory')).toBe('16 GB');
    });
  });

  describe('CPU and memory over time', () => {
    it('draws the totals of the last hour for CPU and memory', async () => {
      const docker = await renderAt('/');
      const cpu = await panel('CPU over time');
      await waitFor(() => expect(cpu.getByTestId('chart-svg')).toBeTruthy());
      expect(document.querySelectorAll('[data-testid="chart-svg"] [data-series="total"][data-kind="area"]').length).toBeGreaterThanOrEqual(2);
      const q = new URLSearchParams(historyCalls(docker)[0].path.split('?')[1]);
      expect(Number(q.get('to')) - Number(q.get('from'))).toBe(3600);
      const memory = await panel('Memory over time');
      expect(memory.getByTestId('chart-svg')).toBeTruthy();
    });

    it('switches to the top containers with each container in its own color, and back', async () => {
      await renderAt('/');
      await screen.findByTestId('docker-overview');
      fireEvent.click(await screen.findByRole('button', { name: 'Top containers' }));
      await waitFor(() => expect(query().get('chart')).toBe('top'));
      const cpu = await panel('CPU over time');
      await waitFor(() => expect(cpu.getByRole('button', { name: 'Show or hide web' })).toBeTruthy());
      expect(cpu.getByRole('button', { name: 'Show or hide db' })).toBeTruthy();
      // Two containers: no "other"
      expect(cpu.queryByRole('button', { name: 'Show or hide Other' })).toBeNull();
      const swatch = (name: string) => (cpu.getByRole('button', { name: `Show or hide ${name}` }).querySelector('span') as HTMLElement).style.background;
      expect(swatch('web')).not.toBe(swatch('db'));
      fireEvent.click(screen.getByRole('button', { name: 'Total' }));
      await waitFor(() => expect(query().has('chart')).toBe(false));
    });

    it('opens the container when its series is clicked', async () => {
      await renderAt('/?chart=top');
      const cpu = await panel('CPU over time');
      const area = await waitFor(() => {
        const found = document.querySelector(`path[data-select-series="${WEB.id}"]`);
        expect(found).not.toBeNull();
        return found!;
      });
      expect(cpu.getByTestId('chart-svg')).toBeTruthy();
      fireEvent.click(area, { clientX: 0 });
      await waitFor(() => expect(query().get('container')).toBe(WEB.id));
      expect(query().get('tab')).toBe('containers');
    });

    it('keeps the range in the URL and asks the history for it', async () => {
      const docker = await renderAt('/');
      await screen.findByTestId('docker-overview');
      expect(screen.getByRole('button', { name: '1 hour' }).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: '6 hours' }));
      await waitFor(() => expect(query().get('range')).toBe('6h'));
      await waitFor(() => expect(historyCalls(docker).length).toBe(2));
      const q = new URLSearchParams(historyCalls(docker)[1].path.split('?')[1]);
      expect(Number(q.get('to')) - Number(q.get('from'))).toBe(21600);
      expect(screen.getByRole('button', { name: '6 hours' }).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: '1 hour' }));
      await waitFor(() => expect(query().has('range')).toBe(false));
    });

    it('opens on the range of the URL', async () => {
      const docker = await renderAt('/?range=15m');
      await screen.findByTestId('docker-overview');
      expect(screen.getByRole('button', { name: '15 min' }).getAttribute('aria-pressed')).toBe('true');
      const q = new URLSearchParams(historyCalls(docker)[0].path.split('?')[1]);
      expect(Number(q.get('to')) - Number(q.get('from'))).toBe(900);
    });

    it('says so on a server without the history route, and the rest of the tab still works', async () => {
      await renderAt('/', { override: { 'GET /stats/history': noRoute } });
      const cpu = await panel('CPU over time');
      expect(await cpu.findByText(/does not keep a stats history yet/)).toBeTruthy();
      expect((await panel('Memory over time')).getByText(/does not keep a stats history yet/)).toBeTruthy();
      expect(document.querySelector('[data-testid="chart-svg"] [data-series="total"]')).toBeNull();
      // The top table and the tiles do not depend on it
      expect((await panel('Top containers now')).getByText('db')).toBeTruthy();
      expect(within(screen.getByTestId('overview-tiles')).getByText('Docker version')).toBeTruthy();
      expect(screen.queryByText('Could not load Docker')).toBeNull();
    });

    it('says the sampler is off, and does not ask again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const docker = await renderAt('/', { history: HISTORY_OFF });
      expect(await (await panel('CPU over time')).findByText(/not recording a history/)).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(130_000); });
      expect(historyCalls(docker)).toHaveLength(1);
    });

    it('says there are no samples yet in a range with none', async () => {
      await renderAt('/', { history: { ...HISTORY, series: [], totals: [] } });
      expect(await (await panel('Memory over time')).findByText('No samples in this range yet. The server samples every 30 seconds.')).toBeTruthy();
    });

    it('shows a failure of the history route as an error in the panel, not an error page', async () => {
      await renderAt('/', { override: { 'GET /stats/history': () => json({ error: 'boom' }, 500) } });
      expect(await (await panel('CPU over time')).findByText('Could not load the stats history')).toBeTruthy();
      expect(screen.getByTestId('overview-tiles')).toBeTruthy();
    });
  });

  describe('top containers now', () => {
    it('lists them by CPU with memory against its limit, rates from the history, and a sparkline', async () => {
      await renderAt('/');
      const top = await panel('Top containers now');
      const rows = await waitFor(() => {
        const found = top.getAllByRole('row').slice(1);
        expect(found).toHaveLength(2);
        return found;
      });
      // db (2.5 %) before web (1.5 %)
      expect(rows[0].textContent).toContain('db');
      expect(rows[1].textContent).toContain('web');
      const web = within(rows[1]);
      expect(web.getByText('1.5%')).toBeTruthy();
      expect(web.getByText('64 MB / 512 MB')).toBeTruthy();
      // The network counters reset at the fourth sample: the rate is of the last gap
      await waitFor(() => expect(web.getByText('↓ 100 B/s · ↑ 33 B/s')).toBeTruthy());
      expect(web.getByText('read 0 B/s · write 137 B/s')).toBeTruthy();
      expect(web.getByRole('img', { name: 'CPU trend of web' }).querySelector('path')!.getAttribute('d')).toMatch(/^M/);
    });

    it('shows no rates without a history, still lists the containers, and opens one on click', async () => {
      await renderAt('/', { override: { 'GET /stats/history': noRoute } });
      const top = await panel('Top containers now');
      await top.findByText('web');
      expect(top.getAllByText('↓ — · ↑ —')).toHaveLength(2);
      fireEvent.click(top.getByRole('button', { name: 'Open web' }));
      await waitFor(() => expect(query().get('container')).toBe(WEB.id));
      expect(query().get('tab')).toBe('containers');
    });

    it('says when nothing is running', async () => {
      await renderAt('/', { containers: [{ ...WEB, state: 'exited' }] });
      expect(await (await panel('Top containers now')).findByText('No running containers')).toBeTruthy();
    });
  });

  describe('disk usage', () => {
    it('is a donut of the four kinds with the reclaimable space and a link to the prune actions', async () => {
      await renderAt('/');
      const disk = await panel('Disk usage');
      await waitFor(() => expect(disk.getByTestId('chart-svg')).toBeTruthy());
      expect(disk.getByRole('button', { name: 'Show or hide Images' })).toBeTruthy();
      expect(disk.getByRole('button', { name: 'Show or hide Build cache' })).toBeTruthy();
      expect(disk.getByTestId('reclaimable').textContent).toBe('Reclaimable: 5 MB');
      fireEvent.click(disk.getByRole('button', { name: 'Clean up in System' }));
      await waitFor(() => expect(query().get('tab')).toBe('system'));
    });

    it('shows an error in its panel when /df fails', async () => {
      await renderAt('/', { override: { 'GET /df': () => json({ error: 'df failed' }, 500) } });
      expect(await (await panel('Disk usage')).findByText('Could not load Docker')).toBeTruthy();
      expect(screen.getByTestId('overview-tiles')).toBeTruthy();
    });
  });

  describe('container states and stacks', () => {
    it('shows a donut by state and health and a bar per stack that opens the stack', async () => {
      await renderAt('/');
      const states = await panel('Container states');
      await waitFor(() => expect(states.getByTestId('chart-svg')).toBeTruthy());
      for (const name of ['Healthy', 'Unhealthy', 'Exited']) expect(states.getByRole('button', { name: `Show or hide ${name}` })).toBeTruthy();
      const stacks = await panel('Stacks');
      const bar = await waitFor(() => {
        const found = document.querySelector('[data-series="running"][data-kind="bar"]');
        expect(found).not.toBeNull();
        return found!;
      });
      expect(stacks.getByTestId('chart-svg')).toBeTruthy();
      fireEvent.click(bar);
      await waitFor(() => expect(query().get('stack')).toBe('shop'));
      expect(query().get('tab')).toBe('stacks');
    });

    it('says there are no stacks', async () => {
      await renderAt('/', { containers: [{ ...WEB, stack: null, service: null }] });
      expect(await (await panel('Stacks')).findByText('No compose stacks')).toBeTruthy();
    });
  });

  describe('events', () => {
    it('stacks the events per hour and opens the events list from the clicked hour on', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime((EVENTS_NOW_HOUR + 1000) * 1000);
      await renderAt('/');
      const events = await panel('Events, last 24 hours');
      const oom = await waitFor(() => {
        const found = document.querySelectorAll('[data-series="oom"][data-kind="bar"]');
        expect(found).toHaveLength(1);
        return found[0];
      });
      expect(events.getByRole('button', { name: 'Show or hide Out of memory' })).toBeTruthy();
      fireEvent.click(oom);
      await waitFor(() => expect(query().get('tab')).toBe('system'));
      // The hour of the bar started 4620 s ago (an hour and 17 minutes)
      expect(query().get('evsince')).toBe('4620');
      // The list asks the engine for that period and the period is offered
      await waitFor(() => expect(fake.state.requests.some(r => r.path.includes('/events?') && r.path.includes('since=4620'))).toBe(true));
      expect(await screen.findByRole('combobox', { name: 'Period' })).toBeTruthy();
    });

    it('says so when there were no events', async () => {
      await renderAt('/', { eventsSummary: { ...EVENTS_SUMMARY, buckets: EVENTS_SUMMARY.buckets.map(b => ({ ...b, start: 0, die: 0, oom: 0, restart: 0, health_status: 0 })), containers: [] } });
      expect(await (await panel('Events, last 24 hours')).findByText('No container events in the last 24 hours')).toBeTruthy();
      expect((await panel('Restarts and out-of-memory kills')).getByText('No restarts or out-of-memory kills in the last 24 hours')).toBeTruthy();
    });

    it('says so on a server without the events summary', async () => {
      await renderAt('/', { override: { 'GET /events/summary': noRoute } });
      expect(await (await panel('Events, last 24 hours')).findByText(/does not count events yet/)).toBeTruthy();
      expect((await panel('Restarts and out-of-memory kills')).getByText(/does not count events yet/)).toBeTruthy();
    });

    it('lists the containers that restarted or were killed for memory, each opening the container', async () => {
      await renderAt('/');
      const restarts = await panel('Restarts and out-of-memory kills');
      const row = (await restarts.findByText('db')).closest('tr') as HTMLElement;
      expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(['db', '2', '3', '1']);
      // web has no counted restart, death or kill
      expect(restarts.queryByText('web')).toBeNull();
      fireEvent.click(restarts.getByRole('button', { name: 'Open db' }));
      await waitFor(() => expect(query().get('container')).toBe(DB.id));
    });
  });

  describe('live refresh', () => {
    const setVisibility = (state: 'visible' | 'hidden') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    afterEach(() => { Reflect.deleteProperty(document, 'visibilityState'); });

    it('refreshes the stats, the containers and the history on their own intervals', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const docker = await renderAt('/');
      await screen.findByTestId('docker-overview');
      await waitFor(() => expect(historyCalls(docker)).toHaveLength(1));
      const count = (route: string) => docker.calls.to('GET', route).length;
      const before = { stats: count('/stats'), history: count('/stats/history'), events: count('/events/summary'), df: count('/df') };
      await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
      expect(count('/stats')).toBeGreaterThanOrEqual(before.stats + 3);
      expect(count('/stats/history')).toBe(before.history + 1);
      // Events and disk usage are slower
      expect(count('/events/summary')).toBe(before.events);
      expect(count('/df')).toBe(before.df);
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(count('/events/summary')).toBe(before.events + 1);
      expect(count('/df')).toBe(before.df + 1);
    });

    it('asks for the history no faster than the sampler samples', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const docker = await renderAt('/', { history: { ...HISTORY, intervalSeconds: 120 } });
      await waitFor(() => expect(historyCalls(docker)).toHaveLength(1));
      await act(async () => { await vi.advanceTimersByTimeAsync(100_000); });
      expect(historyCalls(docker)).toHaveLength(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(25_000); });
      expect(historyCalls(docker)).toHaveLength(2);
    });

    it('stops while the browser tab is hidden and refreshes at once when it is visible again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const docker = await renderAt('/');
      await waitFor(() => expect(historyCalls(docker)).toHaveLength(1));
      setVisibility('hidden');
      const frozen = docker.calls.list.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
      expect(docker.calls.list.length).toBe(frozen);
      setVisibility('visible');
      await waitFor(() => expect(docker.calls.list.length).toBeGreaterThan(frozen));
      expect(historyCalls(docker).length).toBe(2);
    });
  });

  it('shows the unreachable host instead of the tab, and the host switcher keeps working', async () => {
    await renderAt('/', { hosts: [{ name: 'local', endpoint: 'unix:///var/run/docker.sock', default: true, reachable: false, error: 'down' }] });
    expect(await screen.findByTestId('host-unreachable')).toBeTruthy();
    expect(screen.queryByTestId('docker-overview')).toBeNull();
  });

  it('asks every route of the selected host', async () => {
    const docker = await renderAt('/?host=remote', {
      hosts: [
        { name: 'local', endpoint: 'unix:///var/run/docker.sock', default: true, reachable: true },
        { name: 'remote', endpoint: 'tcp://10.0.0.2:2375', default: false, reachable: true },
      ],
    });
    await screen.findByTestId('docker-overview');
    await waitFor(() => expect(historyCalls(docker)).toHaveLength(1));
    for (const route of ['/stats/history', '/events/summary', '/info', '/df', '/stats']) {
      expect(docker.calls.to('GET', route)[0].path, route).toContain('host=remote');
    }
  });
});
