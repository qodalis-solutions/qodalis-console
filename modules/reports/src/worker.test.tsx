// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension, ExtensionApi } from '@qodalis/console-kit';
import extension from './index';
import { getCapabilities, offeredFormats, requestExport, type RunStatus } from './api';
import { watchRun } from './runWatch';
import { runOf, SALES, reportsServer, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

const PDF = [{ format: 'pdf', title: 'PDF' }];
const status = (runId: string, s: Partial<RunStatus>) => json({ runId, reportId: 'sales', kind: 'export', ...s });
const FILE = { format: 'pdf', name: 'sales.pdf', size: 4, url: '/files/sales.pdf' };

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
});
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function renderPage(path: string, options: Options = {}) {
  const reports = reportsServer(options);
  fake = fakeConsole('reports', { server: reports.server, permissions: ['*'], path });
  unmount = await mountExtension(module, fake.context);
  return reports;
}
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const polls = (r: Awaited<ReturnType<typeof renderPage>>, runId: string) => r.calls.filter(c => c.method === 'GET' && c.path.endsWith(`/reports/runs/${runId}`));
const notices = () => fake.state.notices.map(n => n.message);

describe('capabilities and requests (api)', () => {
  it('offers the formats of the server, then those only a worker has, marked', () => {
    const csv = { format: 'csv', title: 'CSV' };
    expect(offeredFormats({ formats: [csv, PDF[0]], queuedFormats: PDF })).toEqual([csv, PDF[0]]);
    expect(offeredFormats({ formats: [csv], queuedFormats: PDF })).toEqual([csv, { ...PDF[0], worker: true }]);
    expect(offeredFormats({ formats: [csv], queuedFormats: [] })).toEqual([csv]);
  });

  it('reads queuedFormats as names or objects, and is empty on an older server', async () => {
    const api = (reports: unknown) => ({ get: async () => ({ reports }) }) as unknown as ExtensionApi;
    expect((await getCapabilities(api({ formats: [], queuedFormats: ['pdf'], timeoutSeconds: 90 }))).queuedFormats).toEqual([{ format: 'pdf', title: 'PDF' }]);
    expect((await getCapabilities(api({ formats: [], queuedFormats: PDF }))).queuedFormats).toEqual(PDF);
    const old = await getCapabilities(api({ formats: [] }));
    expect(old.queuedFormats).toEqual([]);
    expect(old.timeoutSeconds).toBe(60);
  });

  it('answers a 202 as queued and a 200 as the file', async () => {
    const queued = await requestExport(async () => json({ runId: 'r9', status: 'queued', format: 'pdf' }, 202), '/x', 'f.pdf');
    expect(queued).toEqual({ queued: { runId: 'r9', format: 'pdf' } });
    const file = await requestExport(async () => new Response('a', { headers: { 'Content-Disposition': 'attachment; filename="a.csv"' } }), '/x', 'f.csv');
    expect('blob' in file && file.name).toBe('a.csv');
  });
});

