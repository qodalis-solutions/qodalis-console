// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Chart from './Chart';
import type { ReportChartData } from './types';

beforeAll(() => {
  // jsdom has no layout: the chart measures its container
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
});
afterEach(cleanup);

const days = ['2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z', '2026-03-03T00:00:00Z'];
const base = (over: Partial<ReportChartData>): ReportChartData => ({
  kind: 'line', xType: 'date', categories: days,
  series: [{ key: 'a', label: 'Sign-ups', values: [1, 4, 2] }, { key: 'b', label: 'Bots', values: [3, null, 5] }], ...over,
});
const draw = (data: ReportChartData, options = {}) => render(<Chart data={data} options={options} ariaLabel="Sign-ups per day" />);
const marks = (series: string, kind?: string) => document.querySelectorAll(`[data-series="${series}"]${kind ? `[data-kind="${kind}"]` : ''}`);

describe('Chart', () => {
  it('draws a line per series, with gaps for null', () => {
    draw(base({}));
    expect(marks('a', 'line')).toHaveLength(1);
    const path = marks('b', 'line')[0].getAttribute('d') ?? '';
    // M … then a pen-up (null) and a second M
    expect(path.match(/M/g)).toHaveLength(2);
  });

  it('draws areas under the lines', () => {
    draw(base({ kind: 'area' }));
    expect(marks('a', 'area')).toHaveLength(1);
    expect(marks('b', 'area')).toHaveLength(1);
  });

  it('draws grouped, stacked and horizontal bars', () => {
    const data = base({ kind: 'bar', xType: 'category', categories: ['x', 'y', 'z'], series: [{ key: 'a', label: 'A', values: [1, 2, 3] }, { key: 'b', label: 'B', values: [3, 2, 1] }] });
    const { unmount } = draw(data);
    expect(marks('a', 'bar')).toHaveLength(3);
    const grouped = marks('a', 'bar')[0];
    const widthGrouped = Number(grouped.getAttribute('width'));
    // Grouped bars of two series sit side by side
    expect(Number(marks('b', 'bar')[0].getAttribute('x'))).toBeGreaterThan(Number(grouped.getAttribute('x')));
    unmount();
    draw(data, { stacked: true });
    expect(Number(marks('a', 'bar')[0].getAttribute('width'))).toBeGreaterThan(widthGrouped);
    // Stacked: the second bar starts where the first ends
    const a = marks('a', 'bar')[0];
    const b = marks('b', 'bar')[0];
    expect(Number(b.getAttribute('y')) + Number(b.getAttribute('height'))).toBeCloseTo(Number(a.getAttribute('y')), 0);
    cleanup();
    draw(data, { horizontal: true });
    const bar = marks('a', 'bar')[0];
    expect(bar.getAttribute('height')).not.toBeNull();
    expect(Number(bar.getAttribute('width'))).toBeGreaterThan(0);
    // Horizontal: the bars of the three categories sit one under another
    expect(Number(marks('a', 'bar')[1].getAttribute('y'))).toBeGreaterThan(Number(marks('a', 'bar')[0].getAttribute('y')));
  });

  it('draws a donut from the first series, with the total in the middle and a legend per slice', () => {
    draw({ kind: 'donut', xType: 'category', categories: ['free', 'pro', 'Other'], series: [{ key: 'n', label: 'Users', values: [60, 30, 10] }], total: 100 });
    expect(document.querySelectorAll('[data-slice]')).toHaveLength(3);
    expect(screen.getByText('100')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show or hide pro' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show or hide pro' }));
    expect(document.querySelectorAll('[data-slice]')).toHaveLength(2);
  });

  it('draws scatter points and a combo with bars, lines and a right axis', () => {
    const { unmount } = draw({ kind: 'scatter', xType: 'number', categories: [1, 2, 3], series: [{ key: 's', label: 'S', values: [3, 1, 2] }] });
    expect(marks('s', 'scatter')[0].querySelectorAll('circle')).toHaveLength(3);
    unmount();
    draw({
      kind: 'combo', xType: 'date', categories: days,
      series: [{ key: 'rev', label: 'Revenue', values: [100, 200, 150], kind: 'bar' }, { key: 'rate', label: 'Rate', values: [10, 40, 20], kind: 'line', axis: 'right' }],
    }, { y2Format: 'percent' });
    expect(marks('rev', 'bar')).toHaveLength(3);
    expect(marks('rate', 'line')).toHaveLength(1);
    // The right axis has its own ticks (percent)
    expect(Array.from(document.querySelectorAll('text')).some(t => /%$/.test(t.textContent ?? ''))).toBe(true);
  });

  it('shows a tooltip with every series at the hovered category', () => {
    draw(base({}));
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.pointerEnter(document.querySelector('[data-category="1"]')!);
    const tip = screen.getByRole('status');
    expect(within(tip).getByText('2026-03-02')).toBeTruthy();
    expect(within(tip).getByText('Sign-ups')).toBeTruthy();
    expect(within(tip).getByText('4')).toBeTruthy();
    expect(within(tip).getByText('—')).toBeTruthy();
    // Focus does the same for the keyboard
    fireEvent.pointerLeave(document.querySelector('[data-testid="chart-svg"]')!.parentElement!);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.focus(document.querySelector('[data-category="2"]')!);
    expect(within(screen.getByRole('status')).getByText('5')).toBeTruthy();
  });

  it('hides a series from the legend and shows it again', () => {
    draw(base({}));
    const toggle = screen.getByRole('button', { name: 'Show or hide Bots' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(marks('b')).toHaveLength(0);
    expect(marks('a')).toHaveLength(1);
    fireEvent.click(toggle);
    expect(marks('b', 'line')).toHaveLength(1);
  });

  it('switches to a table of the same numbers and back', () => {
    draw(base({}));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Sign-ups' })).toBeTruthy();
    expect(within(table).getByRole('rowheader', { name: '2026-03-01' })).toBeTruthy();
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByText('—')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chart' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(marks('a')).toHaveLength(1);
  });

  it('shows a donut table with the share of each slice', () => {
    draw({ kind: 'donut', xType: 'category', categories: ['free', 'pro'], series: [{ key: 'n', label: 'Users', values: [75, 25] }] });
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
  });

  it('says there is no data for an empty chart', () => {
    draw(base({ categories: [], series: [{ key: 'a', label: 'A', values: [] }] }));
    expect(screen.getByText('No data')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Table' })).toBeNull();
  });

  it('starts in the table view when asked', () => {
    render(<Chart data={base({})} ariaLabel="x" initialView="table" />);
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('colors series with theme tokens, so dark and light both work', () => {
    draw(base({}));
    expect(marks('a', 'line')[0].getAttribute('stroke')).toBe('var(--qcli-primary)');
    expect(marks('b', 'line')[0].getAttribute('stroke')).toBe('var(--qcli-info)');
  });

  it('keeps the last axis label inside the chart by ending it at the last point', () => {
    draw(base({}));
    const labels = Array.from(document.querySelectorAll('svg text')).filter(t => /^2026-03-0\d$/.test(t.textContent ?? ''));
    expect(labels.length).toBeGreaterThan(1);
    expect(labels[0].getAttribute('text-anchor')).toBe('middle');
    expect(labels[labels.length - 1].getAttribute('text-anchor')).toBe('end');
  });

  describe('colorOf and onSelect', () => {
    const bars = base({ kind: 'bar', xType: 'category', categories: ['x', 'y', 'z'], series: [{ key: 'a', label: 'A', values: [1, 2, 3] }, { key: 'b', label: 'B', values: [3, 2, 1] }] });

    it('changes nothing when both are absent: no pointer cursor, no extra tab stops', () => {
      draw(bars);
      expect(document.querySelector('[data-series="a"][data-kind="bar"]')!.getAttribute('role')).toBeNull();
      expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(3);
      expect(screen.queryByRole('button', { name: 'Select A' })).toBeNull();
    });

    it('takes the series colors from colorOf, falling back to the palette', () => {
      render(<Chart data={bars} ariaLabel="x" colorOf={key => (key === 'a' ? '#123456' : undefined)} />);
      expect(marks('a', 'bar')[0].getAttribute('fill')).toBe('#123456');
      expect(marks('b', 'bar')[0].getAttribute('fill')).not.toBe('#123456');
      // The legend swatch too
      const swatch = screen.getByRole('button', { name: 'Show or hide A' }).querySelector('span') as HTMLElement;
      expect(swatch.style.background).toContain('rgb(18, 52, 86)');
    });

    it('colors donut slices by category text and index', () => {
      const seen: Array<[string, number]> = [];
      render(<Chart data={{ kind: 'donut', xType: 'category', categories: ['free', 'pro'], series: [{ key: 'n', label: 'Users', values: [75, 25] }] }} ariaLabel="x" colorOf={(key, i) => { seen.push([key, i]); return key === 'pro' ? '#abcdef' : undefined; }} />);
      expect(document.querySelector('[data-slice="1"]')!.getAttribute('stroke')).toBe('#abcdef');
      expect(seen).toContainEqual(['free', 0]);
    });

    it('selects a bar by click and by Enter / Space, and makes bars keyboard reachable', () => {
      const hits: unknown[] = [];
      render(<Chart data={bars} ariaLabel="x" onSelect={h => hits.push(h)} />);
      const bar = marks('b', 'bar')[2];
      expect(bar.getAttribute('tabindex')).toBe('0');
      expect(bar.getAttribute('role')).toBe('button');
      expect(bar.getAttribute('class')).toContain('cursor-pointer');
      fireEvent.click(bar);
      fireEvent.keyDown(bar, { key: 'Enter' });
      fireEvent.keyDown(bar, { key: ' ' });
      fireEvent.keyDown(bar, { key: 'a' });
      expect(hits).toEqual(Array(3).fill({ seriesKey: 'b', category: 'z', index: 2 }));
    });

    it('still shows the tooltip when a bar is hovered', () => {
      render(<Chart data={bars} ariaLabel="x" onSelect={() => undefined} />);
      fireEvent.pointerEnter(marks('a', 'bar')[1]);
      expect(within(screen.getByRole('status')).getByText('y')).toBeTruthy();
    });

    it('selects a line point, and the line picks the nearest category', () => {
      const hits: unknown[] = [];
      render(<Chart data={base({})} ariaLabel="x" onSelect={h => hits.push(h)} />);
      const point = document.querySelector('[data-select-series="a"][data-select-index="1"]')!;
      fireEvent.click(point);
      expect(hits[0]).toEqual({ seriesKey: 'a', category: days[1], index: 1 });
      const line = document.querySelector('path[data-select-series="a"]')!;
      // jsdom has no layout: the svg box starts at 0, so clientX is the x in the chart; far right = last category
      fireEvent.click(line, { clientX: 590, clientY: 10 });
      expect(hits[1]).toEqual({ seriesKey: 'a', category: days[2], index: 2 });
      fireEvent.keyDown(line, { key: 'Enter' });
      expect(hits[2]).toEqual({ seriesKey: 'a', category: days[2], index: 2 });
    });

    it('selects an area series', () => {
      const hits: unknown[] = [];
      render(<Chart data={base({ kind: 'area' })} ariaLabel="x" onSelect={h => hits.push(h)} />);
      fireEvent.click(document.querySelector('path[data-select-series="b"]')!, { clientX: 0 });
      expect(hits).toEqual([{ seriesKey: 'b', category: days[0], index: 0 }]);
    });

    it('selects a donut slice, which has no series key', () => {
      const hits: unknown[] = [];
      render(<Chart data={{ kind: 'donut', xType: 'category', categories: ['free', 'pro'], series: [{ key: 'n', label: 'Users', values: [75, 25] }] }} ariaLabel="x" onSelect={h => hits.push(h)} />);
      const slice = document.querySelector('[data-slice="1"]')!;
      expect(slice.getAttribute('class')).toContain('cursor-pointer');
      fireEvent.click(slice);
      fireEvent.keyDown(slice, { key: 'Enter' });
      expect(hits).toEqual([{ category: 'pro', index: 1 }, { category: 'pro', index: 1 }]);
    });

    it('keeps the legend toggle working and adds a select button per entry', () => {
      const hits: unknown[] = [];
      render(<Chart data={base({})} ariaLabel="x" onSelect={h => hits.push(h)} />);
      const toggle = screen.getByRole('button', { name: 'Show or hide Bots' });
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(marks('b')).toHaveLength(0);
      expect(hits).toHaveLength(0);
      // Bots' last value is at index 2
      fireEvent.click(screen.getByRole('button', { name: 'Select Bots' }));
      expect(hits).toEqual([{ seriesKey: 'b', category: days[2], index: 2 }]);
    });
  });
});

describe('Chart cost', () => {
  it('builds few Intl formatters for 360 points and 3 series', async () => {
    const { vi } = await import('vitest');
    const counts = { date: 0, number: 0 };
    const count = (name: 'DateTimeFormat' | 'NumberFormat', key: 'date' | 'number') => {
      const Real = Intl[name] as unknown as new (...args: unknown[]) => unknown;
      vi.spyOn(Intl, name).mockImplementation(new Proxy(Real, { construct: (t, a) => { counts[key]++; return Reflect.construct(t, a); }, apply: (t, _s, a) => { counts[key]++; return Reflect.apply(t, undefined, a); } }) as never);
    };
    count('DateTimeFormat', 'date');
    count('NumberFormat', 'number');
    const categories = Array.from({ length: 360 }, (_, i) => new Date(Date.parse('2026-03-01T10:00:00Z') + i * 10_000).toISOString());
    const values = (k: number) => categories.map((_, i) => (i * k) % 97);
    const { unmount } = draw({ kind: 'line', xType: 'date', categories, series: [{ key: 'a', label: 'A', values: values(3) }, { key: 'b', label: 'B', values: values(5) }, { key: 'c', label: 'C', values: values(7) }] }, {});
    unmount();
    vi.restoreAllMocks();
    expect(counts.date).toBeLessThanOrEqual(5);
    expect(counts.number).toBeLessThanOrEqual(10);
  });
});
