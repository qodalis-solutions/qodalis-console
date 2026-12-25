import { describe, expect, it } from 'vitest';
import type { StatsPoint, SubscriberStatsRow } from '../../../api/events';
import { backlogChart, cutLast, formatCount, formatRate, gridOf, hasActivity, needsAttention, parseRange, parseRefresh, rangeWindow, rateChart } from './model';

const fmt = (n: number, o?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en', o).format(n);
const point = (t: number, over: Partial<StatsPoint> = {}): StatsPoint => ({ t, published: 0, delivered: 0, failed: 0, pending: 0, inFlight: 0, dead: 0, ...over });
const row = (over: Partial<SubscriberStatsRow>): SubscriberStatsRow => ({ key: 'k', kind: 'handler', source: 'core', delivered: 0, failed: 0, retried: 0, deadLettered: 0, pending: 0, inFlight: 0, dead: 0, rate: 0, ...over });

describe('range and refresh', () => {
  it('parses the range and falls back to an hour', () => {
    expect(parseRange('10m')).toBe('10m');
    expect(parseRange('24h')).toBe('24h');
    expect(parseRange('nope')).toBe('1h');
    expect(parseRange(null)).toBe('1h');
  });
  it('windows a range, with the step the server keeps', () => {
    expect(rangeWindow('10m', 1_000_000_000)).toEqual({ from: 1_000_000 - 600, to: 1_000_000, step: 10 });
    expect(rangeWindow('24h', 1_000_000_000).step).toBe(300);
  });
  it('parses the refresh choice', () => {
    expect(parseRefresh('5')).toBe(5);
    expect(parseRefresh('0')).toBe(0);
    expect(parseRefresh('7')).toBeNull();
    expect(parseRefresh(null)).toBeNull();
  });
});

describe('formatRate', () => {
  it.each([[0, '0/s'], [0.5, '0.5/s'], [0.25, '0.25/s'], [3.456, '3.5/s'], [12.4, '12/s'], [0.05, '3/min'], [0.0125, '0.8/min'], [0.0001, '<0.1/min']])('%s is %s', (n, text) => {
    expect(formatRate(n, fmt)).toBe(text);
  });
  it('formats counts, compact from ten thousand', () => {
    expect(formatCount(1234, fmt)).toBe('1,234');
    expect(formatCount(12_345, fmt)).toBe('12.3K');
  });
});

describe('charts', () => {
  it('lays the points on a regular grid: an interval with no point is a zero', () => {
    const grid = gridOf([point(100, { published: 5 }), point(130, { published: 10 })], 10);
    expect(grid.map(g => g.t)).toEqual([100, 110, 120, 130]);
    expect(grid[1].point).toBeNull();
    const chart = rateChart([point(100, { published: 5 }), point(130, { published: 10, failed: 3 })], 10, { published: 'P', delivered: 'D', failed: 'F' });
    expect(chart.series.find(s => s.key === 'published')!.values).toEqual([0.5, 0, 0, 1]);
    expect(chart.series.find(s => s.key === 'failed')!.values).toEqual([0, 0, 0, 0.3]);
    expect(hasActivity(chart)).toBe(true);
  });
  it('keeps only the series asked for', () => {
    expect(rateChart([point(0, { published: 1 })], 10, { published: 'P', delivered: 'D', failed: 'F' }, ['published']).series.map(s => s.key)).toEqual(['published']);
  });
  it('draws the backlog as gauges, a gap where there is no point', () => {
    const chart = backlogChart([point(0, { pending: 2 }), point(20, { pending: 4, dead: 1 })], 10, { pending: 'P', inFlight: 'I', dead: 'D' });
    expect(chart.series[0].values).toEqual([2, null, 4]);
    expect(chart.series[2].values).toEqual([0, null, 1]);
  });
  it('has no activity without points or when everything is zero', () => {
    expect(hasActivity(rateChart([], 10, { published: 'P', delivered: 'D', failed: 'F' }))).toBe(false);
    expect(hasActivity(rateChart([point(0)], 10, { published: 'P', delivered: 'D', failed: 'F' }))).toBe(false);
  });
});

describe('needsAttention', () => {
  const now = Date.parse('2026-12-26T10:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();
  it('picks dead letters, recent failures and a backlog that grows or is stuck', () => {
    const rows = [
      row({ key: 'ok', delivered: 9, lastDeliveredAt: ago(1000) }),
      row({ key: 'dead', dead: 2 }),
      row({ key: 'failing', failed: 1, lastFailedAt: ago(10 * 60_000) }),
      row({ key: 'old-failure', failed: 1, lastFailedAt: ago(3 * 3_600_000) }),
      row({ key: 'grows', pending: 5, lastDeliveredAt: ago(1000) }),
      row({ key: 'steady', pending: 5, lastDeliveredAt: ago(1000) }),
      row({ key: 'stuck', pending: 1, lastDeliveredAt: ago(5 * 60_000) }),
    ];
    const previous = new Map([['grows', 2], ['steady', 5]]);
    const result = needsAttention(rows, now, previous);
    expect(result.map(r => r.row.key)).toEqual(['dead', 'failing', 'grows', 'stuck']);
    expect(result.find(r => r.row.key === 'dead')!.reasons).toEqual(['dead']);
    expect(result.find(r => r.row.key === 'stuck')!.reasons).toEqual(['backlog']);
  });
  it('puts the subscriber with the most trouble first', () => {
    const rows = [row({ key: 'a', pending: 3 }), row({ key: 'b', dead: 1, failed: 2, lastFailedAt: ago(1000) })];
    expect(needsAttention(rows, now).map(r => r.row.key)).toEqual(['b', 'a']);
  });
  it('says nothing when all is well', () => {
    expect(needsAttention([row({ delivered: 5, lastDeliveredAt: ago(1000) })], now)).toEqual([]);
  });
});

describe('cutLast', () => {
  it('keeps the points of the last seconds before the newest', () => {
    const points = [point(100), point(400), point(650), point(700)];
    expect(cutLast(points, 600).map(p => p.t)).toEqual([400, 650, 700]);
    expect(cutLast(points, 100).map(p => p.t)).toEqual([650, 700]);
    expect(cutLast([], 600)).toEqual([]);
  });
});
