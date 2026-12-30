// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, json, mountExtension, selectedText } from '@qodalis/console-kit/testing';
import type { ConsoleExtension, SqlEditorProps } from '@qodalis/console-kit';
import extension from './index';
import { CODE_REPORT, SALES, SCHEDULE, summary, reportsServer, type Options } from './test/fixtures';

// CodeMirror is covered by the kit's tests: here the editor is a text area
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  SqlEditor: (props: SqlEditorProps) => <textarea aria-label={props.ariaLabel} value={props.value} data-parameters={(props.parameters ?? []).join(',')} onChange={e => props.onChange(e.target.value)} />,
}));

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeAll(() => {
  // jsdom has no layout: the charts measure their container
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
  // ...and no Blob.text
  if (!Blob.prototype.text) {
    Blob.prototype.text = function (this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

async function renderPage(path = '/', options: Options = {}, permissions = ['*']) {
  const reports = reportsServer(options);
  fake = fakeConsole('reports', { server: reports.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return reports;
}

const calls = (r: Awaited<ReturnType<typeof renderPage>>, method: string, suffix: string) => r.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));

describe('list', () => {
  it('lists the reports with their origin and category, and opens one', async () => {
    await renderPage();
    expect(await screen.findByRole('link', { name: /Sales/ })).toBeTruthy();
    expect(screen.getAllByText('From code').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('link', { name: /Users/ }));
    await waitFor(() => expect(fake.state.path).toBe('/ratebell.users'));
  });

  it('keeps the page and the page size in the URL', async () => {
    const reports = Array.from({ length: 60 }, (_, i) => summary(`r${String(i + 1).padStart(2, '0')}`));
    const r = await renderPage('/', { reports, definitions: [SALES] });
    await screen.findByText('Report r01');
    expect(screen.queryByText('Report r21')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fake.state.path).toContain('page=2'));
    expect(await screen.findByText('Report r21')).toBeTruthy();
    expect(r.calls.some(c => c.path.includes('page=2') && c.path.includes('size=20'))).toBe(true);
  });

  it('opens on the page of the link', async () => {
    const reports = Array.from({ length: 60 }, (_, i) => summary(`r${String(i + 1).padStart(2, '0')}`));
    await renderPage('/?page=3', { reports, definitions: [SALES] });
    expect(await screen.findByText('Report r41')).toBeTruthy();
  });

  it('searches, filters by category and favorites through the URL', async () => {
    const reports = [summary('a', { title: 'Alpha', category: 'Ops' }), summary('b', { title: 'Beta', category: 'Sales', favorite: true })];
    const r = await renderPage('/', { reports, definitions: [SALES] });
    await screen.findByText('Alpha');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'bet' } });
    await waitFor(() => expect(fake.state.path).toContain('q=bet'));
    await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull());
    expect(screen.getByText('Beta')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await screen.findByText('Alpha');
    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Sales' }));
    await waitFor(() => expect(fake.state.path).toContain('category=Sales'));
    expect(r.calls.some(c => c.path.includes('category=Sales'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(fake.state.path).toContain('favorite=true'));
    await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull());
  });

  it('toggles a favorite', async () => {
    const r = await renderPage('/', { reports: [summary('a', { title: 'Alpha' })], definitions: [SALES] });
    fireEvent.click(await screen.findByRole('button', { name: 'Add to favorites: Alpha' }));
    await waitFor(() => expect(calls(r, 'PUT', '/a/favorite')).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Remove from favorites: Alpha' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: Alpha' }));
    await waitFor(() => expect(calls(r, 'DELETE', '/a/favorite')).toHaveLength(1));
  });

  it('shows New and Import only with reports:write', async () => {
    await renderPage('/', {}, ['reports:read']);
    await screen.findByRole('link', { name: /Sales/ });
    expect(screen.queryByRole('button', { name: 'New report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import JSON' })).toBeNull();
    unmount?.();
    cleanup();
    await renderPage();
    expect(await screen.findByRole('button', { name: 'New report' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New report' }));
    await waitFor(() => expect(fake.state.path).toBe('/new'));
  });

  it('imports a JSON definition and asks before overwriting an existing id', async () => {
    let attempts = 0;
    const r = await renderPage('/', {
      onImport: body => (++attempts === 1 && !body.overwrite ? json({ error: 'exists', code: 'id_taken' }, 409) : json({ ...body.definition, title: 'Imported' }, 201)),
    });
    await screen.findByRole('link', { name: /Sales/ });
    const input = screen.getByLabelText('Import JSON') as HTMLInputElement;
    const file = new File([JSON.stringify({ id: 'x', title: 'X', parameters: [], datasets: [], blocks: [] })], 'x.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });
    const dialog = await screen.findByRole('dialog');
    expect(calls(r, 'POST', '/import')[0].body).toEqual({ definition: { id: 'x', title: 'X', parameters: [], datasets: [], blocks: [] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Overwrite' }));
    await waitFor(() => expect(calls(r, 'POST', '/import')).toHaveLength(2));
    expect(calls(r, 'POST', '/import')[1].body?.overwrite).toBe(true);
    await waitFor(() => expect(fake.state.notices.some(n => n.message.includes('Imported'))).toBe(true));
  });

  it('refuses a file that is not JSON', async () => {
    await renderPage();
    await screen.findByRole('link', { name: /Sales/ });
    fireEvent.change(screen.getByLabelText('Import JSON'), { target: { files: [new File(['not json'], 'x.json')] } });
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error')).toBe(true));
  });

  it('says there is nothing without reports:read', async () => {
    await renderPage('/', {}, []);
    expect(await screen.findByText(/access/i)).toBeTruthy();
  });
});

describe('viewer', () => {
  it('runs with the default parameters and draws every kind of block', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    const run = calls(r, 'POST', '/sales/run');
    expect(run).toHaveLength(1);
    expect(run[0].body).toEqual({ params: { range: 'last-30-days', plan: null, countries: null, limit: null, vat: false }, timeZone: expect.any(String) });
    // stat with its change, chart, donut, table with totals, text
    expect(screen.getByTestId('stat-value').textContent).toBe('€430.50');
    expect(screen.getByTestId('stat-change').textContent).toContain('+23%');
    expect(document.querySelector('[data-series="signups"]')).toBeTruthy();
    expect(document.querySelectorAll('[data-slice]')).toHaveLength(2);
    const table = screen.getByRole('table', { name: 'Daily numbers' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getAllByText('€250.50').length).toBeGreaterThan(0);
    expect(document.querySelector('tfoot [data-total="revenue"]')!.textContent).toBe('€430.50');
    expect(screen.getByText('Period: last 30 days')).toBeTruthy();
  });

  it('lays the blocks out on the 12-column grid, one column on a phone', async () => {
    await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    const grid = screen.getByTestId('block-grid');
    expect(grid.className).toContain('grid-cols-1');
    expect(grid.className).toContain('sm:grid-cols-12');
    const block = (id: string) => grid.querySelector(`[data-block="${id}"]`)!;
    expect(block('revenue').className).toContain('sm:col-span-3');
    expect(block('signups').className).toContain('sm:col-span-6');
    expect(block('rows').className).toContain('sm:col-span-12');
    expect(block('rows').className).toContain('col-span-1');
  });

  it('runs again with the parameters of the form and keeps them in the URL', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('combobox', { name: /Plan/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Pro' }));
    fireEvent.click(screen.getByRole('combobox', { name: /Countries/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Romania' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: '10' } });
    fireEvent.click(screen.getByLabelText('Include VAT'));
    fireEvent.click(screen.getByRole('combobox', { name: /Period/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(calls(r, 'POST', '/sales/run')).toHaveLength(2));
    expect(calls(r, 'POST', '/sales/run')[1].body?.params).toEqual({ range: 'last-7-days', plan: 'pro', countries: ['RO'], limit: 10, vat: true });
    await waitFor(() => expect(fake.state.path).toContain('p.plan=pro'));
    expect(fake.state.path).toContain('p.range=last-7-days');
    expect(fake.state.path).toContain('p.countries=RO');
    expect(fake.state.path).toContain('p.limit=10');
  });

  it('opens a share link with its parameters and runs them', async () => {
    const r = await renderPage('/sales?p.range=2026-01-01..2026-02-01&p.plan=free&p.countries=MD&p.countries=RO');
    await screen.findByText('Sign-ups per day');
    expect(calls(r, 'POST', '/sales/run')[0].body?.params).toEqual({ range: { from: '2026-01-01', to: '2026-02-02' }, plan: 'free', countries: ['MD', 'RO'], limit: null, vat: false });
    // The custom range shows its two dates
    expect((screen.getByLabelText('Period: From') as HTMLInputElement).value).toBe('2026-01-01');
    expect((screen.getByLabelText('Period: To') as HTMLInputElement).value).toBe('2026-02-01');
  });

  it('keeps Run disabled while a parameter is invalid', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: '500' } });
    expect(screen.getByText('At most 100')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: '5' } });
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false);
    expect(calls(r, 'POST', '/sales/run')).toHaveLength(1);
  });

  it('a stat with a currencyColumn takes the currency of the first row, and the block format wins over the column format', async () => {
    const r = await renderPage('/sales', {
      runEdit: run => {
        const daily = run.datasets.daily;
        const columns = daily.columns.map(c => (c.key === 'revenue' ? { ...c, currency: undefined, currencyColumn: 'currency' } : c)).concat({ key: 'currency', type: 'string' });
        const codes = ['SEK', 'USD', 'USD'];
        return { ...run, datasets: { ...run.datasets, daily: { ...daily, columns, rows: daily.rows.map((row, i) => [...row, codes[i]]) } } };
      },
    });
    await screen.findByText('Sign-ups per day');
    const text = screen.getByTestId('stat-value').textContent ?? '';
    expect(text).toContain('SEK');
    expect(text).not.toContain('USD');
    expect(text).not.toContain('€');
    expect(r.calls.some(c => c.method === 'POST' && c.path.endsWith('/run'))).toBe(true);
  });

  it('shows a failing block with its error while the others render', async () => {
    await renderPage('/sales', { failDatasets: ['plans'] });
    await screen.findByText('Sign-ups per day');
    const mix = document.querySelector('[data-block="mix"]') as HTMLElement;
    expect(within(mix).getByRole('alert').textContent).toContain('Dataset plans failed: plans timed out');
    expect(document.querySelector('[data-series="signups"]')).toBeTruthy();
    expect(screen.getByTestId('stat-value').textContent).toBe('€430.50');
    expect(screen.getByText(/Some datasets failed/)).toBeTruthy();
  });

  it('keeps the other blocks when one block throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // A chart whose data is malformed throws while drawing: its boundary catches it
    await renderPage('/sales', { definitions: [{ ...SALES, blocks: [SALES.blocks[0], { ...SALES.blocks[1], dataset: 'daily' }] }], preview: undefined });
    await screen.findByText('Sign-ups per day');
    expect(screen.getByTestId('stat-value')).toBeTruthy();
  });

  it('downloads an export with the file name the server gives', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(saved).toEqual(['sales-2026-03-04-1000.csv']));
    const call = r.calls.find(c => c.path.includes('/sales/export?'))!;
    const query = new URLSearchParams(call.path.split('?')[1]);
    expect(query.get('format')).toBe('csv');
    expect(JSON.parse(query.get('params')!)).toEqual({ range: 'last-30-days', plan: null, countries: null, limit: null, vat: false });
    expect(query.get('timeZone')).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Saved sales-2026-03-04-1000.csv')).toBe(true));
  });

  it('offers only the formats the server announces, and reports a failed export', async () => {
    await renderPage('/sales', { caps: { formats: [{ format: 'html', title: 'HTML' }] }, export: json({ error: 'timeout', code: 'timeout' }, 408) });
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.queryByRole('menuitem', { name: 'CSV' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'HTML' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message.includes('timeout'))).toBe(true));
  });

  it('exports a chart as SVG or PNG from the chart itself, never from the whole-report menu (the server needs the block)', async () => {
    const r = await renderPage('/sales', { caps: { formats: [{ format: 'csv', title: 'CSV' }, { format: 'svg', title: 'SVG' }, { format: 'png', title: 'PNG' }] } });
    await screen.findByText('Sign-ups per day');
    const exportButtons = screen.getAllByRole('button', { name: /^Export/ });
    // the page's menu first: no block formats
    fireEvent.click(exportButtons[0]);
    expect(await screen.findByRole('menuitem', { name: 'CSV' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'SVG' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'PNG' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    // the chart's own menu
    const chartMenu = screen.getAllByRole('button', { name: /Export chart/ })[0];
    fireEvent.click(chartMenu);
    expect(screen.queryByRole('menuitem', { name: 'CSV' })).toBeNull();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'SVG' }));
    await waitFor(() => expect(r.calls.some(c => c.path.includes('/sales/export?'))).toBe(true));
    const query = new URLSearchParams(r.calls.find(c => c.path.includes('/sales/export?'))!.path.split('?')[1]);
    expect(query.get('format')).toBe('svg');
    expect(query.get('block')).toBe('signups');
  });

  it('has no export menu without any announced format', async () => {
    await renderPage('/sales', { caps: { formats: [] } });
    await screen.findByText('Sign-ups per day');
    expect(screen.queryByRole('button', { name: /Export/ })).toBeNull();
  });

  it('edits and deletes only reports made in the Console', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(fake.state.path).toBe('/sales/edit'));
    unmount?.();
    cleanup();
    const code = await renderPage('/ratebell.users');
    await screen.findByRole('heading', { name: /Users/ });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(r.calls.length).toBeGreaterThan(0);
    expect(code.calls.length).toBeGreaterThan(0);
  });

  it('asks before deleting', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(calls(r, 'DELETE', '/sales')).toHaveLength(0);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(r, 'DELETE', '/sales')).toHaveLength(1));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });

  it('duplicates into a copy that opens in the builder', async () => {
    const r = await renderPage('/ratebell.users');
    await screen.findByRole('heading', { name: /Users/ });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(calls(r, 'POST', '/ratebell.users/duplicate')).toHaveLength(1));
    await waitFor(() => expect(fake.state.path).toBe('/ratebell.users-copy/edit'));
  });

  it('shows the Schedules tab only when the server announces schedules and the user may schedule', async () => {
    await renderPage('/sales');
    expect(await screen.findByRole('tab', { name: 'Schedules' })).toBeTruthy();
    unmount?.();
    cleanup();
    await renderPage('/sales', { caps: { schedules: false } });
    await screen.findByRole('tab', { name: 'Runs' });
    expect(screen.queryByRole('tab', { name: 'Schedules' })).toBeNull();
    unmount?.();
    cleanup();
    await renderPage('/sales', {}, ['reports:read', 'reports:run']);
    await screen.findByRole('tab', { name: 'Runs' });
    expect(screen.queryByRole('tab', { name: 'Schedules' })).toBeNull();
  });

  it('marks a favorite', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    fireEvent.click(screen.getByRole('button', { name: 'Add to favorites' }));
    await waitFor(() => expect(calls(r, 'PUT', '/sales/favorite')).toHaveLength(1));
  });

  it('says so when the report does not exist', async () => {
    await renderPage('/missing');
    expect(await screen.findByText('The report could not be loaded')).toBeTruthy();
  });

  it('copies the share link', async () => {
    await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(write).toHaveBeenCalled());
    const url = (write.mock.calls[0] as unknown as [string])[0];
    expect(url).toContain('/x/reports/sales?');
    expect(url).toContain('p.range=last-30-days');
  });
});

