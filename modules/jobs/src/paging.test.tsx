// @vitest-environment jsdom
/** Server paging of the jobs list, a job's runs and a run's log lines, and the Overview count. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { createHarness, json } from './testHarness';
import { getAllJobs, getJobRunsPage, getJobsPage } from './api';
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
  /** A server without `/jobs/facets` (404): the page counts and picks from every job. */
  noFacets?: boolean;
  runs?: Record<string, unknown>[];
  lines?: Record<string, unknown>[];
  /** The runs across jobs (`/jobs/executions`), newest first, with `jobId` and `jobName`. */
  execs?: Record<string, unknown>[];
  /** Answer the executions the old way (`{ items, total, limit, offset }`, `page` ignored). */
  oldExecs?: boolean;
  /** Leave `byStatus` out of the paged executions (a server that does not count them yet). */
  noByStatus?: boolean;
  /** A paged server from before `runStatus`: the parameter is ignored (every run of the other filters comes back). */
  noRunStatus?: boolean;
  /** Announce `runStatus` in the capabilities (default true). */
  runStatusFilter?: boolean;
  /** Announce `jobState` in the capabilities (the executions then read it as the job's state, like the Node server). */
  jobStateFilter?: boolean;
  /** Answer `/jobs/facets` with this error status (500, 401...) until `state.facetsStatus` is cleared. */
  facetsStatus?: number;
}

