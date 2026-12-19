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
});