describe('page context', () => {
  it('publishes the open report and clears it when the page unmounts', async () => {
    await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    expect(fake.state.page).toMatchObject({ plugin: 'reports', kind: 'report', id: 'sales' });
    expect(fake.state.page?.title).toEqual(expect.any(String));
    unmount?.();
    unmount = undefined;
    expect(fake.state.page).toBeUndefined();
  });
});

describe('runs tab', () => {
  it('lists the history paged in the URL, opens a run and exports one that kept its rows', async () => {
    const r = await renderPage('/sales?tab=runs');
    expect((await screen.findAllByText('Completed')).length).toBeGreaterThan(0);
    expect(calls(r, 'GET', '/sales/runs')[0].path).toContain('size=20');
    // One run kept its rows, one did not
    expect(screen.getByText('Kept')).toBeTruthy();
    expect(screen.getByText('Not kept')).toBeTruthy();
    // The page's Export (disabled: no run on this tab) and the one of the run that kept its rows
    expect(screen.getAllByRole('button', { name: /Export/ })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: /^Open / })[0]);
    await waitFor(() => expect(fake.state.path).toBe('/sales?run=run-2'));
    await screen.findByText(/Showing the run of/);
    expect(calls(r, 'GET', '/sales/runs/run-2')).toHaveLength(1);
    expect(document.querySelector('[data-series="signups"]')).toBeTruthy();
    // The stored run's parameters are in the form
    expect(calls(r, 'POST', '/sales/run')).toHaveLength(0);
  });

  it('says the rows were not kept and runs again with the same parameters', async () => {
    const r = await renderPage('/sales?run=run-1');
    expect(await screen.findByText(/rows of this run were not kept/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run again with these parameters' }));
    await waitFor(() => expect(calls(r, 'POST', '/sales/run')).toHaveLength(1));
    expect(calls(r, 'POST', '/sales/run')[0].body?.params.range).toBe('last-7-days');
  });

  it('exports a stored run through its own route', async () => {
    const r = await renderPage('/sales?tab=runs');
    await screen.findByText('Kept');
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    fireEvent.click(screen.getAllByRole('button', { name: /Export/ })[1]);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(saved).toEqual(['run.csv']));
    expect(r.calls.some(c => c.path.includes('/sales/runs/run-2/export?format=csv'))).toBe(true);
  });
});