/** A server that pages like the Node server does: page and size, q/status/tag/group before paging, by name. */
function pagingServer({ jobs = [], unpaged = false, noFacets = false, runs = [], lines = [], execs, oldExecs = false, noByStatus = false, noRunStatus = false, runStatusFilter = true, jobStateFilter = false, facetsStatus }: Opts = {}) {
  const control = { facetsStatus };
  const deletedRuns: string[] = [];
  const failDelete: { at: number | null } = { at: null };
  const harness = createHarness();
  const calls: string[] = [];
  harness.fetch.mockImplementation(async (path: string, init?: RequestInit) => {
    calls.push(path);
    const url = new URL(path, 'http://x');
    harness.requests.push(url.pathname);
    const q = url.searchParams;
    if (init?.method === 'DELETE' && /\/jobs\/[^/]+\/history\/[^/]+$/.test(url.pathname)) {
      calls.push(`DELETE ${url.pathname}`);
      if (failDelete.at !== null && deletedRuns.length >= failDelete.at) return json({ error: 'boom' }, 500);
      deletedRuns.push(url.pathname.split('/').pop()!);
      return json({});
    }
    if (url.pathname === '/api/v1/qcli/jobs/stats') {
      const hour = 3_600_000;
      return json({
        bucketMs: hour,
        buckets: Array.from({ length: 24 }, (_, i) => ({ start: new Date(Math.floor(Date.now() / hour) * hour - (23 - i) * hour).toISOString(), succeeded: 0, failed: 0, cancelled: 0, running: 0 })),
        totals: { total: 0, succeeded: 0, failed: 0, cancelled: 0, running: 0, successRate: null, avgDuration: null, p95Duration: null, maxDuration: null, lastFailureAt: null },
        jobs: [],
      });
    }
    // Like the Node server: the job filters are announced, so the runs and stats take them as query parameters
    if (url.pathname === '/api/v1/qcli/capabilities') return json({ jobs: { filters: ['search', 'status', 'tag', 'group', ...(runStatusFilter ? ['runStatus'] : []), ...(jobStateFilter ? ['jobState'] : [])] } });
    if (url.pathname === '/api/v1/qcli/jobs/facets') {
      if (noFacets) return json({ error: 'not found' }, 404);
      if (control.facetsStatus) return json({ error: 'boom' }, control.facetsStatus);
      // Each facet applies every filter but its own, like the Node server
      const needle = (q.get('q') ?? '').toLowerCase();
      const state = q.get('status');
      const group = q.get('group');
      const tags = q.getAll('tag');
      const pick = (use: { state?: boolean; group?: boolean; tags?: boolean }) => jobs
        .filter(j => !needle || [j.id, j.name, j.group].some(v => v.toLowerCase().includes(needle)))
        .filter(j => !use.state || !state || j.status === state)
        .filter(j => !use.group || !group || j.group === group)
        .filter(j => !use.tags || tags.every(tag => j.tags.includes(tag)));
      const tally = (names: string[]) => [...new Set(names)].sort().map(name => [name, names.filter(n => n === name).length] as const);
      const forStatus = pick({ group: true, tags: true });
      return json({
        total: pick({ state: true, group: true, tags: true }).length,
        byStatus: Object.fromEntries(['active', 'running', 'paused', 'stopped', 'failing'].map(st => [st, forStatus.filter(j => j.status === st).length])),
        tags: tally(pick({ state: true, group: true }).flatMap(j => j.tags)).map(([tag, count]) => ({ tag, count })),
        groups: tally(pick({ state: true, tags: true }).map(j => j.group)).map(([group, count]) => ({ group, count })),
      });
    }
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
    if (url.pathname === '/api/v1/qcli/jobs/executions' && execs) {
      // Like the Node server: `runStatus` (repeatable or comma-separated) is a run status; `status` is a job state or a run status; search/q, group and tag pick jobs; since is inclusive, until exclusive
      const needle = (q.get('q') ?? q.get('search') ?? '').toLowerCase();
      const wanted = q.get('job')?.split(',');
      // With jobState (announced) it is always the job's state and `status` only a run status; without, a state word in `status` is one
      const jobState = jobStateFilter ? q.get('jobState') : null;
      if (jobState && !['all', 'active', 'running', 'paused', 'stopped', 'failing'].includes(jobState)) return json({ error: 'jobState', field: 'jobState' }, 400);
      const stateFilter = jobState ? (jobState === 'all' ? null : jobState) : ['active', 'paused', 'stopped', 'failing'].includes(q.get('status') ?? '') ? q.get('status') : null;
      const owners = jobs
        .filter(j => !wanted || wanted.includes(j.id))
        .filter(j => !needle || [j.id, j.name, j.group].some(v => v.toLowerCase().includes(needle)))
        .filter(j => !q.get('group') || j.group === q.get('group'))
        .filter(j => q.getAll('tag').every(tag => j.tags.includes(tag)))
        .filter(j => !stateFilter || j.status === stateFilter);
      const ids = new Set(owners.map(j => j.id));
      const since = q.get('since') ? Date.parse(q.get('since')!) : -Infinity;
      const until = q.get('until') ? Date.parse(q.get('until')!) : Infinity;
      // The counts per status are those of the same filters without the status one
      const matching = execs
        .filter(r => !deletedRuns.includes(String(r.id)))
        .filter(r => ids.has(String(r.jobId)))
        .filter(r => Date.parse(String(r.startedAt)) >= since && Date.parse(String(r.startedAt)) < until);
      const runStatuses = noRunStatus ? [] : q.getAll('runStatus').flatMap(v => v.split(','));
      const found = matching
        .filter(r => (stateFilter && !jobState) || !q.get('status') || r.status === q.get('status'))
        .filter(r => runStatuses.length === 0 || runStatuses.includes(String(r.status)));
      const byStatus: Record<string, number> = {};
      for (const r of matching) byStatus[String(r.status)] = (byStatus[String(r.status)] ?? 0) + 1;
      if (oldExecs || !q.has('page')) {
        const limit = Number(q.get('limit') ?? 20);
        const offset = Number(q.get('offset') ?? 0);
        return json({ items: found.slice(offset, offset + limit), total: found.length, limit, offset });
      }
      return json(noByStatus ? pageOf(found, q) : { ...pageOf(found, q), byStatus });
    }
    if (/^\/api\/v1\/qcli\/jobs\/[^/]+$/.test(url.pathname) && jobs.some(j => url.pathname.endsWith(`/${j.id}`))) {
      return json(jobs.find(j => url.pathname.endsWith(`/${j.id}`)));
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
  const tableCalls = () => jobsCalls().filter(p => p.get('size') !== '100' && p.get('size') !== '1');
  const facetCalls = () => calls.filter(c => c.startsWith('/api/v1/qcli/jobs/facets')).map(c => new URLSearchParams(c.split('?')[1] ?? ''));
  const fullLoads = () => jobsCalls().filter(p => p.get('size') === '100');
  return { harness, calls, jobsCalls, tableCalls, facetCalls, fullLoads, state: control, deletedRuns, failDelete };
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

describe('jobs facets', () => {
  const jobs = [
    job(1, { status: 'active' }), job(2, { status: 'paused' }), job(3, { status: 'active', tags: ['bank', 'daily'] }),
    job(4, { status: 'stopped', group: 'rates' }), job(5, { status: 'paused', group: 'ops', tags: ['ops'] }),
  ];

  it('takes the counts and the pickers from the facets and never loads every job', async () => {
    const server = pagingServer({ jobs });
    await open(server);
    expect(await screen.findByText('Job 01')).toBeTruthy();
    // The status buttons show the facets' counts
    await waitFor(() => expect(screen.getByRole('button', { name: /^Paused/ }).textContent).toContain('2'));
    expect(screen.getByRole('button', { name: /^All/ }).textContent).toContain('5');
    expect(screen.getByRole('button', { name: /^Stopped/ }).textContent).toContain('1');
    // The pickers list what the facets answered
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['All groups', 'mail', 'ops', 'rates']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(server.fullLoads()).toHaveLength(0);
    expect(server.facetCalls().length).toBeGreaterThan(0);
  });

  it('reloads the facets for the search and the filters', async () => {
    const server = pagingServer({ jobs });
    await open(server);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Paused/ }).textContent).toContain('2'));

    fireEvent.change(screen.getByRole('searchbox', { name: /Search jobs/ }), { target: { value: 'job 05' } });
    await waitFor(() => expect(server.facetCalls().some(p => p.get('q') === 'job 05')).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: /^All/ }).textContent).toContain('1'));
    expect(screen.getByRole('button', { name: /^Paused/ }).textContent).toContain('1');
    expect(screen.getByRole('button', { name: /^Stopped/ }).textContent).toContain('0');

    // A status filter keeps the other statuses' counts and asks for the total of every status
    fireEvent.click(screen.getByRole('button', { name: /^Paused/ }));
    await waitFor(() => expect(server.facetCalls().some(p => p.get('status') === 'paused')).toBe(true));
    expect(server.facetCalls().some(p => !p.has('status') && p.get('q') === 'job 05')).toBe(true);
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('falls back to counting every job on a server without facets', async () => {
    const server = pagingServer({ jobs, noFacets: true });
    await open(server);
    expect(await screen.findByText('Job 01')).toBeTruthy();
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Paused/ }).textContent).toContain('2'));
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['All groups', 'mail', 'ops', 'rates']);
    // Asked once, not again on every change
    const asked = server.facetCalls().length;
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /^Paused/ }));
    await waitFor(() => expect(server.harness.path).toContain('status=paused'));
    expect(server.facetCalls().length).toBe(asked);
  });

  it.each([500, 401])('shows the error state, without loading every job, when the facets fail with %i', async (status) => {
    const server = pagingServer({ jobs, facetsStatus: status });
    await open(server);
    expect(await screen.findByRole('button', { name: /Retry/i })).toBeTruthy();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('asks the facets again on Retry and then shows the page', async () => {
    const server = pagingServer({ jobs, facetsStatus: 500 });
    await open(server);
    const retry = await screen.findByRole('button', { name: /Retry/i });
    const asked = server.facetCalls().length;
    server.state.facetsStatus = undefined;
    fireEvent.click(retry);
    await waitFor(() => expect(server.facetCalls().length).toBeGreaterThan(asked));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Paused/ }).textContent).toContain('2'));
    expect(screen.queryByRole('button', { name: /Retry/i })).toBeNull();
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('loads every job for the runs view of a server that does not page the runs', async () => {
    const server = pagingServer({ jobs, execs: [], oldExecs: true });
    await open(server, '/?tab=runs');
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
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

describe('recent runs tab paging', () => {
  const jobs = many(3);
  const minute = 60_000;
  const execs = Array.from({ length: 45 }, (_, i) => ({
    id: `x${i}`, jobId: `job-${(i % 3) + 1}`, jobName: `Job 0${(i % 3) + 1}`, status: i < 4 ? 'failed' : 'completed',
    startedAt: new Date(Date.now() - (i + 1) * minute).toISOString(), completedAt: null, duration: 5, error: i < 4 ? `boom ${i}` : null, logCount: 0,
  }));
  /** The paged requests for the run list (the chart's recent runs are asked for by limit and offset). */
  const pagedRuns = (server: ReturnType<typeof pagingServer>) =>
    server.calls.filter(c => c.startsWith('/api/v1/qcli/jobs/executions?') && c.includes('page=')).map(c => new URLSearchParams(c.split('?')[1]));
  const jobFetches = (server: ReturnType<typeof pagingServer>, id: string) => server.calls.filter(c => c === `/api/v1/qcli/jobs/${id}`);

  it('asks for page 1 of 20, pages in the URL and never loads every job', async () => {
    const server = pagingServer({ jobs, execs });
    await open(server, '/?tab=runs');
    expect(await screen.findByText('1–20 of 45')).toBeTruthy();
    const first = pagedRuns(server)[0];
    expect([first.get('page'), first.get('size')]).toEqual(['1', '20']);
    expect(first.get('since')).toBeTruthy();
    // The job's name comes from the run itself
    expect(screen.getAllByText('Job 01').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('21–40 of 45')).toBeTruthy();
    expect(server.harness.path).toBe('/?tab=runs&runpage=2');
    expect(pagedRuns(server).pop()!.get('page')).toBe('2');

    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(server.harness.path).toBe('/?tab=runs&runsize=50'));
    await waitFor(() => expect(pagedRuns(server).pop()!.get('size')).toBe('50'));
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('sends the search and the result to the server and starts over from the first page', async () => {
    const server = pagingServer({ jobs, execs });
    await open(server, '/?tab=runs&q=job-2&runpage=2');
    await waitFor(() => expect(pagedRuns(server).some(p => p.get('search') === 'job-2' && p.get('page') === '2')).toBe(true));
    expect(server.fullLoads()).toHaveLength(0);

    fireEvent.click(await screen.findByRole('button', { name: /Succeeded/ }));
    await waitFor(() => expect(server.harness.path).toBe('/?tab=runs&q=job-2&result=succeeded'));
    const last = pagedRuns(server).pop()!;
    expect([last.get('search'), last.getAll('runStatus'), last.has('status'), last.get('page')]).toEqual(['job-2', ['completed'], false, '1']);
  });

  it('sends the status, group and tags of the filters to the server', async () => {
    const server = pagingServer({ jobs, execs });
    await open(server, '/?tab=runs&status=active&group=mail&tag=bank');
    await waitFor(() => expect(pagedRuns(server).some(p =>
      p.get('status') === 'active' && p.get('group') === 'mail' && p.getAll('tag').join() === 'bank')).toBe(true));
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('asks for a picked chart column with since and until', async () => {
    const server = pagingServer({ jobs, execs });
    const hour = 3_600_000;
    const start = Math.floor(Date.now() / hour) * hour;
    await open(server, `/?tab=runs&at=${start}`);
    await waitFor(() => expect(pagedRuns(server).some(p => p.has('until'))).toBe(true));
    const windowed = pagedRuns(server).pop()!;
    expect([Date.parse(windowed.get('since')!), Date.parse(windowed.get('until')!)]).toEqual([start, start + hour]);
    expect(server.fullLoads()).toHaveLength(0);
  });

  // 4 failed, 2 timed out, the rest completed
  const withTimeouts = execs.map((r, i) => (i >= 4 && i < 6 ? { ...r, status: 'timed_out', error: 'slow' } : r));
  const jobsWithState = [job(1), job(2, { status: 'failing' }), job(3)];

  it('pages the Failed result on the server as run statuses, without loading any job', async () => {
    const server = pagingServer({ jobs, execs: withTimeouts });
    await open(server, '/?tab=runs&result=failed');
    await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(2));
    expect(screen.getAllByText('failed')).toHaveLength(4);
    expect(screen.queryByText('completed')).toBeNull();
    const first = pagedRuns(server)[0];
    expect([first.getAll('runStatus'), first.has('status'), first.get('page'), first.get('size')]).toEqual([['failed', 'timed_out'], false, '1', '20']);
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('sends a job state as status and the result as run statuses, together, without loading any job', async () => {
    const server = pagingServer({ jobs: jobsWithState, execs: withTimeouts });
    await open(server, '/?tab=runs&status=failing&result=failed');
    await waitFor(() => expect(pagedRuns(server).some(p => p.get('status') === 'failing' && p.getAll('runStatus').join() === 'failed,timed_out')).toBe(true));
    // Only job-2 is failing: its runs are the 2nd, 5th, ... of the three jobs
    await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(1));
    expect(screen.getAllByText('failed')).toHaveLength(1);
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('keeps the results\' counts when a result is picked with a job state', async () => {
    const server = pagingServer({ jobs: jobsWithState, execs: withTimeouts });
    await open(server, '/?tab=runs&status=failing&result=succeeded');
    const group = (await screen.findByRole('button', { name: /^Succeeded/ })).parentElement!;
    await waitFor(() => expect(within(group).getByRole('button', { name: /^Failed 2$/ })).toBeTruthy());
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('still loads every job for the running job state, which /executions reads as a run status', async () => {
    const server = pagingServer({ jobs: [job(1, { status: 'running' }), job(2), job(3)], execs: withTimeouts });
    await open(server, '/?tab=runs&status=running');
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
    expect(pagedRuns(server).some(p => p.get('status') === 'running')).toBe(false);
  });

  describe('announced filters', () => {
    const running = [job(1, { status: 'running' }), job(2), job(3)];

    it('pages the running job state on the server with jobState, loading no job, when jobState is announced', async () => {
      const server = pagingServer({ jobs: running, execs: withTimeouts, jobStateFilter: true });
      await open(server, '/?tab=runs&status=running');
      await waitFor(() => expect(pagedRuns(server).some(p => p.get('jobState') === 'running')).toBe(true));
      expect(pagedRuns(server).some(p => p.get('status') === 'running')).toBe(false);
      // Only job-1 runs: its runs are every third of the list
      await waitFor(() => expect(screen.getAllByText('Job 01').length).toBeGreaterThan(0));
      expect(screen.queryByText('Job 02')).toBeNull();
      expect(server.fullLoads()).toHaveLength(0);
    });

    it('sends jobState and runStatus together for a job state and a result', async () => {
      const server = pagingServer({ jobs: jobsWithState, execs: withTimeouts, jobStateFilter: true });
      await open(server, '/?tab=runs&status=failing&result=failed');
      await waitFor(() => expect(pagedRuns(server).some(p => p.get('jobState') === 'failing' && p.get('status') === null && p.getAll('runStatus').join() === 'failed,timed_out')).toBe(true));
      await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(1));
      expect(server.fullLoads()).toHaveLength(0);
    });

    it('sends the job state as status without the jobState announcement, even when runStatus is announced', async () => {
      const server = pagingServer({ jobs: jobsWithState, execs: withTimeouts });
      await open(server, '/?tab=runs&status=failing&result=failed');
      await waitFor(() => expect(pagedRuns(server).some(p => p.get('status') === 'failing' && p.getAll('runStatus').length === 2)).toBe(true));
      expect(pagedRuns(server).every(p => p.get('jobState') === null)).toBe(true);
    });

    it('sends the result as a status, with every job loaded, when runStatus is not announced', async () => {
      const server = pagingServer({ jobs, execs: withTimeouts, runStatusFilter: false });
      await open(server, '/?tab=runs&result=failed');
      await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
      await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(2));
      expect(pagedRuns(server).every(p => p.getAll('runStatus').length === 0)).toBe(true);
    });

    it('uses runStatus and jobState when the server announces both', async () => {
      const server = pagingServer({ jobs: jobsWithState, execs: withTimeouts, jobStateFilter: true });
      await open(server, '/?tab=runs&result=succeeded');
      await waitFor(() => expect(pagedRuns(server).some(p => p.getAll('runStatus').join() === 'completed')).toBe(true));
      expect(server.fullLoads()).toHaveLength(0);
    });
  });

  it('falls back to the status and every job for a paged server that ignores runStatus', async () => {
    const server = pagingServer({ jobs, execs: withTimeouts, noRunStatus: true, noByStatus: true });
    await open(server, '/?tab=runs&result=failed');
    // The first answer carried runs of every status: the Failed result is paged here from every job's runs
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(2));
    expect(screen.getAllByText('failed')).toHaveLength(4);
    expect(pagedRuns(server)[0].getAll('runStatus')).toEqual(['failed', 'timed_out']);
  });

  it('keeps a result as status on a paged server that ignores runStatus', async () => {
    const server = pagingServer({ jobs, execs: withTimeouts, noRunStatus: true, noByStatus: true });
    await open(server, '/?tab=runs&result=succeeded');
    await waitFor(() => expect(pagedRuns(server).some(p => p.get('status') === 'completed')).toBe(true));
    expect(await screen.findByText('1–20 of 39')).toBeTruthy();
  });

  it('loads every job for the Failed result on a server that does not page the runs', async () => {
    const server = pagingServer({ jobs, execs: withTimeouts, oldExecs: true });
    await open(server, '/?tab=runs&result=failed');
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText('timed out')).toHaveLength(2));
    expect(screen.getAllByText('failed')).toHaveLength(4);
  });

  it('runs a failed run\'s job again, fetching the job on demand once', async () => {
    const failed = execs.map((r, i) => ({ ...r, jobId: 'job-1', jobName: 'Job 01', status: i < 4 ? 'failed' : 'completed' }));
    const server = pagingServer({ jobs, execs: failed });
    await open(server, '/?tab=runs');
    expect(await screen.findByText('1–20 of 45')).toBeTruthy();
    expect(jobFetches(server, 'job-1')).toHaveLength(0);
    const again = screen.getAllByRole('button', { name: /Run again/ });
    fireEvent.click(again[0]);
    await waitFor(() => expect(server.calls.filter(c => c === '/api/v1/qcli/jobs/job-1/trigger')).toHaveLength(1));
    fireEvent.click(screen.getAllByRole('button', { name: /Run again/ })[1]);
    await waitFor(() => expect(server.calls.filter(c => c === '/api/v1/qcli/jobs/job-1/trigger')).toHaveLength(2));
    expect(jobFetches(server, 'job-1')).toHaveLength(1);
    expect(server.fullLoads()).toHaveLength(0);
  });

  it('falls back to limit and offset, with every job loaded, on a server that does not page the runs', async () => {
    const server = pagingServer({ jobs, execs, oldExecs: true });
    await open(server, '/?tab=runs');
    expect(await screen.findByText('1–20 of 45')).toBeTruthy();
    await waitFor(() => expect(server.fullLoads().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(server.calls.some(c => c.startsWith('/api/v1/qcli/jobs/executions?') && c.includes('limit=20') && c.includes('offset=20'))).toBe(true));
  });

  it('shows no pager when the runs fit on a page', async () => {
    const server = pagingServer({ jobs, execs: execs.slice(0, 5) });
    await open(server, '/?tab=runs');
    expect((await screen.findAllByText('Job 01')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });
});

describe('recent runs tab: delete listed and result counts', () => {
  const jobs = many(3);
  const run = (i: number, status: string) => ({
    id: `x${i}`, jobId: `job-${(i % 3) + 1}`, jobName: `Job 0${(i % 3) + 1}`, status,
    startedAt: new Date(Date.now() - (i + 1) * 1000).toISOString(), completedAt: null, duration: 5, error: null, logCount: 0,
  });
  const execs = Array.from({ length: 250 }, (_, i) => run(i, 'completed'));
  const deleteCalls = (server: ReturnType<typeof pagingServer>) => server.calls.filter(c => c.startsWith('DELETE '));
  const collect = (server: ReturnType<typeof pagingServer>) =>
    server.calls.filter(c => c.startsWith('/api/v1/qcli/jobs/executions?') && c.includes('size=100')).map(c => new URLSearchParams(c.split('?')[1]));
  const deleteButton = () => screen.findByRole('button', { name: /Delete listed runs \(/ });

  it('deletes every matching run across pages after a confirmation with the total', async () => {
    const server = pagingServer({ jobs, execs });
    await open(server, '/?tab=runs&q=job&result=succeeded');
    const button = await deleteButton();
    expect(button.textContent).toContain('(250)');
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Delete runs?' });
    expect(within(dialog).getByText('Delete the listed runs and their logs? (250)')).toBeTruthy();
    expect(deleteCalls(server)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: /Delete listed runs/ }));
    await waitFor(() => expect(deleteCalls(server)).toHaveLength(250), { timeout: 5000 });
    // The matching runs were paged through with the tab's filters, 100 at a time
    const pages = collect(server);
    expect(pages.slice(0, 3).map(p => p.get('page'))).toEqual(['1', '2', '3']);
    expect(pages[0].get('search') ?? pages[0].get('q')).toBe('job');
    expect(pages[0].getAll('runStatus')).toEqual(['completed']);
    expect(new Set(deleteCalls(server)).size).toBe(250);
    expect(server.deletedRuns).toHaveLength(250);
  });

  it('deletes nothing when the confirmation is cancelled', async () => {
    const server = pagingServer({ jobs, execs });
    await open(server, '/?tab=runs&q=job&result=succeeded');
    fireEvent.click(await deleteButton());
    const dialog = await screen.findByRole('dialog', { name: 'Delete runs?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls(server)).toHaveLength(0);
    expect(collect(server)).toHaveLength(0);
  });

  it('reports a failure part-way and stops', async () => {
    const server = pagingServer({ jobs, execs });
    server.failDelete.at = 130;
    await open(server, '/?tab=runs&q=job&result=succeeded');
    fireEvent.click(await deleteButton());
    const dialog = await screen.findByRole('dialog', { name: 'Delete runs?' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Delete listed runs/ }));
    await waitFor(() => expect(server.deletedRuns).toHaveLength(130), { timeout: 5000 });
    expect(await screen.findByText(/boom/)).toBeTruthy();
    expect(screen.getByText('Runs deleted: 130')).toBeTruthy();
    expect(deleteCalls(server)).toHaveLength(131);
  });

  it('shows the count of every result from the server\'s byStatus', async () => {
    const mixed = [...Array.from({ length: 30 }, (_, i) => run(i, 'completed')), ...Array.from({ length: 5 }, (_, i) => run(100 + i, 'failed')),
      ...Array.from({ length: 3 }, (_, i) => run(200 + i, 'timed_out')), ...Array.from({ length: 2 }, (_, i) => run(300 + i, 'cancelled'))];
    const server = pagingServer({ jobs, execs: mixed });
    await open(server, '/?tab=runs&q=job');
    const group = (await screen.findByRole('button', { name: /^Succeeded/ })).parentElement!;
    await waitFor(() => expect(within(group).getByRole('button', { name: /^All 40$/ })).toBeTruthy());
    expect(within(group).getByRole('button', { name: /^Succeeded 30$/ })).toBeTruthy();
    // Failed adds up every status the UI reads as a failure
    expect(within(group).getByRole('button', { name: /^Failed 8$/ })).toBeTruthy();
    expect(within(group).getByRole('button', { name: /^Cancelled 2$/ })).toBeTruthy();
    expect(within(group).getByRole('button', { name: /^Running 0$/ })).toBeTruthy();
    // Picking a result keeps the counts of the others
    fireEvent.click(within(group).getByRole('button', { name: /^Succeeded/ }));
    await waitFor(() => expect(server.harness.path).toContain('result=succeeded'));
    await waitFor(() => expect(pagedFor(server).pop()!.getAll('runStatus')).toEqual(['completed']));
    expect(within(screen.getByRole('button', { name: /^Succeeded/ }).parentElement!).getByRole('button', { name: /^Failed 8$/ })).toBeTruthy();
  });

  it('shows no counts with filters set when the server sends no byStatus', async () => {
    const server = pagingServer({ jobs, execs: execs.slice(0, 30), noByStatus: true });
    await open(server, '/?tab=runs&q=job');
    const group = (await screen.findByRole('button', { name: /^Succeeded/ })).parentElement!;
    await screen.findByText('1–20 of 30');
    expect(within(group).getByRole('button', { name: /^Succeeded$/ })).toBeTruthy();
  });
});

const pagedFor = (server: ReturnType<typeof pagingServer>) =>
  server.calls.filter(c => c.startsWith('/api/v1/qcli/jobs/executions?') && c.includes('page=')).map(c => new URLSearchParams(c.split('?')[1]));

describe('job runs page api', () => {
  const page = (rows: number) => Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, jobId: 'a', jobName: 'A', status: 'completed', startedAt: '2026-12-15T10:00:00Z' }));
  const answering = (answer: (query: URLSearchParams) => unknown) => {
    const calls: URLSearchParams[] = [];
    bindFetch(async (path: string) => { const q = new URL(path, 'http://x').searchParams; calls.push(q); return json(answer(q)); });
    return calls;
  };

  it('reads a paged answer as it is', async () => {
    const calls = answering(() => ({ items: page(3), total: 43 }));
    const result = await getJobRunsPage({ since: 'S', until: 'U' }, 2, 20);
    expect([result.paged, result.total, result.items.length]).toEqual([true, 43, 3]);
    expect(Object.fromEntries(calls[0])).toEqual({ since: 'S', until: 'U', page: '2', size: '20' });
  });

  it('asks again by limit and offset when the server answers the old shape', async () => {
    const calls = answering(q => (q.has('page') ? { items: page(20), total: 90, limit: 20, offset: 0 } : { items: page(20), total: 90, limit: 20, offset: 40 }));
    const result = await getJobRunsPage({}, 3, 20);
    expect(result.paged).toBe(false);
    expect([calls[1].get('limit'), calls[1].get('offset')]).toEqual(['20', '40']);
    // Told the server is old, it is not asked for `page` again
    await getJobRunsPage({}, 1, 20, true);
    expect(calls).toHaveLength(3);
    expect(calls[2].has('page')).toBe(false);
  });

  it('reads byStatus defensively: numbers only', async () => {
    answering(() => ({ items: page(1), total: 5, byStatus: { completed: 3, failed: 'x', cancelled: null, running: 2 } }));
    expect((await getJobRunsPage({}, 1, 20)).byStatus).toEqual({ completed: 3, running: 2 });
    answering(() => ({ items: page(1), total: 5 }));
    expect((await getJobRunsPage({}, 1, 20)).byStatus).toBeUndefined();
  });

  it('cuts an answer without a total to the page', async () => {
    answering(() => page(45));
    const result = await getJobRunsPage({}, 3, 20);
    expect([result.paged, result.total, result.items.length]).toEqual([false, 45, 5]);
  });
});
