import { afterEach, describe, expect, it, vi } from 'vitest';
import { categoryLabel, chartValue, tickValue } from './chartModel';
import { formatReportValue } from './formatReportValue';
import type { ReportChartOptions } from './types';

/** The formatters as they were built before the cache: a new `Intl` object on every call. Output reference. */
function legacyZonedParts(date: Date, timeZone: string): { y: string; mo: string; d: string; h: string; mi: string; s: string } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  } catch {
    return legacyZonedParts(date, 'UTC');
  }
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00';
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') === '24' ? '00' : get('hour'), mi: get('minute'), s: get('second') };
}

function legacyLabel(category: string | number, xType: 'category' | 'date' | 'number', all: (string | number)[], locale: string, timeZone = 'UTC'): string {
  if (xType === 'number' && typeof category === 'number') return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(category);
  if (xType !== 'date') return String(category);
  const date = new Date(category);
  if (Number.isNaN(date.getTime())) return String(category);
  const all2 = all.map(c => new Date(c)).filter(d => !Number.isNaN(d.getTime())).map(d => legacyZonedParts(d, timeZone));
  const subMinute = all2.some(p => p.s !== '00');
  const hourly = all2.some(p => p.h !== '00' || p.mi !== '00');
  const monthly = !hourly && all2.every(p => p.d === '01');
  const p = legacyZonedParts(date, timeZone);
  if (subMinute && all2.every(q => q.y === p.y && q.mo === p.mo && q.d === p.d)) return `${p.h}:${p.mi}:${p.s}`;
  return hourly ? `${p.mo}-${p.d} ${p.h}:${p.mi}` : monthly ? `${p.y}-${p.mo}` : `${p.y}-${p.mo}-${p.d}`;
}

const legacyTick = (value: number, locale: string, percent?: boolean) => {
  const text = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  return percent ? `${text}%` : text;
};

const series = (start: string, stepMs: number, count: number) => Array.from({ length: count }, (_, i) => new Date(Date.parse(start) + i * stepMs).toISOString());

/** Counts constructions of an `Intl` class, calling through to the real one. */
function countConstructions(name: 'DateTimeFormat' | 'NumberFormat') {
  const Real = Intl[name] as unknown as new (...args: unknown[]) => unknown;
  let count = 0;
  const Spy = new Proxy(Real, { construct: (target, args) => { count++; return Reflect.construct(target, args); }, apply: (target, _this, args) => { count++; return Reflect.apply(target, undefined, args); } });
  vi.spyOn(Intl, name).mockImplementation(Spy as never);
  return { get count() { return count; } };
}

afterEach(() => vi.restoreAllMocks());