describe('pinning', () => {
  it('pins a stat or chart block to the Overview card and runs it there', async () => {
    const r = await renderPage('/sales');
    await screen.findByText('Sign-ups per day');
    // Only stat and chart blocks can be pinned
    expect(screen.getAllByRole('button', { name: 'Pin to Overview' })).toHaveLength(3);
    fireEvent.click(within(document.querySelector('[data-block="revenue"]') as HTMLElement).getByRole('button', { name: 'Pin to Overview' }));
    expect(within(document.querySelector('[data-block="revenue"]') as HTMLElement).getByRole('button', { name: 'Unpin' }).getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem('qd.reports.pins.1')!)).toEqual([{ reportId: 'sales', blockId: 'revenue', params: { range: 'last-30-days', plan: null, countries: null, limit: null, vat: false } }]);
    expect(r.calls.length).toBeGreaterThan(0);

    unmount?.();
    cleanup();
    // The Overview card: a run of the report with the pinned parameters, only the pinned block
    const card = reportsServer();
    fake = fakeConsole('reports', { server: card.server });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanupCard = await (module.overview!.cards![0].mount(host, fake.context) as Promise<() => void> | (() => void));
    await screen.findByTestId('stat-value');
    const run = card.calls.filter(c => c.path.endsWith('/sales/run'));
    expect(run).toHaveLength(1);
    expect(run[0].body?.params).toEqual({ range: 'last-30-days', plan: null, countries: null, limit: null, vat: false });
    expect(document.querySelector('[data-series="signups"]')).toBeNull();
    // Unpinning from the card removes it
    fireEvent.click(screen.getByRole('button', { name: 'Unpin' }));
    expect(JSON.parse(localStorage.getItem('qd.reports.pins.1')!)).toEqual([]);
    expect(await screen.findByText(/Pin a stat or a chart/)).toBeTruthy();
    if (typeof cleanupCard === 'function') cleanupCard();
    host.remove();
  });

  it('shows how to pin when nothing is pinned, and survives blocked storage', async () => {
    const card = reportsServer();
    fake = fakeConsole('reports', { server: card.server });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const cleanupCard = await (module.overview!.cards![0].mount(host, fake.context) as Promise<() => void> | (() => void));
    expect(await screen.findByText(/Pin a stat or a chart/)).toBeTruthy();
    if (typeof cleanupCard === 'function') cleanupCard();
    host.remove();
  });
});

