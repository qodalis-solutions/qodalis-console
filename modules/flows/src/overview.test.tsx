// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { LOCALES, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole } from '@qodalis/console-kit/testing';
import extension from './index';
import { messages } from './messages';
import { FLOWS, flow, flowsServer, runOf, type Options } from './test/fixtures';
import { startOfToday } from './overview';

const module = extension as ConsoleExtension;
const mounted: Array<() => void> = [];
afterEach(() => {
  act(() => mounted.splice(0).forEach(fn => fn()));
  cleanup();
  vi.useRealTimers();
});

const NOW = new Date();
const iso = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();
const today = startOfToday(NOW);
// Keeps "today" meaningful whatever the hour the suite runs at: runs at midnight + 1 minute are today, a day earlier are not
const atToday = (minutes: number) => new Date(Date.parse(today) + minutes * 60_000).toISOString();
const yesterday = new Date(Date.parse(today) - 3_600_000).toISOString();

function setup(options: Options = {}, permissions = ['*']) {
  const server = flowsServer(options);
  const fake = fakeConsole('flows', { server: server.server, permissions });
  return { server, fake };
}

async function mountCard(fake: ReturnType<typeof fakeConsole>) {
  const card = module.overview!.cards!.find(c => c.id === 'flows')!;
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => {
    const off = await card.mount(host, fake.context);
    mounted.push(() => {
      if (typeof off === 'function') off();
      host.remove();
    });
  });
  return host;
}

describe('overview card', () => {
  it('declares one full-width card "flows"', () => {
    expect(module.overview?.cards?.map(c => [c.id, c.size])).toEqual([['flows', 'full']]);
  });

  it('shows the enabled flows, today’s runs and today’s failures, counted by the server', async () => {
    const runs = [
      runOf('a', { createdAt: atToday(1) }), runOf('b', { createdAt: atToday(2), status: 'failed' }), runOf('c', { createdAt: atToday(3), status: 'timed_out' }),
      runOf('d', { createdAt: yesterday, status: 'failed' }),
    ];
    const { server, fake } = setup({ runs });
    const host = await mountCard(fake);
    await waitFor(() => expect(within(host).getByText('Runs today').parentElement!.textContent).toContain('3'));
    expect(within(host).getByText('Enabled flows').parentElement!.textContent).toContain(String(FLOWS.filter(f => f.enabled).length));
    expect(within(host).getByText('Failed today').parentElement!.textContent).toContain('2');
    // totals only: one row asked for, from local midnight
    const asked = server.calls.filter(c => c.path.includes('size=1'));
    expect(asked.some(c => /\?.*enabled=true/.test(c.path))).toBe(true);
    expect(asked.filter(c => c.path.includes('/runs?') && c.path.includes(`from=${encodeURIComponent(today)}`))).toHaveLength(3);
    expect(asked.some(c => c.path.includes('status=failed'))).toBe(true);
    expect(asked.some(c => c.path.includes('status=timed_out'))).toBe(true);
  });

  it('each number opens its page: the enabled flows, the runs, the failed runs', async () => {
    const { fake } = setup({ runs: [] });
    const host = await mountCard(fake);
    await waitFor(() => expect(within(host).getByText('Runs today')).toBeTruthy());
    fireEvent.click(within(host).getByRole('button', { name: /Enabled flows/ }));
    expect(fake.state.path).toBe('/?enabled=true');
    fireEvent.click(within(host).getByRole('button', { name: /Runs today/ }));
    expect(fake.state.path).toBe('/runs');
    fireEvent.click(within(host).getByRole('button', { name: /Failed today/ }));
    expect(fake.state.path).toBe('/runs?rstatus=failed,timed_out');
  });

  it('shows dashes when the numbers cannot be read', async () => {
    const { fake } = setup({ list: new Response('{}', { status: 500 }) });
    const host = await mountCard(fake);
    await waitFor(() => expect(within(host).getAllByText('—').length).toBeGreaterThan(0));
  });
});

const failedRun = (id: string, extra: Parameters<typeof runOf>[1] = {}) => runOf(id, { startedAt: extra.createdAt, ...extra });