describe('chart label formatters', () => {
  const tables: Record<string, { all: (string | number)[]; zones: string[] }> = {
    'sub-minute, one day': { all: series('2026-03-01T10:00:00Z', 10_000, 40), zones: ['UTC', 'Europe/Bucharest', 'America/New_York'] },
    'sub-minute across midnight': { all: series('2026-03-01T23:59:30Z', 10_000, 12), zones: ['UTC', 'Asia/Tokyo'] },
    hourly: { all: series('2026-03-01T00:00:00Z', 3_600_000, 30), zones: ['UTC', 'Asia/Kolkata', 'Europe/Bucharest'] },
    daily: { all: series('2026-03-01T00:00:00Z', 86_400_000, 20), zones: ['UTC', 'Europe/Bucharest'] },
    monthly: { all: ['2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z'], zones: ['UTC', 'America/New_York', 'Pacific/Auckland'] },
    // Europe/Bucharest changes to summer time on 2026-03-29 03:00 local; New York on 2026-03-08
    'summer time change': { all: series('2026-03-28T20:00:00Z', 1_800_000, 24), zones: ['Europe/Bucharest', 'America/New_York', 'Australia/Lord_Howe'] },
    'invalid zone': { all: series('2026-03-01T10:00:00Z', 10_000, 8), zones: ['Mars/Olympus', '', 'not a zone'] },
    'mixed bad dates': { all: ['2026-03-01T00:00:00Z', 'garbage', '2026-03-02T00:00:00Z', 5], zones: ['UTC'] },
    empty: { all: [], zones: ['UTC'] },
  };

  for (const [name, { all, zones }] of Object.entries(tables)) {
    it(`labels ${name} exactly as before`, () => {
      for (const zone of zones) {
        for (const locale of ['en', 'ro', 'ja']) {
          for (const c of [...all, 'not a date', '2026-03-01T10:00:20Z', 'Other', '(empty)']) {
            expect(categoryLabel(c, 'date', all, locale, zone)).toBe(legacyLabel(c, 'date', all, locale, zone));
          }
        }
      }
    });
  }

  it('labels numbers and plain categories exactly as before', () => {
    for (const locale of ['en', 'de', 'ro']) {
      for (const n of [0, 1, 1234.5678, -3.14159, 1e9, NaN]) {
        expect(categoryLabel(n, 'number', [], locale)).toBe(legacyLabel(n, 'number', [], locale));
      }
    }
    expect(categoryLabel('free', 'category', ['free'], 'en')).toBe('free');
    expect(categoryLabel(7, 'category', [7], 'en')).toBe('7');
    expect(categoryLabel('x', 'number', ['x'], 'en')).toBe('x');
  });

  it('formats ticks and values exactly as before', () => {
    const optionSets: ReportChartOptions[] = [{}, { percent: true }, { yFormat: 'bytes' }, { yFormat: 'currency', currency: 'EUR' }, { yFormat: 'percent', y2Format: 'duration' }, { y2Format: 'number' }];
    for (const locale of ['en', 'de', 'ro']) {
      for (const options of optionSets) {
        for (const v of [0, 12, 999, 1234, 56789, 1.5e6, 2.5e9, -1500, 0.25]) {
          for (const axis of ['left', 'right'] as const) {
            const format = axis === 'right' ? options.y2Format : options.yFormat;
            if (!format || format === 'number') expect(tickValue(v, axis, options, locale)).toBe(legacyTick(v, locale, options.percent));
            else expect(tickValue(v, axis, options, locale)).toBe(chartValue(v, axis, options, locale));
          }
        }
      }
      // formatReportValue against plain formatters
      expect(formatReportValue(1234.567, { type: 'number' }, locale)).toBe(new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(1234.567));
      expect(formatReportValue(12, { type: 'number', format: 'currency', currency: 'usd' }, locale)).toBe(new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(12));
      expect(formatReportValue(25, { type: 'number', format: 'percent', decimals: 1 }, locale)).toBe(new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(0.25));
      expect(formatReportValue('2026-03-01', { type: 'date' }, locale)).toBe(new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date('2026-03-01')));
      expect(formatReportValue('2026-03-01T10:00:00Z', { type: 'datetime' }, locale)).toBe(new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date('2026-03-01T10:00:00Z')));
    }
  });
});

describe('chart label cost', () => {
  it('constructs a handful of date formatters for a 360-point axis, whatever the number of labels', () => {
    const all = series('2026-03-01T10:00:00Z', 10_000, 360);
    const spy = countConstructions('DateTimeFormat');
    for (let round = 0; round < 3; round++) for (const c of all) categoryLabel(c, 'date', all, 'en', 'Europe/Bucharest');
    expect(spy.count).toBeLessThanOrEqual(2);
  });

  it('shows the constructions the old code needed (the bug), for the record', () => {
    const all = series('2026-03-01T10:00:00Z', 10_000, 360);
    const spy = countConstructions('DateTimeFormat');
    for (const c of all) legacyLabel(c, 'date', all, 'en', 'UTC');
    expect(spy.count).toBeGreaterThan(100_000);
  });

  it('remembers an invalid time zone instead of throwing for every label', () => {
    const all = series('2026-03-01T10:00:00Z', 10_000, 360);
    const spy = countConstructions('DateTimeFormat');
    for (const c of all) categoryLabel(c, 'date', all, 'en', 'Nowhere/Land');
    expect(spy.count).toBeLessThanOrEqual(3);
  });

  it('constructs the number formatter once for any number of ticks and values', () => {
    const spy = countConstructions('NumberFormat');
    for (let i = 0; i < 2000; i++) {
      tickValue(i * 37, 'left', {}, 'en-GB');
      categoryLabel(i, 'number', [], 'en-GB');
      chartValue(i, 'left', {}, 'en-GB');
    }
    expect(spy.count).toBeLessThanOrEqual(3);
  });
});