describe('schedules tab', () => {
  it('lists the schedules with their last run', async () => {
    await renderPage('/sales?tab=schedules');
    expect(await screen.findByText('Weekly sales')).toBeTruthy();
    expect(screen.getAllByText('0 8 * * 1', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getByText('completed')).toBeTruthy();
    expect(screen.getByText('email: owner@example.com')).toBeTruthy();
  });

  it('runs now, disables and deletes (asking)', async () => {
    const r = await renderPage('/sales?tab=schedules');
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Run now Weekly sales' }));
    await waitFor(() => expect(calls(r, 'POST', '/schedules/s1/run-now')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Disable Weekly sales' }));
    await waitFor(() => expect(calls(r, 'PUT', '/schedules/s1')).toHaveLength(1));
    expect(calls(r, 'PUT', '/schedules/s1')[0].body?.enabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Weekly sales' }));
    const dialog = await screen.findByRole('dialog');
    expect(calls(r, 'DELETE', '/schedules/s1')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(r, 'DELETE', '/schedules/s1')).toHaveLength(1));
  });

  it('adds a schedule: Save stays disabled until the form is valid, then sends it', async () => {
    const r = await renderPage('/sales?tab=schedules');
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Add schedule' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Monday report' } });
    // Formats: PDF is the default pick (the server announces it)
    expect(save.disabled).toBe(false);
    // The weekly preset has a day of the week; the cron is shown
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Repeat' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Every week' }));
    expect(within(dialog).getByTestId('cron-preview').textContent).toBe('0 8 * * 1');
    fireEvent.change(within(dialog).getByLabelText(/^Time \*$/), { target: { value: '09:30' } });
    expect(within(dialog).getByTestId('cron-preview').textContent).toBe('30 9 * * 1');
    fireEvent.click(save);
    await waitFor(() => expect(calls(r, 'POST', '/sales/schedules')).toHaveLength(1));
    const body = calls(r, 'POST', '/sales/schedules')[0].body!;
    expect(body).toMatchObject({ name: 'Monday report', cron: '30 9 * * 1', formats: ['pdf'], delivery: null, enabled: true, params: { range: 'last-30-days', plan: null, countries: null, limit: null, vat: false } });
    expect(typeof body.timeZone).toBe('string');
  });

  it('the schedule\u2019s time zone is chosen from the kit\u2019s searchable list and sent as the IANA name', async () => {
    const r = await renderPage('/sales?tab=schedules');
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Add schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Tokyo report' } });
    await chooseOption(/^Time zone/, /Asia\/Tokyo/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(r, 'POST', '/sales/schedules')).toHaveLength(1));
    expect(calls(r, 'POST', '/sales/schedules')[0].body!.timeZone).toBe('Asia/Tokyo');
  });

  it('validates a custom cron and the recipients of a messaging delivery', async () => {
    const r = await renderPage('/sales?tab=schedules');
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Add schedule' }));
    const dialog = await screen.findByRole('dialog');
    const save = () => within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Custom' } });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Repeat' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Custom (cron)' }));
    fireEvent.change(within(dialog).getByLabelText(/Cron expression/), { target: { value: 'every day' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Cron expression/), { target: { value: '*/15 * * * *' } });
    expect(save().disabled).toBe(false);
    // Messaging: a channel and recipients
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Delivery' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Send with messaging' }));
    expect(save().disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('combobox', { name: /^Recipients/ }));
    const to = screen.getByRole('combobox', { name: 'Search…' });
    fireEvent.change(to, { target: { value: 'ana@example.com' } });
    fireEvent.keyDown(to, { key: 'Enter' });
    // A pasted list becomes one chip per address
    fireEvent.paste(to, { clipboardData: { getData: () => 'bo@example.com; user:42, ana@example.com' } });
    expect(selectedText(/^Recipients/)).toEqual(['ana@example.com', 'bo@example.com', 'user:42']);
    fireEvent.keyDown(to, { key: 'Escape' });
    expect(save().disabled).toBe(false);
    expect(within(dialog).getByRole('switch', { name: /Attach the files/ }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(within(dialog).getByLabelText(/Attach the files/));
    fireEvent.click(save());
    await waitFor(() => expect(calls(r, 'POST', '/sales/schedules')).toHaveLength(1));
    expect(calls(r, 'POST', '/sales/schedules')[0].body).toMatchObject({ cron: '*/15 * * * *', delivery: { kind: 'messaging', channel: 'email', to: ['ana@example.com', 'bo@example.com', 'user:42'], attach: true } });
  });

  it('the schedule channel is a select of the messaging channels with typed text accepted, a text field without the provider', async () => {
    const r = await renderPage('/sales?tab=schedules', { choices: { 'messaging.channels': [{ value: 'email' }, { value: 'telegram' }] } });
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Add schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Delivery' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Send with messaging' }));
    await waitFor(() => expect(r.calls.some(c => c.path.startsWith('/api/v1/qd/choices/messaging.channels'))).toBe(true));
    await act(async () => {});
    await chooseOption(/^Channel/, 'telegram');
    expect(within(dialog).getByRole('combobox', { name: /^Channel/ }).textContent).toContain('telegram');
    fireEvent.click(within(dialog).getByRole('combobox', { name: /^Channel/ }));
    fireEvent.change(await screen.findByRole('combobox', { name: /Search/ }), { target: { value: 'matrix' } });
    fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    expect(within(dialog).getByRole('combobox', { name: /^Channel/ }).textContent).toContain('matrix');
  });

  it('offers a delivery only when the server announces it, and the attachment option likewise', async () => {
    await renderPage('/sales?tab=schedules', { caps: { delivery: ['hook'], attachments: false } });
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Add schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Delivery' }));
    expect(await screen.findByRole('option', { name: 'Hand to the app (hook)' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Send with messaging' })).toBeNull();
  });

  it('edits a schedule with its current values', async () => {
    const r = await renderPage('/sales?tab=schedules');
    await screen.findByText('Weekly sales');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Weekly sales' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Weekly sales');
    expect(within(dialog).getByTestId('cron-preview').textContent).toBe('0 8 * * 1');
    expect(selectedText(/^Recipients/)).toEqual(['owner@example.com']);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Weekly sales 2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(r, 'PUT', '/schedules/s1')).toHaveLength(1));
    expect(calls(r, 'PUT', '/schedules/s1')[0].body).toMatchObject({ name: 'Weekly sales 2', cron: SCHEDULE.cron, params: { range: 'last-7-days' }, delivery: SCHEDULE.delivery });
  });
});

