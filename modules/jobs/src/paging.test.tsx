// @vitest-environment jsdom
/** Server paging of the jobs list, a job's runs and a run's log lines, and the Overview count. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { createHarness, json } from './testHarness';
import { getAllJobs, getJobsPage } from './api';
import { bindFetch } from './client';
import { resetJobFilterSupport } from './useJobFilterSupport';

const job = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `job-${i}`, name: `Job ${String(i).padStart(2, '0')}`, description: '', group: i % 2 ? 'mail' : 'rates', status: 'active', schedule: null,
  interval: 60_000, enabled: true, lastRunAt: null, nextRunAt: null, lastRunDuration: null, overlapPolicy: 'skip', timeout: null, maxRetries: 0,
  tags: i % 3 === 0 ? ['bank'] : [], ...extra,
});
const many = (count: number) => Array.from({ length: count }, (_, i) => job(i + 1));

const pageOf = <T,>(items: T[], query: URLSearchParams) => {
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page') ?? 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
};

interface Opts {
  jobs?: ReturnType<typeof job>[];
  /** Answer the list the old way (every job, no paging). */
  unpaged?: boolean;
  runs?: Record<string, unknown>[];
  lines?: Record<string, unknown>[];
}

/** A server that pages like the Node server does: page and size, q/status/tag/group before paging, by name. */
function pagingServer({ jobs = [], unpaged = false, runs = [], lines = [] }: Opts = {}) {
  const harness = createHarness();
  const calls: string[] = [];
  harness.fetch.mockImplementation(async (path: string) => {
    calls.push(path);
    const url = new URL(path, 'http://x');
    harness.requests.push(url.pathname);
    const q = url.searchParams;
    if (url.pathname === '/api/v1/qcli/jobs') {
      if (unpaged || !q.has('page')) return json(jobs);
      const needle = (q.get('q') ?? '').toLowerCase();
      const tags = q.getAll('tag');
      const found = jobs
        .filter(j => !needle || [j.id, j.name, j.group].some(v => v.toLowerCase().includes(needle)))
        .filter(j => !q.get('status') || j.status === q.get('status'))
        .filter(j => !q.get('group') || j.group === q.get('group'))
        .filter(j => tags.every(tag => j.tags.includes(tag)))
        .sort((a, b) => a.name.localeCompare(b.name));
      return json(pageOf(found, q));
    }
    if (url.pathname === '/api/v1/qcli/jobs/job-1') return json(job(1));
    if (url.pathname === '/api/v1/qcli/jobs/job-1/history') {
      const limit = Number(q.get('limit') ?? 20);
      const offset = Number(q.get('offset') ?? 0);
      return json({ items: runs.slice(offset, offset + limit), total: runs.length, limit, offset });
    }
    if (url.pathname.startsWith('/api/v1/qcli/jobs/job-1/history/')) {
      return q.has('page') ? json(pageOf(lines, q)) : json({ id: 'r0', jobId: 'job-1', logs: lines });
    }
    return json([]);
  });
  const jobsCalls = () => calls.filter(c => c.startsWith('/api/v1/qcli/jobs?')).map(c => new URLSearchParams(c.split('?')[1]));
  // The table's requests; the filters' choices and counts read every job in pages of 100
  const tableCalls = () => jobsCalls().filter(p => p.get('size') !== '100');
  return { harness, calls, jobsCalls, tableCalls };
}

let current: ReturnType<typeof createHarness> | undefined;
beforeEach(() => {
  resetJobFilterSupport();
  localStorage.clear();
});
afterEach(() => {
  current?.close();
  current = undefined;
  cleanup();
});

const open = async (server: ReturnType<typeof pagingServer>, to = '/') => {
  current = server.harness;
  await server.harness.open(to);
};

