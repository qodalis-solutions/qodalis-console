import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_QUERY_JOBS, activeFilterCount, parseJobsTab, runsPageQuery, statsJobsQuery, wideScreen } from './jobsView';

const none = { search: '', status: 'all', group: '', tags: [] as string[], range: '24h' as const };

describe('activeFilterCount', () => {
  it('is 0 with every filter at its default', () => {
    expect(activeFilterCount(none)).toBe(0);
    expect(activeFilterCount({ ...none, search: '   ' })).toBe(0);
  });

  it('counts the search, status, group, each tag and a range other than 24h', () => {
    expect(activeFilterCount({ search: 'rates', status: 'failing', group: 'rates', tags: ['bank', 'daily'], range: '7d' })).toBe(6);
    expect(activeFilterCount({ ...none, tags: ['bank'] })).toBe(1);
    expect(activeFilterCount({ ...none, range: '1h' })).toBe(1);
  });
});

describe('wideScreen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows the sm breakpoint', () => {
    vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: q === '(min-width: 640px)' }) });
    expect(wideScreen()).toBe(true);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    expect(wideScreen()).toBe(false);
  });

  it('is wide when the browser cannot tell', () => {
    vi.stubGlobal('window', {});
    expect(wideScreen()).toBe(true);
  });
});

describe('parseJobsTab', () => {
  it('reads the tab from the URL, the jobs list by default', () => {
    expect(parseJobsTab('runs')).toBe('runs');
    expect(parseJobsTab('jobs')).toBe('jobs');
    expect(parseJobsTab(null)).toBe('jobs');
    expect(parseJobsTab('other')).toBe('jobs');
  });
});

describe('runsPageQuery', () => {
  const view = { filters: { search: '', status: 'all', group: '', tags: [] as string[] }, jobIds: ['a', 'b'], outcome: null, windowPicked: false };

  it('asks the server for every run, or a group\'s, with the result as a status', () => {
    expect(runsPageQuery(view)).toEqual({});
    expect(runsPageQuery({ ...view, filters: { ...view.filters, group: 'rates' } })).toEqual({ group: 'rates' });
    expect(runsPageQuery({ ...view, outcome: 'succeeded' })).toEqual({ status: 'completed' });
    expect(runsPageQuery({ ...view, outcome: 'cancelled' })).toEqual({ status: 'cancelled' });
  });

  it('asks for the matching jobs by id when other filters are set', () => {
    expect(runsPageQuery({ ...view, filters: { ...view.filters, search: 'rate', group: 'rates' } })).toEqual({ jobs: ['a', 'b'] });
    expect(runsPageQuery({ ...view, filters: { ...view.filters, tags: ['bank'] }, outcome: 'running' })).toEqual({ jobs: ['a', 'b'], status: 'running' });
  });

  it('leaves paging to the page when the server cannot answer', () => {
    expect(runsPageQuery({ ...view, windowPicked: true })).toBeNull();
    // Failed covers failed, timed out and error runs; the servers filter by one exact status
    expect(runsPageQuery({ ...view, outcome: 'failed' })).toBeNull();
    expect(runsPageQuery({ ...view, filters: { ...view.filters, group: 'rates' }, outcome: 'failed' })).toBeNull();
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'failing' }, jobIds: [] })).toBeNull();
    const many = Array.from({ length: MAX_QUERY_JOBS + 1 }, (_, i) => `job-${i}`);
    expect(runsPageQuery({ ...view, filters: { ...view.filters, search: 'job' }, jobIds: many })).toBeNull();
  });
});

describe('statsJobsQuery', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `job-${i}`);

  it('asks for every job when no filter is set, or the filters match every job', () => {
    expect(statsJobsQuery(false, ids(3), 3)).toBeNull();
    expect(statsJobsQuery(true, ids(MAX_QUERY_JOBS + 10), MAX_QUERY_JOBS + 10)).toBeNull();
  });

  it('asks for the matching jobs by id while they fit in a URL', () => {
    expect(statsJobsQuery(true, ids(2), 5)).toEqual(['job-0', 'job-1']);
    expect(statsJobsQuery(true, ids(MAX_QUERY_JOBS), MAX_QUERY_JOBS + 1)).toHaveLength(MAX_QUERY_JOBS);
  });

  it('leaves the counting to the loaded runs above MAX_QUERY_JOBS jobs', () => {
    expect(statsJobsQuery(true, ids(MAX_QUERY_JOBS + 1), MAX_QUERY_JOBS + 2)).toBe('loaded');
  });

  it('sends the filters instead of ids when the server applies them, however many jobs match', () => {
    const filter = { search: 'm', status: 'all', tags: [], group: '' };
    expect(statsJobsQuery(true, ids(MAX_QUERY_JOBS + 400), MAX_QUERY_JOBS + 480, filter)).toEqual({ filter });
    expect(statsJobsQuery(true, ids(2), 5, filter)).toEqual({ filter });
    // Nothing to ask for when no job matches, and all jobs need no filter
    expect(statsJobsQuery(true, [], 5, filter)).toEqual([]);
    expect(statsJobsQuery(true, ids(5), 5, filter)).toBeNull();
    expect(statsJobsQuery(false, ids(5), 5, filter)).toBeNull();
  });

  it('keeps an empty match empty, which needs no request', () => {
    expect(statsJobsQuery(true, [], 5)).toEqual([]);
  });
});

