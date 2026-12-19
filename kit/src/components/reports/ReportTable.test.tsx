// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ReportTable from './ReportTable';
import type { ReportColumn } from './types';

afterEach(cleanup);

const columns: ReportColumn[] = [
  { key: 'plan', label: 'Plan', type: 'string', format: 'badge' },
  { key: 'amount', label: 'Amount', type: 'number', format: 'currency', currencyColumn: 'cur' },
  { key: 'cur', type: 'string', hidden: true },
  { key: 'share', label: 'Share', type: 'number', format: 'percent' },
  { key: 'since', label: 'Since', type: 'date' },
  { key: 'site', label: 'Site', type: 'string', format: 'link' },
];
const rows: unknown[][] = [
  ['pro', 20, 'EUR', 25, '2026-01-02', 'https://a.example'],
  ['free', 5, 'USD', 50, '2025-12-31', 'not a url'],
  ['team', 100, 'EUR', 25, '2026-03-01', null],
];
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row');

describe('ReportTable', () => {
  it('formats every cell by its column and hides the hidden ones', () => {
    render(<ReportTable columns={columns} rows={rows} />);
    expect(screen.queryByRole('columnheader', { name: 'cur' })).toBeNull();
    expect(screen.getAllByRole('columnheader')).toHaveLength(5);
    const first = within(bodyRows()[0]).getAllByRole('cell').map(c => c.textContent);
    expect(first).toEqual(['pro', '€20.00', '25%', 'Jan 2, 2026', 'https://a.example']);
    // currencyColumn: each row its own currency
    expect(within(bodyRows()[1]).getAllByRole('cell')[1].textContent).toBe('$5.00');
  });

  it('shows badges and links, and a link only for an http address', () => {
    render(<ReportTable columns={columns} rows={rows} />);
    expect(screen.getByRole('link', { name: 'https://a.example' }).getAttribute('href')).toBe('https://a.example');
    expect(screen.queryByRole('link', { name: 'not a url' })).toBeNull();
    expect(within(bodyRows()[2]).getAllByRole('cell')[4].textContent).toBe('—');
  });

  it('sorts by a header, descending on the second click, back to the order given on the third', () => {
    render(<ReportTable columns={columns} rows={rows} />);
    const plans = () => bodyRows().map(r => within(r).getAllByRole('cell')[0].textContent);
    const header = () => screen.getByRole('columnheader', { name: /Amount/ });
    fireEvent.click(within(header()).getByRole('button'));
    expect(plans()).toEqual(['free', 'pro', 'team']);
    expect(header().getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(within(header()).getByRole('button'));
    expect(plans()).toEqual(['team', 'pro', 'free']);
    expect(header().getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(within(header()).getByRole('button'));
    expect(plans()).toEqual(['pro', 'free', 'team']);
    expect(header().getAttribute('aria-sort')).toBe('none');
  });

  it('starts in the order the block gives', () => {
    render(<ReportTable columns={columns} rows={rows} sort={{ column: 'since', desc: true }} />);
    expect(bodyRows().map(r => within(r).getAllByRole('cell')[0].textContent)).toEqual(['team', 'pro', 'free']);
  });

  it('adds a totals row for the named columns', () => {
    render(<ReportTable columns={columns} rows={rows} totals={['share']} />);
    const total = document.querySelector('tfoot')!;
    expect(within(total as HTMLElement).getByText('Total')).toBeTruthy();
    expect(total.querySelector('[data-total="share"]')!.textContent).toBe('100%');
    expect(total.querySelector('[data-total="amount"]')!.textContent).toBe('');
  });

  it('totals the whole table, not only the page, and pages long tables', () => {
    const long = Array.from({ length: 60 }, (_, i) => ['p', i + 1, 'EUR', 0, '2026-01-01', null]);
    render(<ReportTable columns={columns} rows={long} totals={['amount']} pageSize={10} />);
    expect(bodyRows()).toHaveLength(10);
    // 1 + 2 + … + 60
    expect(document.querySelector('[data-total="amount"]')!.textContent).toBe('€1,830.00');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(within(bodyRows()[0]).getAllByRole('cell')[1].textContent).toBe('€11.00');
  });

  it('shows no pager for a short table and a message for no rows', () => {
    const { unmount } = render(<ReportTable columns={columns} rows={rows} />);
    expect(screen.queryByRole('navigation')).toBeNull();
    unmount();
    render(<ReportTable columns={columns} rows={[]} />);
    expect(screen.getByText('No data')).toBeTruthy();
  });
});