describe('attention', () => {
  it('lists the flows whose runs failed in the last 24 hours, one item per flow, the most failing first, linking to its failed runs', async () => {
    const runs = [
      failedRun('1', { flowId: 'id-a', flowName: 'a-flow', status: 'failed', createdAt: iso(2) }),
      failedRun('2', { flowId: 'id-b', flowName: 'b-flow', status: 'failed', createdAt: iso(3) }),
      failedRun('3', { flowId: 'id-b', flowName: 'b-flow', status: 'timed_out', createdAt: iso(1) }),
      failedRun('4', { flowId: 'id-c', flowName: 'c-flow', status: 'failed', createdAt: iso(30) }),
      failedRun('5', { flowId: 'id-a', flowName: 'a-flow', status: 'completed', createdAt: iso(1) }),
    ];
    const { server, fake } = setup({ runs });
    const items = await module.overview!.attention!(fake.context);
    expect(items.map(i => [i.id, i.level, i.title, i.detail, i.path])).toEqual([
      ['id-b', 'error', 'b-flow', '2 failed runs in the last 24 hours', '/id-b?tab=runs&rstatus=failed,timed_out'],
      ['id-a', 'error', 'a-flow', '1 failed run in the last 24 hours', '/id-a?tab=runs&rstatus=failed,timed_out'],
    ]);
    expect(items[0].time).toBe(runs[2].createdAt);
    expect(server.calls.some(c => c.path.includes('status=failed') && c.path.includes('from='))).toBe(true);
  });

  it('has nothing when no run failed', async () => {
    const { fake } = setup({ runs: [failedRun('1')] });
    expect(await module.overview!.attention!(fake.context)).toEqual([]);
  });

  it('lists a definition source with an error, linking to the sources page, for flows:admin', async () => {
    const sources = [
      { id: 'files', title: 'Files', kind: 'directory', mode: 'code' as const, flows: 2, lastLoadedAt: iso(1) },
      { id: 'one', title: 'Team one', kind: 'directory', mode: 'code' as const, flows: 0, lastLoadedAt: iso(2), error: 'one/a.flow.yaml: line 3: unknown key foo' },
    ];
    const { server, fake } = setup({ sources });
    const items = await module.overview!.attention!(fake.context);
    expect(items).toEqual([{ id: 'source:one', level: 'error', title: 'Team one', detail: 'The source has an error: one/a.flow.yaml: line 3: unknown key foo', time: sources[1].lastLoadedAt, path: '/sources' }]);
    expect(server.calls.some(c => c.path.endsWith('/sources'))).toBe(true);
  });

  it('does not ask for the sources without flows:admin', async () => {
    const { server, fake } = setup({ sources: [{ id: 'one', title: 'Team one', kind: 'directory', mode: 'code', flows: 0, error: 'bad' }] }, ['flows:read']);
    expect(await module.overview!.attention!(fake.context)).toEqual([]);
    expect(server.calls.some(c => c.path.endsWith('/sources'))).toBe(false);
  });

  it('still lists the failing flows when the sources cannot be read', async () => {
    const { fake } = setup({ runs: [failedRun('1', { flowId: 'id-a', flowName: 'a-flow', status: 'failed', createdAt: iso(2) })] });
    const real = fake.context.fetch;
    fake.context.fetch = (path, init) => (String(path).endsWith('/sources') ? Promise.reject(new Error('boom')) : real(path, init));
    expect((await module.overview!.attention!(fake.context)).map(i => i.id)).toEqual(['id-a']);
  });

  it('shows at most ten flows', async () => {
    const runs = Array.from({ length: 14 }, (_, i) => failedRun(`r${i}`, { flowId: `id-f${i}`, flowName: `f${String(i).padStart(2, '0')}`, status: 'failed', createdAt: iso(1) }));
    const { fake } = setup({ runs });
    expect(await module.overview!.attention!(fake.context)).toHaveLength(10);
  });
});

describe('palette', () => {
  const entries = (fake: ReturnType<typeof fakeConsole>, query?: string) => (module.palette as unknown as (c: unknown, q?: string) => Promise<Array<{ id: string; label: string; hint?: string; path: string }>>)(fake.context, query);

  it('has an entry per flow, "Flow: <title>", sorted by name, opening its page', async () => {
    const { server, fake } = setup();
    const list = await entries(fake);
    expect(list.map(e => e.hint)).toEqual([...FLOWS.map(f => f.name)].sort());
    const big = list.find(e => e.hint === 'big-orders')!;
    expect(big).toMatchObject({ id: 'id-big-orders', label: 'Flow: Tell sales about big orders', path: '/id-big-orders' });
    expect(server.calls.some(c => c.path.includes('size=50'))).toBe(true);
  });

  it('asks for at most 50 flows and searches typed text on the server', async () => {
    const { server, fake } = setup({ flows: Array.from({ length: 60 }, (_, i) => flow(`f${String(i).padStart(2, '0')}`)) });
    const list = await entries(fake);
    expect(list).toHaveLength(50);
    await entries(fake, 'f5');
    expect(server.calls.some(c => c.path.includes('q=f5'))).toBe(true);
  });

  it('is empty when the flows cannot be listed', async () => {
    const { fake } = setup({ list: new Response('{}', { status: 500 }) });
    expect(await entries(fake)).toEqual([]);
  });

  it('uses the title’s name when a flow has no title', async () => {
    const { fake } = setup({ flows: [flow('plain', { title: '' })] });
    expect((await entries(fake))[0].label).toBe('Flow: plain');
  });
});

describe('texts', () => {
  it('has the overview, palette and sources texts in all 11 languages', () => {
    const keys = ['overview.enabled', 'overview.runsToday', 'overview.failedToday', 'overview.failing_other', 'palette.flow', 'sources.title', 'sources.reload'];
    for (const { code } of LOCALES) for (const key of keys) expect((messages.flows as Record<string, Record<string, string>>)[code][key], `${code} ${key}`).toBeTruthy();
  });
});
