import { describe, expect, it } from 'vitest';
import { axisDomain, categoryLabel, chartValue, extent, seriesColor, tickValue } from './chartModel';

describe('chart model', () => {
  it('scales from zero with round ticks, and below zero for negatives', () => {
    expect(axisDomain(0, 37, false)).toEqual({ min: 0, max: 40, ticks: [0, 10, 20, 30, 40] });
    const negative = axisDomain(-15, 40, false);
    expect(negative.min).toBeLessThan(-14);
    expect(negative.ticks).toContain(0);
    expect(negative.ticks[0]).toBeLessThan(0);
  });

  it('adds up stacked series per category', () => {
    const series = [{ values: [1, 5, null] }, { values: [2, -3, 4] }];
    expect(extent(series, true, 3)).toEqual({ lo: -3, hi: 5 });
    expect(extent(series, false, 3)).toEqual({ lo: -3, hi: 5 });
    expect(extent([{ values: [1, 2] }, { values: [3, 4] }], true, 2)).toEqual({ lo: 0, hi: 6 });
  });

  it('labels date buckets as the server draws them, in the run time zone', () => {
    const days = ['2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z'];
    expect(categoryLabel(days[0], 'date', days, 'en', 'UTC')).toBe('2026-03-01');
    const months = ['2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'];
    expect(categoryLabel(months[1], 'date', months, 'en', 'UTC')).toBe('2026-02');
    // Points less than a minute apart (a live chart) show seconds, and no date when they are all on one day
    const live = ['2026-03-01T10:00:00Z', '2026-03-01T10:00:30Z', '2026-03-01T10:01:00Z'];
    expect(categoryLabel(live[1], 'date', live, 'en', 'UTC')).toBe('10:00:30');
    expect(categoryLabel(live[0], 'date', live, 'en', 'UTC')).toBe('10:00:00');
    // Across midnight the date stays
    const night = ['2026-03-01T23:59:30Z', '2026-03-02T00:00:30Z'];
    expect(categoryLabel(night[1], 'date', night, 'en', 'UTC')).toBe('03-02 00:00');
    const years = ['2025-01-01T00:00:00Z', '2026-01-01T00:00:00Z'];
    expect(categoryLabel(years[1], 'date', years, 'en', 'UTC')).toBe('2026-01');
    const hours = ['2026-03-01T10:00:00Z', '2026-03-01T11:00:00Z'];
    expect(categoryLabel(hours[0], 'date', hours, 'en', 'UTC')).toBe('03-01 10:00');
    // The run's time zone moves the buckets: Chisinau is UTC+2 in March
    expect(categoryLabel(hours[0], 'date', hours, 'en', 'Europe/Chisinau')).toBe('03-01 12:00');
    const local = ['2026-02-28T22:00:00Z', '2026-03-31T21:00:00Z'];
    expect(categoryLabel(local[0], 'date', local, 'en', 'Europe/Chisinau')).toBe('2026-03');
    expect(categoryLabel('Other', 'category', ['Other'], 'en')).toBe('Other');
    expect(categoryLabel('(empty)', 'category', ['(empty)'], 'en')).toBe('(empty)');
  });

  it('formats values per axis, percent and compact ticks', () => {
    expect(chartValue(1234.5, 'left', {}, 'en')).toBe('1,234.5');
    expect(chartValue(null, 'left', {}, 'en')).toBe('—');
    expect(chartValue(12.5, 'left', { percent: true }, 'en')).toBe('12.5%');
    expect(chartValue(50, 'right', { y2Format: 'percent' }, 'en')).toBe('50%');
    expect(chartValue(10, 'left', { yFormat: 'currency', currency: 'EUR' }, 'en')).toBe('€10.00');
    expect(tickValue(1500, 'left', {}, 'en')).toBe('1.5K');
  });

  it('colors the server "Other" neutral and wraps the palette', () => {
    expect(seriesColor(0)).toBe('var(--qcli-primary)');
    expect(seriesColor(8)).toBe(seriesColor(0));
    expect(seriesColor(3, 'Other')).toBe('var(--qcli-subtle)');
  });
});
