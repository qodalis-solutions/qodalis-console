import { describe, expect, it } from 'vitest';
import type { Container, DiskUsage, EventsSummary, Stats } from '../api';
import { DB, EVENTS_NOW_HOUR, EVENTS_SUMMARY, HISTORY, OLD, WEB, container, point } from '../test/fixtures';
import {
  OTHER_KEY, containerTiles, counterRates, diskChart, eventsChart, eventsTotal, historyPollMs, isoOf, latestRate, parseRange, rangeWindow, rankSeries, reclaimableBytes,
  restartRows, sinceForHour, stackBars, stateKey, stateSlices, topChart, topRows, totalChart, NET_RX, NET_TX, BLK_WRITE,
} from './model';

const labels = { total: 'Total', other: 'Other' };

describe('ranges', () => {
  it('reads ?range= and defaults to one hour', () => {
    expect(parseRange('15m')).toBe('15m');
    expect(parseRange('24h')).toBe('24h');
    expect(parseRange('2d')).toBe('1h');
    expect(parseRange(null)).toBe('1h');
  });

  it('ends the window now, in whole seconds', () => {
    expect(rangeWindow('15m', 1_796_400_123_456)).toEqual({ from: 1_796_399_223, to: 1_796_400_123 });
    expect(rangeWindow('24h', 1_796_400_000_000)).toEqual({ from: 1_796_313_600, to: 1_796_400_000 });
  });

  it('asks for the history no faster than the sampler samples', () => {
    expect(historyPollMs(30)).toBe(30_000);
    expect(historyPollMs(120)).toBe(120_000);
    expect(historyPollMs(5)).toBe(15_000);
    expect(historyPollMs(0)).toBe(30_000);
    expect(historyPollMs(undefined)).toBe(30_000);
  });
});

describe('rates of running totals', () => {
  const p = (t: number, rx: number, tx = 0, write = 0) => point(t, 0, 0, rx, tx, 0, write);

  it('divides the growth of a total by the seconds between two points', () => {
    const rates = counterRates([p(100, 1000), p(130, 4000), p(190, 4600)], NET_RX);
    expect(rates).toEqual([{ t: 130, perSecond: 100 }, { t: 190, perSecond: 10 }]);
  });

  it('skips the gap of a counter reset instead of showing a negative rate', () => {
    const rates = counterRates([p(100, 5000), p(130, 100), p(160, 400)], NET_RX);
    expect(rates).toEqual([{ t: 160, perSecond: 10 }]);
    // Only a reset: no rate at all
    expect(latestRate([p(100, 5000), p(130, 100)], NET_RX)).toBeNull();
  });

  it('treats each counter on its own and skips points that do not advance in time', () => {
    const points = [p(100, 0, 0, 0), p(100, 50, 50, 50), p(110, 100, 10, 100)];
    // The duplicate time is no gap; tx went down (reset) while rx and block write grew
    expect(counterRates(points, NET_RX)).toEqual([{ t: 110, perSecond: 5 }]);
    expect(counterRates(points, NET_TX)).toEqual([]);
    expect(latestRate(points, BLK_WRITE)).toBe(5);
  });

  it('has no rate without two points', () => {
    expect(latestRate([], NET_RX)).toBeNull();
    expect(latestRate([p(100, 1)], NET_RX)).toBeNull();
  });
});

describe('CPU and memory charts', () => {
  it('draws the totals of the host as one series', () => {
    const chart = totalChart(HISTORY, 'cpu', labels);
    expect(chart.kind).toBe('area');
    expect(chart.categories).toEqual(HISTORY.totals.map(p => isoOf(p[0])));
    expect(chart.series).toHaveLength(1);
    expect(chart.series[0]).toMatchObject({ key: 'total', label: 'Total' });
    expect(chart.series[0].values[0]).toBeCloseTo(1.5);
    expect(totalChart(HISTORY, 'mem', labels).series[0].values[0]).toBe(260 * 1024 * 1024);
  });

  it('ranks the containers by their mean in the range, ties by name', () => {
    expect(rankSeries(HISTORY.series, 'mem').map(s => s.name)).toEqual(['db', 'web']);
    expect(rankSeries(HISTORY.series, 'cpu').map(s => s.name)).toEqual(['web', 'db']);
    const tie = [{ id: 'b', name: 'b', points: [point(1, 1, 1)] }, { id: 'a', name: 'a', points: [point(1, 1, 1)] }];
    expect(rankSeries(tie, 'cpu').map(s => s.name)).toEqual(['a', 'b']);
  });

  it('keeps the top containers by id and folds the rest into "other"', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `id${i}`, name: `c${i}`, points: [point(100, 7 - i, 10), point(130, 7 - i, 10)] }));
    const history = { ...HISTORY, series: many, totals: [point(100, 28, 70), point(130, 28, 70)] };
    const chart = topChart(history, 'cpu', labels);
    expect(chart.series.map(s => s.key)).toEqual(['id0', 'id1', 'id2', 'id3', 'id4', OTHER_KEY]);
    expect(chart.series[0].label).toBe('c0');
    // 2 + 1 of the two containers left over
    expect(chart.series[5]).toMatchObject({ label: 'Other', values: [3, 3] });
    expect(chart.categories).toEqual([isoOf(100), isoOf(130)]);
  });

  it('has no "other" series when every container is in the top, and gaps where a container has no sample', () => {
    const late = { id: 'late', name: 'late', points: [point(130, 9, 1)] };
    const early = { id: 'early', name: 'early', points: [point(100, 1, 1), point(130, 1, 1)] };
    const chart = topChart({ ...HISTORY, series: [early, late], totals: [point(100, 1, 1), point(130, 10, 2)] }, 'cpu', labels);
    expect(chart.series.map(s => s.key)).toEqual(['late', 'early']);
    expect(chart.series[0].values).toEqual([null, 9]);
  });
});