describe('definition sources', () => {
  const SOURCES_LIST = [
    { id: 'files', title: 'Report files', kind: 'directory', mode: 'code' as const, reports: 2, lastLoadedAt: '2026-12-20T08:00:00Z' },
    { id: 'starter', title: 'Starter set', kind: 'url', mode: 'seed' as const, reports: 1, lastLoadedAt: null, error: 'Reports: source starter: https://x/y.json: blocks[0]: unknown type' },
  ];
  const FROM_FILES = { ...CODE_REPORT, id: 'from-files', title: 'Users file report', originSource: 'files', originDetail: 'reports/users.json' };
  const SEEDED = { ...SALES, id: 'seeded', title: 'Seeded one', origin: 'ui' as const, originSource: 'starter', originDetail: 'https://x/y.json' };
  const defs = [SALES, CODE_REPORT, FROM_FILES, SEEDED];
  const reports = defs.map(d => summary(d.id, { title: d.title, origin: d.origin, originSource: d.originSource, originDetail: d.originDetail }));

  it('says "From <source title>" with the detail as tooltip, and keeps "From code" without a source', async () => {
    await renderPage('/', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    await screen.findByText('Users file report');
    const badge = (await screen.findAllByText('From Report files'))[0];
    expect(badge.closest('[title]')?.getAttribute('title')).toBe('reports/users.json');
    expect(screen.getAllByText('From code').length).toBeGreaterThan(0);
  });

  it('filters by source id, offering the sources and "Made in the Console"', async () => {
    const r = await renderPage('/', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    await screen.findByText('Users file report');
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Origin' })[0] ?? screen.getByLabelText('Origin'));
    fireEvent.click(await screen.findByRole('option', { name: 'From Report files' }));
    await waitFor(() => expect(fake.state.path).toContain('origin=files'));
    await waitFor(() => expect(r.calls.some(c => c.path.includes('origin=files'))).toBe(true));
    expect(screen.queryByText('Seeded one')).toBeNull();
  });

  it('older servers: no panel, no source entries, today\'s badge', async () => {
    await renderPage('/', { reports, definitions: defs });
    await screen.findByText('Users file report');
    expect(screen.queryByRole('tab', { name: 'Definition sources' })).toBeNull();
    expect(screen.queryByText('From Report files')).toBeNull();
    // the source id stands in for its title when the sources list is not available
    expect(screen.getAllByText('From files').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Reload source' })).toBeNull();
  });

  it('shows the sources panel to reports:admin with state, error and Reload', async () => {
    const r = await renderPage('/', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    fireEvent.click(await screen.findByRole('tab', { name: 'Definition sources' }));
    expect(await screen.findByText('Report files')).toBeTruthy();
    expect(screen.getByText('directory')).toBeTruthy();
    expect(screen.getByText('Never')).toBeTruthy();
    const error = screen.getByRole('alert');
    expect(error.getAttribute('title')).toContain('unknown type');
    fireEvent.click(screen.getByRole('button', { name: 'Reload: Starter set' }));
    await waitFor(() => expect(calls(r, 'POST', '/definition-sources/starter/reload')).toHaveLength(1));
  });

  it('hides the panel from users without reports:admin', async () => {
    const r = await renderPage('/', { reports, definitions: defs, definitionSources: SOURCES_LIST }, ['reports:read', 'reports:run']);
    await screen.findByText('Users file report');
    expect(screen.queryByRole('tab', { name: 'Definition sources' })).toBeNull();
    expect(calls(r, 'GET', '/definition-sources')).toHaveLength(0);
  });

  it('reloads a report\'s source from the viewer (admin, report with originSource)', async () => {
    const r = await renderPage('/from-files', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    fireEvent.click(await screen.findByRole('button', { name: 'Reload source' }));
    await waitFor(() => expect(calls(r, 'POST', '/definition-sources/files/reload')).toHaveLength(1));
  });

  it('has no Reload source for a report without originSource or for non-admins', async () => {
    await renderPage('/sales', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    await screen.findByRole('button', { name: 'Copy link' });
    expect(screen.queryByRole('button', { name: 'Reload source' })).toBeNull();
    cleanup();
    unmount?.();
    await renderPage('/from-files', { reports, definitions: defs, definitionSources: SOURCES_LIST }, ['reports:read', 'reports:run']);
    await screen.findByRole('button', { name: 'Copy link' });
    expect(screen.queryByRole('button', { name: 'Reload source' })).toBeNull();
  });

  it('notes on a seeded UI report where it was seeded from', async () => {
    await renderPage('/seeded', { reports, definitions: defs, definitionSources: SOURCES_LIST });
    expect(await screen.findByText('Seeded from Starter set')).toBeTruthy();
  });

  it('uses originTitle without the sources list (badge and "Seeded from")', async () => {
    const titled = [
      { ...FROM_FILES, originTitle: 'Report files' },
      { ...SEEDED, originTitle: 'Starter set' },
    ];
    const list = titled.map(d => summary(d.id, { title: d.title, origin: d.origin, originSource: d.originSource, originTitle: d.originTitle }));
    await renderPage('/', { reports: list, definitions: titled });
    expect((await screen.findAllByText('From Report files')).length).toBeGreaterThan(0);
    cleanup();
    unmount?.();
    await renderPage('/seeded', { reports: list, definitions: titled });
    expect(await screen.findByText('Seeded from Starter set')).toBeTruthy();
  });
});