describe('jobs list paging', () => {
  it('asks for page 1 of 20, pages on the pager and keeps page and size in the URL', async () => {
    const server = pagingServer({ jobs: many(45) });
    await open(server);
    expect(await screen.findByText('Job 01')).toBeTruthy();
    expect(screen.queryByText('Job 21')).toBeNull();
    const first = server.tableCalls()[0];
    expect([first.get('page'), first.get('size')]).toEqual(['1', '20']);
    expect(screen.getByText('1–20 of 45')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Job 21')).toBeTruthy();
    expect(server.harness.path).toBe('/?page=2');
    expect(server.tableCalls().pop()!.get('page')).toBe('2');

    // The sizes offered are the ones the server accepts (at most 100)
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: '50' }));
    expect(await screen.findByText('Job 45')).toBeTruthy();
    expect(server.harness.path).toBe('/?size=50');
    expect(server.tableCalls().pop()!.get('size')).toBe('50');
  });

  it('sends the search to the server and starts over from the first page', async () => {
    const server = pagingServer({ jobs: many(45) });
    await open(server, '/?page=2');
    expect(await screen.findByText('Job 21')).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: /Search jobs/ }), { target: { value: 'job 4' } });
    await waitFor(() => expect(server.harness.path).toBe('/?q=job+4'));
    await waitFor(() => expect(server.tableCalls().some(p => p.get('q') === 'job 4' && p.get('page') === '1')).toBe(true));
    expect(await screen.findByText('Job 40')).toBeTruthy();
    // A search covers every job, not the loaded page
    expect(screen.queryByText('Job 21')).toBeNull();
  });

  it('sends the status, tag and group filters to the server and starts over from the first page', async () => {
    const server = pagingServer({ jobs: many(45) });
    await open(server, '/?page=2&status=active&tag=bank&group=rates');
    await waitFor(() => expect(server.tableCalls().some(p => p.get('status') === 'active' && p.getAll('tag').join() === 'bank' && p.get('group') === 'rates' && p.get('page') === '2')).toBe(true));
    // Every filter at once matches job 6, 12, ...: one page, so the page past the end moves back
    await waitFor(() => expect(server.harness.path).toBe('/?status=active&tag=bank&group=rates'));

    fireEvent.click(screen.getByRole('button', { name: /^Paused/ }));
    await waitFor(() => expect(server.harness.path).toContain('status=paused'));
    expect(server.harness.path).not.toContain('page=');
    expect(await screen.findByText(/No jobs match/)).toBeTruthy();
  });

  it('moves back to the last page when the page in the URL is past the end', async () => {
    const server = pagingServer({ jobs: many(45) });
    await open(server, '/?page=9');
    expect(await screen.findByText('Job 41')).toBeTruthy();
    expect(server.harness.path).toBe('/?page=3');
  });

  it('pages in the browser the answer of a server that does not page (every job)', async () => {
    const server = pagingServer({ jobs: many(45), unpaged: true });
    await open(server);
    expect(await screen.findByText('Job 01')).toBeTruthy();
    expect(screen.queryByText('Job 21')).toBeNull();
    expect(screen.getByText('1–20 of 45')).toBeTruthy();
    expect(server.tableCalls()[0].get('page')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Job 21')).toBeTruthy();
  });

  it('shows no pager when everything fits on a page', async () => {
    const server = pagingServer({ jobs: many(5) });
    await open(server);
    expect(await screen.findByText('Job 05')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});

describe('job api paging helpers', () => {
  it('filters and cuts an unpaged answer like the server would', async () => {
    const server = pagingServer({ jobs: many(30), unpaged: true });
    current = server.harness;
    bindFetch((path, init) => server.harness.fetch(path, init));
    const page = await getJobsPage({ page: 2, size: 5, q: 'job', group: 'rates', tags: [] });
    expect(page.total).toBe(15);
    expect(page.items.map(j => j.id)).toEqual(['job-12', 'job-14', 'job-16', 'job-18', 'job-20']);
  });

  it('reads every job in pages of 100 (for the palette and the filters)', async () => {
    const server = pagingServer({ jobs: many(150) });
    current = server.harness;
    bindFetch((path, init) => server.harness.fetch(path, init));
    const all = await getAllJobs();
    expect(all).toHaveLength(150);
    expect(server.jobsCalls().map(p => [p.get('page'), p.get('size')])).toEqual([['1', '100'], ['2', '100']]);
  });
});

describe('Overview count', () => {
  it('asks for one row and shows the total', async () => {
    const server = pagingServer({ jobs: many(45) });
    current = server.harness;
    const card = (extension as ConsoleExtension).overview!.cards!.find(c => c.id === 'active-jobs')!;
    const host = document.createElement('div');
    document.body.appendChild(host);
    let off: void | (() => void);
    await act(async () => { off = await card.mount(host, server.harness.context()); });
    await waitFor(() => expect(within(host).getByText('45')).toBeTruthy());
    expect(server.jobsCalls().map(p => p.get('size'))).toEqual(['1']);
    act(() => { if (typeof off === 'function') off(); });
    host.remove();
  });
});

describe('job runs and logs paging', () => {
  const runs = Array.from({ length: 45 }, (_, i) => ({
    id: `r${i}`, jobId: 'job-1', jobName: 'Job 01', status: 'completed', startedAt: new Date(Date.now() - i * 60_000).toISOString(),
    completedAt: null, duration: 5 + i, error: null, triggerType: 'schedule', logs: [],
  }));
  const lines = Array.from({ length: 45 }, (_, i) => ({ timestamp: '2026-12-15T10:00:00Z', level: 'INFO', message: `log line ${i}` }));
  const historyCalls = (server: ReturnType<typeof pagingServer>) =>
    server.calls.filter(c => c.startsWith('/api/v1/qcli/jobs/job-1/history?')).map(c => new URLSearchParams(c.split('?')[1]));

  it('pages a job\'s runs with the shared pager, page and size in the URL', async () => {
    const server = pagingServer({ jobs: many(1), runs });
    await open(server, '/job-1');
    expect(await screen.findByText('1–20 of 45')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(historyCalls(server).some(p => p.get('limit') === '20' && p.get('offset') === '20')).toBe(true));
    expect(server.harness.path).toBe('/job-1?runpage=2');
    expect(await screen.findByText('21–40 of 45')).toBeTruthy();

    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(server.harness.path).toBe('/job-1?runsize=50'));
    await waitFor(() => expect(historyCalls(server).some(p => p.get('limit') === '50' && p.get('offset') === '0')).toBe(true));
  });

  it('moves a job\'s runs back to the last page when the page in the URL is past the end', async () => {
    const server = pagingServer({ jobs: many(1), runs });
    await open(server, '/job-1?runpage=9');
    await waitFor(() => expect(server.harness.path).toBe('/job-1?runpage=3'));
  });

  it('pages the log lines of a run when its row is clicked', async () => {
    const server = pagingServer({ jobs: many(1), runs, lines });
    await open(server, '/job-1');
    const row = (await screen.findAllByRole('row')).find(r => within(r).queryByText('completed'))!;
    await act(async () => { fireEvent.click(row); });
    expect(await screen.findByText(/log line 0\b/)).toBeTruthy();
    expect(screen.queryByText(/log line 20\b/)).toBeNull();
    const logCalls = () => server.calls.filter(c => /\/history\/r\d+\?/.test(c));
    expect(logCalls()[0]).toMatch(/history\/r0\?page=1&size=20$/);

    // The runs' pager comes first, the log lines' second
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[1]);
    expect(await screen.findByText(/log line 20\b/)).toBeTruthy();
    expect(logCalls().pop()).toMatch(/history\/r0\?page=2&size=20$/);
  });
});