describe('top containers now', () => {
  const stat = (c: Container, cpu: number, mem: number): Stats => ({ id: c.id, name: c.name, cpuPercent: cpu, memoryBytes: mem, memoryLimitBytes: 512, memoryPercent: 1, netRxBytes: 0, netTxBytes: 0, blockReadBytes: 0, blockWriteBytes: 0, pids: 1 });

  it('sorts by CPU, then memory, then name, and keeps the first ones', () => {
    const rows = topRows([stat(OLD, 1, 5), stat(WEB, 9, 1), stat(DB, 1, 8)], null, 2);
    expect(rows.map(r => r.name)).toEqual(['web', 'db']);
    expect(topRows([stat(DB, 1, 8), stat(WEB, 1, 8)], null).map(r => r.name)).toEqual(['db', 'web']);
  });

  it('takes the trend and the rates from the history of the same container', () => {
    const [web, db] = topRows([stat(WEB, 9, 1), stat(DB, 1, 8)], HISTORY);
    expect(web.cpuTrend).toEqual([1, 3, 2, 5, 4]);
    // The counters reset at the fourth sample: the last valid gap is the fifth (3000 over 30 s)
    expect(web.netRx).toBe(100);
    expect(web.netTx).toBeCloseTo(1000 / 30);
    expect(web.blockWrite).toBeCloseTo(4096 / 30);
    expect(web.blockRead).toBe(0);
    expect(db.netRx).toBe(0);
  });

  it('has no rates or trend without a history, or for a container it does not know', () => {
    const [row] = topRows([stat(WEB, 1, 1)], null);
    expect(row).toMatchObject({ netRx: null, netTx: null, blockRead: null, blockWrite: null, cpuTrend: [] });
    expect(topRows([stat(container('ghost'), 1, 1)], HISTORY)[0].cpuTrend).toEqual([]);
  });
});

describe('disk usage', () => {
  const u = (sizeBytes: number, reclaimableBytes: number) => ({ count: 1, sizeBytes, reclaimableBytes });
  const df: DiskUsage = { host: 'local', images: u(100, 10), containers: u(20, 0), volumes: u(50, 5), buildCache: u(30, 30) };

  it('is a donut of the four kinds with the total in the middle', () => {
    const chart = diskChart(df, { images: 'Images', containers: 'Containers', volumes: 'Volumes', buildCache: 'Build cache' });
    expect(chart).toMatchObject({ kind: 'donut', categories: ['Images', 'Containers', 'Volumes', 'Build cache'], total: 200 });
    expect(chart.series[0].values).toEqual([100, 20, 50, 30]);
  });

  it('sums what can be reclaimed', () => expect(reclaimableBytes(df)).toBe(45));
});

describe('container states', () => {
  it('shows a running container by its health and any other by its state', () => {
    expect(stateKey({ state: 'running', health: 'healthy' })).toBe('healthy');
    expect(stateKey({ state: 'running', health: 'unhealthy' })).toBe('unhealthy');
    expect(stateKey({ state: 'running', health: 'starting' })).toBe('starting');
    expect(stateKey({ state: 'running', health: null })).toBe('running');
    expect(stateKey({ state: 'exited', health: 'unhealthy' })).toBe('exited');
    expect(stateKey({ state: 'restarting', health: null })).toBe('restarting');
  });

  it('counts the slices in a fixed order and leaves out the empty ones', () => {
    const list = [OLD, DB, WEB, container('b', { state: 'paused' }), container('c', { state: 'running' }), container('d', { state: 'running' })];
    expect(stateSlices(list)).toEqual([
      { key: 'healthy', count: 1 }, { key: 'running', count: 2 }, { key: 'unhealthy', count: 1 }, { key: 'paused', count: 1 }, { key: 'exited', count: 1 },
    ]);
    expect(stateSlices([])).toEqual([]);
  });

  it('counts the tiles: running (paused too), stopped, unhealthy and restarting', () => {
    const list = [WEB, DB, OLD, container('p', { state: 'paused' }), container('r', { state: 'restarting' }), container('x', { state: 'dead' })];
    expect(containerTiles(list)).toEqual({ running: 3, stopped: 2, unhealthy: 1, restarting: 1 });
  });
});

