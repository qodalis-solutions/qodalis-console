// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FLOWS, flowsServer, runOf, type Options } from './test/fixtures';
import type { FlowStats } from './types';

// A test can make the poller fast (the real one waits 30 s, and 10 s between two asks caused by events)
const timing = vi.hoisted(() => ({ pollMs: undefined as number | undefined, minGapMs: undefined as number | undefined }));
vi.mock('./statsLoader', async importOriginal => {
  const original = await importOriginal<typeof import('./statsLoader')>();
  return { ...original, startStatsLoader: (load: () => Promise<boolean>) => original.startStatsLoader(load, { ...(timing.pollMs ? { pollMs: timing.pollMs } : {}), ...(timing.minGapMs !== undefined ? { minGapMs: timing.minGapMs } : {}) }) };
});

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  timing.pollMs = undefined;
  timing.minGapMs = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const STATS: FlowStats = {
  range: '24h',
  from: '2026-12-25T10:00:00.000Z',
  to: '2026-12-26T10:00:00.000Z',
  bucketSeconds: 3600,
  flows: { total: 12, enabled: 9 },
  now: { running: 2, waiting: 5, queued: 1, waitingSince: '2026-12-26T08:12:00.000Z' },
  runs: { total: 340, completed: 301, failed: 21, timedOut: 3, cancelled: 8, active: 7 },
  durationMs: { avg: 840, p95: 4100, max: 61000, sample: 333 },
  buckets: [
    { at: '2026-12-25T10:00:00.000Z', started: 14, completed: 12, failed: 1 },
    { at: '2026-12-25T11:00:00.000Z', started: 3, completed: 3, failed: 0 },
  ],
  topFlows: [
    { flowId: 'id-big-orders', flowName: 'big-orders', runs: 120, failed: 4, avgMs: 610, lastRunAt: '2026-12-26T09:30:00.000Z' },
    { flowId: 'id-nightly', flowName: 'nightly-report', runs: 30, failed: 0, avgMs: null, lastRunAt: null },
  ],
  failing: [{ flowId: 'id-nightly', flowName: 'nightly-report', failed: 9, lastFailedAt: '2026-12-26T09:00:00.000Z', lastError: 'step_failed' }],
};
const EMPTY: FlowStats = {
  ...STATS,
  flows: { total: 0, enabled: 0 },
  now: { running: 0, waiting: 0, queued: 0, waitingSince: null },
  runs: { total: 0, completed: 0, failed: 0, timedOut: 0, cancelled: 0, active: 0 },
  durationMs: { avg: null, p95: null, max: null, sample: 0 },
  buckets: STATS.buckets.map(b => ({ at: b.at, started: 0, completed: 0, failed: 0 })),
  topFlows: [],
  failing: [],
};

interface Setup extends Options {
  /** The answer for a range (default: STATS with the asked range). */
  stats?: (range: string) => FlowStats;
  /** Answers the request with this status instead (and what it says). */
  failWith?: { current: number | null };
  delay?: { current: Promise<void> | null };
}

