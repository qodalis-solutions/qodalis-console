import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJobFilterSupport, getJobRuns, getJobStats, supportsJobFilters } from './api';

function stubFetch(body: unknown = {}, status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const urlOf = (mock: ReturnType<typeof stubFetch>) => new URL(String((mock.mock.calls[0] as unknown[])[0]), 'http://x');

afterEach(() => vi.unstubAllGlobals());

describe('job filters in requests', () => {
  const filter = { search: ' m ', status: 'failing', tags: ['bank', 'ro'], group: 'rates' };

  it('sends the filters of the statistics instead of job ids', async () => {
    const mock = stubFetch();
    await getJobStats({ since: '2026-01-01T00:00:00Z', filter });
    const url = urlOf(mock);
    expect(url.searchParams.get('search')).toBe('m');
    expect(url.searchParams.get('status')).toBe('failing');
    expect(url.searchParams.getAll('tag')).toEqual(['bank', 'ro']);
    expect(url.searchParams.get('group')).toBe('rates');
    expect(url.searchParams.has('job')).toBe(false);
    expect(url.toString().length).toBeLessThan(300);
  });

  it('leaves out an `all` status and empty filters', async () => {
    const mock = stubFetch();
    await getJobStats({ since: 'x', filter: { search: '', status: 'all', tags: [], group: '' } });
    expect([...urlOf(mock).searchParams.keys()]).toEqual(['since']);
  });

  it('sends the filters of the runs, the run status winning over the job state', async () => {
    const mock = stubFetch({ items: [], total: 0, limit: 20, offset: 0 });
    await getJobRuns({ filter, status: 'completed', limit: 20 });
    const url = urlOf(mock);
    expect(url.searchParams.get('status')).toBe('completed');
    expect(url.searchParams.get('search')).toBe('m');
    expect(url.searchParams.getAll('tag')).toEqual(['bank', 'ro']);
  });
});

describe('job filter support', () => {
  it('reads the filters the server announces', async () => {
    stubFetch({ jobs: { filters: ['search', 'status', 'tag', 'group'] } });
    expect(supportsJobFilters(await getJobFilterSupport())).toBe(true);
  });

  it('needs all four; none from servers that do not announce them or fail', async () => {
    expect(supportsJobFilters(['search', 'group'])).toBe(false);
    stubFetch({ os: 'linux' });
    expect(await getJobFilterSupport()).toEqual([]);
    stubFetch({}, 500);
    expect(await getJobFilterSupport()).toEqual([]);
  });
});

import { formatSpan } from './api';

describe('formatSpan', () => {
  it('shows milliseconds (.NET) as the largest whole unit', () => {
    expect(formatSpan(30_000)).toBe('30s');
    expect(formatSpan(1_800_000)).toBe('30m');
    expect(formatSpan(7_200_000)).toBe('2h');
    expect(formatSpan(86_400_000)).toBe('1d');
    expect(formatSpan(90_000)).toBe('90s');
    expect(formatSpan(1500)).toBe('1.5s');
    expect(formatSpan(250)).toBe('250ms');
  });

  it('keeps duration strings (Node, Python) as they are', () => {
    expect(formatSpan('30s')).toBe('30s');
    expect(formatSpan('1h')).toBe('1h');
  });

  it('has nothing to show for a missing or invalid value', () => {
    expect(formatSpan(null)).toBeNull();
    expect(formatSpan(undefined)).toBeNull();
    expect(formatSpan('')).toBeNull();
    expect(formatSpan(-1)).toBeNull();
    expect(formatSpan(Number.NaN)).toBeNull();
  });
});