describe('watchRun', () => {
  const apiOf = (answers: RunStatus['status'][]) => {
    let n = 0;
    return { get: vi.fn(async () => ({ runId: 'r', status: answers[Math.min(n++, answers.length - 1)] })) } as unknown as ExtensionApi & { get: ReturnType<typeof vi.fn> };
  };

  it('polls every 2 s until the run is done', async () => {
    const api = apiOf(['queued', 'running', 'done']);
    const w = watchRun(api, 'r', { limitMs: 60000 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(api.get).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await w.result).toMatchObject({ outcome: 'done' });
    expect(api.get).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('gives up after the limit', async () => {
    const api = apiOf(['running']);
    const w = watchRun(api, 'r', { limitMs: 6000 });
    await vi.advanceTimersByTimeAsync(20000);
    expect(await w.result).toEqual({ outcome: 'timeout' });
    expect(api.get).toHaveBeenCalledTimes(3);
  });

  it('does not poll while the page is hidden and carries on when it is shown', async () => {
    const api = apiOf(['running', 'running', 'done']);
    let hidden = true;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const w = watchRun(api, 'r', { limitMs: 60000 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(api.get).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await w.result).toMatchObject({ outcome: 'done' });
  });

  it('stops on an answer that will not change (404) and when cancelled', async () => {
    const gone = { get: vi.fn(async () => { throw Object.assign(new (await import('@qodalis/console-kit')).ApiError(404, 'not found')); }) } as unknown as ExtensionApi;
    const w = watchRun(gone, 'r', { limitMs: 60000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await w.result).toMatchObject({ outcome: 'error' });
    const api = apiOf(['running']);
    const c = watchRun(api, 'r', { limitMs: 60000 });
    c.cancel();
    await vi.advanceTimersByTimeAsync(10000);
    expect(await c.result).toEqual({ outcome: 'cancelled' });
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('export handed to the worker', () => {
  const queued = () => json({ runId: 'q1', reportId: 'sales', status: 'queued', format: 'pdf' }, 202);

  async function exportPdf(options: Options) {
    const r = await renderPage('/sales', { caps: { queuedFormats: PDF, formats: [{ format: 'csv', title: 'CSV' }] }, ...options });
    await screen.findByText('Sign-ups per day');
    const saved: string[] = [];
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    return { r, saved };
  }

  it('offers a worker-only format with a hint', async () => {
    await renderPage('/sales', { caps: { queuedFormats: PDF, formats: [{ format: 'csv', title: 'CSV' }] } });
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    expect(await screen.findByRole('menuitem', { name: 'CSV' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /PDF · runs in the worker/ })).toBeTruthy();
  });

  it('shows the progress, polls every 2 s and downloads the file when it is done', async () => {
    const { r, saved } = await exportPdf({
      export: queued(),
      runStatus: (id, n) => (n < 3 ? status(id, { status: n === 1 ? 'queued' : 'running' }) : status(id, { status: 'done', file: FILE })),
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF/ }));
    expect(await screen.findByText('Preparing PDF… (in the worker)')).toBeTruthy();
    expect(r.calls.some(c => c.path.includes('format=pdf'))).toBe(true);
    await tick(2000);
    expect(polls(r, 'q1')).toHaveLength(1);
    await tick(2000);
    expect(polls(r, 'q1')).toHaveLength(2);
    expect(saved).toEqual([]);
    await tick(2000);
    await waitFor(() => expect(saved).toEqual(['sales.pdf']));
    expect(notices()).toContain('Saved sales.pdf');
    expect(screen.queryByText('Preparing PDF… (in the worker)')).toBeNull();
    await tick(10000);
    expect(polls(r, 'q1')).toHaveLength(3);
  });

  it('shows the error of a failed export', async () => {
    await exportPdf({ export: queued(), runStatus: id => status(id, { status: 'failed', error: { code: 'render_failed', message: 'Chromium crashed' } }) });
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF/ }));
    await tick(2000);
    await waitFor(() => expect(notices()).toContain('Export failed: Chromium crashed'));
    expect(screen.queryByText('Preparing PDF… (in the worker)')).toBeNull();
  });

  it('gives up after the timeout plus 30 s and says the run id', async () => {
    const { r } = await exportPdf({ export: queued(), runStatus: id => status(id, { status: 'running' }) });
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF/ }));
    await tick(120000);
    expect(notices().some(m => m.includes('q1') && m.includes('PDF'))).toBe(true);
    expect(polls(r, 'q1')).toHaveLength(45);
    expect(screen.queryByText('Preparing PDF… (in the worker)')).toBeNull();
  });

  it('follows several exports at once', async () => {
    let n = 0;
    const { r, saved } = await exportPdf({
      export: () => json({ runId: `q${++n}`, reportId: 'sales', status: 'queued', format: 'pdf' }, 202),
      runStatus: id => (id === 'q1' ? status(id, { status: 'done', file: { ...FILE, name: 'one.pdf', url: '/files/one.pdf' } }) : status(id, { status: 'done', file: { ...FILE, name: 'two.pdf', url: '/files/two.pdf' } })),
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF/ }));
    await waitFor(() => expect(screen.getAllByText('Preparing PDF… (in the worker)')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF/ }));
    await waitFor(() => expect(screen.getAllByText('Preparing PDF… (in the worker)')).toHaveLength(2));
    await tick(2000);
    await waitFor(() => expect(saved.sort()).toEqual(['one.pdf', 'two.pdf']));
    expect(polls(r, 'q1')).toHaveLength(1);
    expect(polls(r, 'q2')).toHaveLength(1);
  });

  it('keeps a 200 answer as a plain download (older servers)', async () => {
    const { saved } = await exportPdf({ caps: { queuedFormats: [] } });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(saved).toEqual(['sales-2026-03-04-1000.csv']));
  });
});