async function renderPage(path: string, setup: Setup = {}, permissions = ['*']) {
  const base = flowsServer(setup);
  const statsCalls: string[] = [];
  const server = async (p: string, init?: RequestInit) => {
    if (p.startsWith('/api/v1/qcli/flows/stats')) {
      statsCalls.push(p);
      if (setup.delay?.current) await setup.delay.current;
      if (setup.failWith?.current) return json({ error: 'boom', message: 'The server is down' }, setup.failWith.current);
      const range = new URLSearchParams(p.split('?')[1]).get('range') ?? '24h';
      return json({ ...(setup.stats?.(range) ?? STATS), range });
    }
    return base.server(p, init);
  };
  const fake = fakeConsole('flows', { server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return { fake, base, statsCalls };
}

const tile = (id: string) => screen.getByTestId(id);
const valueOf = (id: string) => within(tile(id)).getByTestId('tile-value').textContent;
const hrefOf = (id: string) => (tile(id) as HTMLAnchorElement).getAttribute('href');

describe('flows overview', () => {
  it('asks the stats with the range of the URL, 24 h without one', async () => {
    const a = await renderPage('/overview?range=7d');
    await screen.findByTestId('flows-tiles');
    expect(a.statsCalls).toEqual(['/api/v1/qcli/flows/stats?range=7d']);
    unmount?.();
    cleanup();
    const b = await renderPage('/overview');
    await screen.findByTestId('flows-tiles');
    expect(b.statsCalls).toEqual(['/api/v1/qcli/flows/stats?range=24h']);
  });

  it('the range switch changes the URL and asks again with the new range', async () => {
    const s = await renderPage('/overview?range=1h');
    await screen.findByTestId('flows-tiles');
    expect(screen.getByRole('button', { name: '1 hour' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => expect(s.fake.state.path).toContain('range=7d'));
    await waitFor(() => expect(s.statsCalls).toContain('/api/v1/qcli/flows/stats?range=7d'));
    await waitFor(() => expect(screen.getByRole('button', { name: '7 days' }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('the tiles show the numbers and lead to the right pages', async () => {
    await renderPage('/overview', {}, ['flows:read', 'flows:tasks']);
    await screen.findByTestId('flows-tiles');
    expect(valueOf('tile-enabled')).toBe('9');
    expect(tile('tile-enabled').textContent).toContain('of 12');
    expect(hrefOf('tile-enabled')).toBe('/x/flows/?enabled=true');
    expect(valueOf('tile-running')).toBe('2');
    expect(tile('tile-running').textContent).toContain('1 queued');
    expect(hrefOf('tile-running')).toBe('/x/flows/runs?rstatus=running');
    expect(valueOf('tile-waiting')).toBe('5');
    expect(tile('tile-waiting').textContent).toContain('oldest since');
    expect(within(tile('tile-waiting')).getByTestId('tile-value').getAttribute('title')).toBeTruthy();
    expect(hrefOf('tile-waiting')).toBe('/x/flows/runs?rstatus=waiting');
    expect(valueOf('tile-runs')).toBe('340');
    expect(tile('tile-runs').textContent).toContain('7 active');
    expect(hrefOf('tile-runs')).toBe(`/x/flows/runs?rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}`);
    // (21 + 3) of (301 + 21 + 3 + 8) finished runs
    expect(valueOf('tile-failed')).toBe('7.2%');
    expect(tile('tile-failed').textContent).toContain('24 of 333 finished runs');
    expect(hrefOf('tile-failed')).toBe(`/x/flows/runs?rstatus=failed%2Ctimed_out&rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}`);
    expect(valueOf('tile-duration')).toBe('840 ms');
    expect(tile('tile-duration').textContent).toContain('p95 4.1 s');
    expect(tile('tile-duration').tagName).toBe('DIV');
    await waitFor(() => expect(valueOf('tile-tasks')).toBe('0'));
    expect(hrefOf('tile-tasks')).toBe('/x/flows/tasks');
  });

  it('a click on a tile navigates inside the page', async () => {
    const s = await renderPage('/overview');
    await screen.findByTestId('flows-tiles');
    fireEvent.click(tile('tile-failed'));
    expect(s.fake.state.path).toBe(`/runs?rstatus=failed%2Ctimed_out&rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}`);
  });

  it('the tasks tile is only there with flows:tasks', async () => {
    await renderPage('/overview', {}, ['flows:read']);
    await screen.findByTestId('flows-tiles');
    expect(screen.queryByTestId('tile-tasks')).toBeNull();
  });

  it('an empty answer shows dashes and says what would fill the chart and the tables', async () => {
    await renderPage('/overview', { stats: () => EMPTY });
    await screen.findByTestId('flows-tiles');
    expect(valueOf('tile-failed')).toBe('—');
    expect(tile('tile-failed').textContent).toContain('no run finished');
    expect(valueOf('tile-duration')).toBe('—');
    expect(tile('tile-duration').textContent).not.toContain('p95');
    expect(valueOf('tile-running')).toBe('0');
    expect(screen.getByTestId('chart-empty').textContent).toContain('No run started');
    expect(screen.getByText(/No flow ran in this range/)).toBeTruthy();
    expect(screen.getByText(/No flow failed in this range/)).toBeTruthy();
    expect(screen.getByText(/No run is waiting/)).toBeTruthy();
  });

  it('draws the chart when runs started', async () => {
    await renderPage('/overview');
    await screen.findByTestId('flows-tiles');
    expect(screen.queryByTestId('chart-empty')).toBeNull();
    expect(screen.getAllByLabelText('Runs over time').length).toBeGreaterThan(0);
  });

  it('"Updated" is the time the answer arrived, not the end of the range', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-26T07:03:04.000Z').getTime());
    await renderPage('/overview', { stats: () => ({ ...STATS, to: '2026-12-26T11:00:00.000Z' }) });
    await screen.findByTestId('flows-tiles');
    // The seconds are the same in every time zone: 07:03:04 arrived, 11:00:00 is the end of the range
    expect(screen.getByText(/^Updated /).textContent).toMatch(/:03:04/);
    expect(screen.getByText(/^Updated /).textContent).not.toMatch(/:00:00/);
  });

  it('the tables list the flows, a null duration or time is a dash, rows are links', async () => {
    const s = await renderPage('/overview');
    await screen.findByTestId('flows-tiles');
    const top = within(screen.getByRole('region', { name: 'Most active flows' }));
    const big = top.getByRole('link', { name: 'big-orders' }).closest('tr') as HTMLElement;
    expect(big.textContent).toContain('120');
    expect(big.textContent).toContain('610 ms');
    expect(top.getByRole('link', { name: 'big-orders' }).getAttribute('href')).toBe('/x/flows/id-big-orders');
    const nightly = top.getByRole('link', { name: 'nightly-report' }).closest('tr') as HTMLElement;
    expect(nightly.textContent).toContain('—');

    const failing = within(screen.getByRole('region', { name: 'Failing flows' }));
    const row = failing.getByRole('link', { name: 'nightly-report' }).closest('tr') as HTMLElement;
    expect(row.textContent).toContain('9');
    expect(row.textContent).toContain('step_failed');
    expect(failing.getByRole('link', { name: 'nightly-report' }).getAttribute('href')).toBe(`/x/flows/runs?rflow=id-nightly&rstatus=failed%2Ctimed_out&rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}`);
    fireEvent.click(top.getByRole('link', { name: 'nightly-report' }));
    expect(s.fake.state.path).toBe('/id-nightly');
  });

  it('a row of a flow that was renamed or deleted links by flow id, never by name', async () => {
    const s = await renderPage('/overview', { stats: () => ({ ...STATS, failing: [{ flowId: 'id-old', flowName: 'twin', failed: 2, lastFailedAt: null, lastError: null }] }) });
    await screen.findByTestId('flows-tiles');
    const failing = within(screen.getByRole('region', { name: 'Failing flows' }));
    const href = `/x/flows/runs?rflow=id-old&rstatus=failed%2Ctimed_out&rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}`;
    expect(failing.getByRole('link', { name: 'twin' }).getAttribute('href')).toBe(href);
    fireEvent.click(failing.getByRole('link', { name: 'twin' }).closest('tr') as HTMLElement);
    expect(s.fake.state.path).toBe(href.replace('/x/flows', ''));
  });

  it('"Waiting longest" asks five runs by the time they wait and a row opens the run', async () => {
    const runs = Array.from({ length: 7 }, (_, i) => runOf(`w${i}`, { status: 'waiting', waitingFor: { kind: 'timer', since: '2026-12-26T08:00:00Z' } }));
    const s = await renderPage('/overview', { runs });
    await screen.findByTestId('flows-tiles');
    const panel = within(screen.getByRole('region', { name: 'Waiting longest' }));
    await waitFor(() => expect(panel.getAllByRole('link', { name: /Open run/ })).toHaveLength(5));
    const call = s.base.calls.find(c => c.path.startsWith('/api/v1/qcli/flows/runs'))!;
    expect(call.path).toContain('sort=waiting');
    expect(call.path).toContain('size=5');
    const link = panel.getByRole('link', { name: 'Open run w0' });
    expect(link.getAttribute('href')).toBe('/x/flows/runs?run=w0');
    fireEvent.click(link);
    expect(s.fake.state.path).toBe('/runs?run=w0');
  });

  it('events do not make a second request within 10 s, and never one on top of another', async () => {
    const delay = { current: null as Promise<void> | null };
    const s = await renderPage('/overview', { delay });
    await screen.findByTestId('flows-tiles');
    expect(s.statsCalls).toHaveLength(1);
    for (let i = 0; i < 10; i++) s.fake.emit({ type: 'flow:run-completed' });
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(s.statsCalls).toHaveLength(1);
  });

  it('a failed first load says so with Retry', async () => {
    const failWith = { current: 500 as number | null };
    const s = await renderPage('/overview', { failWith });
    expect(await screen.findByText('The overview could not be loaded')).toBeTruthy();
    failWith.current = null;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await screen.findByTestId('flows-tiles');
    expect(s.statsCalls.length).toBe(2);
  });

  it('a failed reload keeps the last numbers with an inline error and Retry', async () => {
    timing.pollMs = 40;
    const failWith = { current: null as number | null };
    await renderPage('/overview', { failWith });
    await screen.findByTestId('flows-tiles');
    failWith.current = 500;
    const alert = await screen.findByTestId('overview-error');
    expect(alert.textContent).toContain('The numbers could not be refreshed');
    expect(valueOf('tile-runs')).toBe('340');
    failWith.current = null;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByTestId('overview-error')).toBeNull());
    expect(valueOf('tile-runs')).toBe('340');
  });

  it('events reload the numbers when the least wait is over', async () => {
    timing.minGapMs = 0;
    let runs = 340;
    const s = await renderPage('/overview', { stats: () => ({ ...STATS, runs: { ...STATS.runs, total: runs } }) });
    await screen.findByTestId('flows-tiles');
    runs = 341;
    s.fake.emit({ type: 'flow:run-started' });
    await waitFor(() => expect(valueOf('tile-runs')).toBe('341'));
    expect(s.statsCalls).toHaveLength(2);
  });

  it('without flows:read it shows the no-access state and asks nothing', async () => {
    const s = await renderPage('/overview', {}, ['flows:run']);
    expect(await screen.findByText(/flows:read/)).toBeTruthy();
    expect(s.statsCalls).toHaveLength(0);
  });

  it('the list has an Overview button first in its row and the page a link back', async () => {
    const s = await renderPage('/', { flows: FLOWS });
    const button = await screen.findByRole('button', { name: 'Overview' });
    const buttons = Array.from((button.parentElement as HTMLElement).querySelectorAll('button')).map(b => b.textContent);
    expect(buttons[0]).toBe('Overview');
    fireEvent.click(button);
    expect(s.fake.state.path).toBe('/overview');
    await screen.findByTestId('flows-overview');
    const back = await screen.findByRole('link', { name: 'Flows' });
    expect(back.getAttribute('href')).toBe('/x/flows');
  });

  it('the runs list filters by the time of the overview link', async () => {
    const s = await renderPage(`/runs?rfrom=${encodeURIComponent(STATS.from)}&rto=${encodeURIComponent(STATS.to)}&rstatus=failed%2Ctimed_out`, { runs: [] });
    await screen.findByTestId('runs-time-filter');
    const call = s.base.calls.find(c => c.path.startsWith('/api/v1/qcli/flows/runs'))!;
    const q = new URLSearchParams(call.path.split('?')[1]);
    expect(q.get('from')).toBe(STATS.from);
    expect(q.get('to')).toBe(STATS.to);
    expect(q.get('status')).toBe('failed,timed_out');
  });
});