describe('stacks', () => {
  const stackLabels = { running: 'Running', unhealthy: 'Unhealthy', stopped: 'Stopped' };

  it('has one bar per compose project with its running, unhealthy and stopped counts, the largest first', () => {
    const list = [WEB, DB, container('x1', { stack: 'big' }), container('x2', { stack: 'big', state: 'exited' }), container('x3', { stack: 'big' }), container('alone')];
    const chart = stackBars(list, stackLabels);
    expect(chart).toMatchObject({ kind: 'bar', categories: ['big', 'shop'] });
    expect(chart.series.map(s => [s.key, s.values])).toEqual([['running', [2, 1]], ['unhealthy', [null, 1]], ['stopped', [1, null]]]);
  });

  it('shows at most `max` stacks and none for containers outside a stack', () => {
    const list = Array.from({ length: 15 }, (_, i) => container(`c${i}`, { stack: `s${String(i).padStart(2, '0')}` }));
    expect(stackBars(list, stackLabels).categories).toHaveLength(12);
    expect(stackBars(list, stackLabels, 3).categories).toEqual(['s00', 's01', 's02']);
    expect(stackBars([container('solo')], stackLabels).categories).toEqual([]);
  });
});

describe('events', () => {
  const eventLabels = { start: 'Started', stop: 'Stopped', die: 'Died', oom: 'OOM', restart: 'Restarted', health_status: 'Health' };

  it('stacks the actions that happened per hour and leaves empty hours and actions as gaps', () => {
    const chart = eventsChart(EVENTS_SUMMARY, eventLabels);
    expect(chart.categories).toHaveLength(24);
    expect(chart.categories[23]).toBe(isoOf(EVENTS_NOW_HOUR));
    expect(chart.series.map(s => s.key)).toEqual(['start', 'die', 'oom', 'restart', 'health_status']);
    expect(chart.series.find(s => s.key === 'die')!.values.filter(v => v !== null)).toEqual([1, 2]);
    expect(chart.series[0].values[0]).toBeNull();
    expect(eventsTotal(EVENTS_SUMMARY)).toBe(2 + 1 + 1 + 2 + 2 + 3);
  });

  it('is empty without events', () => {
    const quiet: EventsSummary = { ...EVENTS_SUMMARY, buckets: EVENTS_SUMMARY.buckets.map(b => ({ ...b, start: 0, die: 0, oom: 0, restart: 0, health_status: 0 })), containers: [] };
    expect(eventsChart(quiet, eventLabels).series).toEqual([]);
    expect(eventsTotal(quiet)).toBe(0);
  });

  it('opens the events list from the start of an hour: whole minutes back, 24 hours at most', () => {
    const now = (EVENTS_NOW_HOUR + 1000) * 1000;
    expect(sinceForHour(EVENTS_NOW_HOUR, now)).toBe(1020);
    expect(sinceForHour(EVENTS_NOW_HOUR - 3600, now)).toBe(4620);
    expect(sinceForHour(EVENTS_NOW_HOUR - 30 * 3600, now)).toBe(86400);
    expect(sinceForHour(EVENTS_NOW_HOUR + 1000, now)).toBe(60);
  });

  it('lists the containers with restarts, deaths or OOM kills, the worst first', () => {
    const base = { start: 0, stop: 0, health_status: 5 };
    const summary = {
      ...EVENTS_SUMMARY,
      containers: [
        { id: 'a', name: 'a', ...base, die: 1, oom: 0, restart: 0 },
        { id: 'b', name: 'b', ...base, die: 0, oom: 1, restart: 0 },
        { id: 'c', name: 'c', ...base, die: 0, oom: 0, restart: 0 },
        { id: 'd', name: 'd', ...base, die: 4, oom: 0, restart: 1 },
      ],
    };
    expect(restartRows(summary).map(r => r.id)).toEqual(['b', 'd', 'a']);
    expect(restartRows(summary, 1).map(r => r.id)).toEqual(['b']);
  });
});
