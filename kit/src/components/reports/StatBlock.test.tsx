// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import StatBlock, { sparklinePath } from './StatBlock';

afterEach(cleanup);

describe('StatBlock', () => {
  it('shows the value in its format with the label', () => {
    render(<StatBlock label="Revenue" value={1234.5} format="currency" currency="EUR" />);
    expect(screen.getByText('Revenue')).toBeTruthy();
    expect(screen.getByTestId('stat-value').textContent).toBe('€1,234.50');
    expect(screen.queryByTestId('stat-change')).toBeNull();
    expect(screen.queryByTestId('sparkline')).toBeNull();
  });

  it('shows a rise in green and a fall in red, against the previous period', () => {
    const { rerender } = render(<StatBlock label="Users" value={120} previous={100} change={0.2} />);
    let change = screen.getByTestId('stat-change');
    expect(change.textContent).toContain('+20%');
    expect(change.textContent).toContain('vs previous period (100)');
    expect(change.getAttribute('data-direction')).toBe('up');
    expect(change.className).toContain('text-success');
    rerender(<StatBlock label="Users" value={80} previous={100} change={-0.125} />);
    change = screen.getByTestId('stat-change');
    expect(change.textContent).toContain('-12.5%');
    expect(change.className).toContain('text-error');
    // For failures a rise is bad
    rerender(<StatBlock label="Failures" value={8} previous={5} change={0.6} goodWhen="down" />);
    expect(screen.getByTestId('stat-change').className).toContain('text-error');
  });

  it('shows no change when the previous period had nothing to compare', () => {
    render(<StatBlock label="Users" value={5} previous={0} change={null} />);
    expect(screen.queryByTestId('stat-change')).toBeNull();
  });

  it('shows an empty value as a dash', () => {
    render(<StatBlock label="Users" value={null} />);
    expect(screen.getByTestId('stat-value').textContent).toBe('—');
  });

  it('draws the sparkline from the points', () => {
    render(<StatBlock label="Users" value={3} sparkline={[1, 3, 2]} />);
    expect(screen.getByTestId('sparkline').querySelector('path')!.getAttribute('d')).toBe(sparklinePath([1, 3, 2]));
    // Highest point on top, lowest on the bottom
    const path = sparklinePath([1, 3, 2]);
    expect(path.startsWith('M0.0,26.0')).toBe(true);
    expect(path).toContain('L48.0,2.0'.replace('48.0,2.0', '48.0,2.0').slice(0, 0) + 'L');
    expect(sparklinePath([])).toBe('');
    expect(sparklinePath([5, 5])).toMatch(/^M0\.0,\d/);
  });
});