describe('run now handed to the worker', () => {
  const run = async (options: Options) => {
    const r = await renderPage('/sales?tab=schedules', options);
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Run now Weekly sales' }));
    await waitFor(() => expect(r.calls.some(c => c.path.endsWith('/run-now'))).toBe(true));
    return r;
  };
  const accepted = () => json({ queued: true, job: 'reports:schedule:s1', runId: 'w1' }, 202);

  it('says it is queued, polls the run and shows the outcome', async () => {
    const r = await run({ runNow: accepted(), runStatus: (id, n) => status(id, { kind: 'schedule', status: n < 2 ? 'running' : 'done' }) });
    await waitFor(() => expect(notices()).toContain('Queued: runs in the worker (Weekly sales)'));
    await tick(4000);
    await waitFor(() => expect(notices()).toContain('Weekly sales finished'));
    expect(polls(r, 'w1')).toHaveLength(2);
    // the schedules list was loaded again when it ended
    expect(r.calls.filter(c => c.method === 'GET' && c.path.includes('/sales/schedules')).length).toBeGreaterThan(1);
  });

  it('shows how a failed run ended', async () => {
    await run({ runNow: accepted(), runStatus: id => status(id, { kind: 'schedule', status: 'failed', error: { code: 'schedule_running', message: 'already running' } }) });
    await tick(2000);
    await waitFor(() => expect(notices()).toContain('Weekly sales failed: already running'));
  });

  it('keeps the older answer (200: the run) as it was', async () => {
    const r = await run({});
    await waitFor(() => expect(notices()).toContain('Started Weekly sales'));
    await tick(10000);
    expect(r.calls.some(c => c.path.includes('/reports/runs/'))).toBe(false);
  });
});

describe('runs tab with pending work', () => {
  const pending = (id: string, status: 'queued' | 'running' | 'completed') => {
    const run = runOf(SALES, {}, [], id);
    return { id: run.id, reportId: run.reportId, reportVersion: run.reportVersion, reportTitle: run.reportTitle, params: run.params, timeZone: run.timeZone, startedAt: run.startedAt, duration: run.duration, files: run.files, status, trigger: 'export' as const, rowsKept: false };
  };

  it('badges queued and running runs and refreshes the list while any is pending', async () => {
    const options: Options = { runs: [pending('a', 'queued'), pending('b', 'running')] };
    const r = await renderPage('/sales?tab=runs', options);
    expect(await screen.findByText('Queued')).toBeTruthy();
    expect(screen.getByText('Running')).toBeTruthy();
    expect((screen.getAllByRole('button', { name: /^Open/ })[0] as HTMLButtonElement).disabled).toBe(true);
    const loads = () => r.calls.filter(c => c.method === 'GET' && c.path.includes('/sales/runs')).length;
    const before = loads();
    await tick(2000);
    expect(loads()).toBeGreaterThan(before);
    options.runs = [pending('a', 'completed'), pending('b', 'completed')];
    await tick(2000);
    await waitFor(() => expect(screen.queryByText('Queued')).toBeNull());
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0);
    const settled = loads();
    await tick(10000);
    expect(loads()).toBe(settled);
  });
});