describe('runsPageQuery with runStatus', () => {
  const view = { filters: { search: 'm', status: 'all', group: '', tags: ['bank'] }, jobIds: [] as string[], outcome: null, windowPicked: false, serverFilters: true, paged: true, runStatus: true };
  const filter = (status = 'all') => ({ search: 'm', status, tags: ['bank'], group: '' });

  it('sends each result as run statuses, Failed with timed out', () => {
    expect(runsPageQuery({ ...view, outcome: 'succeeded' })).toEqual({ runStatus: ['completed'], filter: filter() });
    expect(runsPageQuery({ ...view, outcome: 'failed' })).toEqual({ runStatus: ['failed', 'timed_out'], filter: filter() });
    expect(runsPageQuery({ ...view, outcome: 'cancelled' })).toEqual({ runStatus: ['cancelled'], filter: filter() });
    expect(runsPageQuery({ ...view, outcome: 'running' })).toEqual({ runStatus: ['running'], filter: filter() });
    expect(runsPageQuery({ ...view, filters: { ...view.filters, search: '', tags: [] }, outcome: 'failed' })).toEqual({ runStatus: ['failed', 'timed_out'] });
  });

  it('keeps a job state as the status next to a result', () => {
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'failing' }, outcome: 'failed' })).toEqual({ runStatus: ['failed', 'timed_out'], filter: filter('failing') });
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'failing' }, outcome: 'running' })).toEqual({ runStatus: ['running'], filter: filter('failing') });
  });

  it('still leaves the running job state to the page, which the server reads as a run status', () => {
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'running' } })).toBeNull();
  });

  it('sends a job state as jobState when the server announces it, running too, next to any result', () => {
    const state = (status: string) => ({ ...view, jobState: true, filters: { ...view.filters, status } });
    const plain = { search: 'm', status: 'all', tags: ['bank'], group: '' };
    expect(runsPageQuery(state('running'))).toEqual({ jobState: 'running', filter: plain });
    expect(runsPageQuery({ ...state('failing'), outcome: 'failed' })).toEqual({ jobState: 'failing', runStatus: ['failed', 'timed_out'], filter: plain });
    expect(runsPageQuery({ ...state('running'), runStatus: false, outcome: 'succeeded' })).toEqual({ jobState: 'running', status: 'completed', filter: plain });
    expect(runsPageQuery({ ...view, jobState: true })).toEqual({ filter: plain });
  });

  it('is the old mapping without runStatus', () => {
    expect(runsPageQuery({ ...view, runStatus: false, outcome: 'failed' })).toBeNull();
    expect(runsPageQuery({ ...view, runStatus: false, outcome: 'succeeded' })).toEqual({ status: 'completed', filter: filter() });
    expect(runsPageQuery({ ...view, runStatus: false, filters: { ...view.filters, status: 'failing' }, outcome: 'running' })).toBeNull();
  });
});

describe('runsPageQuery with server filters', () => {
  const many = Array.from({ length: MAX_QUERY_JOBS + 100 }, (_, i) => `job-${i}`);
  const view = { filters: { search: 'm', status: 'all', group: '', tags: ['bank'] }, jobIds: many, outcome: null, windowPicked: false, serverFilters: true };

  it('pages the server for any number of matching jobs, without an id list', () => {
    const query = runsPageQuery(view);
    expect(query).toEqual({ filter: { search: 'm', status: 'all', tags: ['bank'], group: '' } });
    expect(query).not.toHaveProperty('jobs');
  });

  it('adds the picked result as the run status', () => {
    expect(runsPageQuery({ ...view, outcome: 'succeeded' })).toEqual({ status: 'completed', filter: { search: 'm', status: 'all', tags: ['bank'], group: '' } });
  });

  it('pages the loaded runs when the job state and a run status would share the `status` parameter', () => {
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'failing' }, outcome: 'running' })).toBeNull();
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'failing' } })).toEqual({ filter: { search: 'm', status: 'failing', tags: ['bank'], group: '' } });
  });

  it('pages the loaded runs for the running job state, which /executions would read as a run status', () => {
    expect(runsPageQuery({ ...view, filters: { ...view.filters, status: 'running' } })).toBeNull();
  });

  it('still needs a match to ask for', () => {
    expect(runsPageQuery({ ...view, jobIds: [] })).toBeNull();
  });
});
