import { describe, expect, it } from 'vitest';
import { bucketChart } from './statsModel';
import type { FlowStats } from './types';

const stats = {
  buckets: [
    { at: '2026-12-25T10:00:00.000Z', started: 3, completed: 3, failed: 0 },
    { at: '2026-12-25T11:00:00.000Z', started: 5, completed: 4, failed: 1 },
  ],
} as FlowStats;
const labels = { started: 'Started', completed: 'Completed', failed: 'Failed' };

describe('the overview chart', () => {
  it('draws Started as bars behind and Completed and Failed as lines, so equal numbers stay readable', () => {
    const chart = bucketChart(stats, labels);
    expect(chart.kind).toBe('combo');
    expect(chart.series.map(s => [s.key, s.kind])).toEqual([['started', 'bar'], ['completed', 'line'], ['failed', 'line']]);
    expect(chart.series[0].values).toEqual([3, 5]);
    expect(chart.categories).toEqual(stats.buckets.map(b => b.at));
  });
});
