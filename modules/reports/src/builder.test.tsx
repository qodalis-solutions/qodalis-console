// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension, SqlEditorProps } from '@qodalis/console-kit';
import extension from './index';
import { CODE_REPORT, SALES, reportsServer, type Options } from './test/fixtures';

vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  SqlEditor: (props: SqlEditorProps) => <textarea aria-label={props.ariaLabel} value={props.value} data-parameters={(props.parameters ?? []).join(',')} onChange={e => props.onChange(e.target.value)} />,
}));

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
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

const PERMISSION_CATALOG = [
  { name: 'reports:read', description: 'See reports', group: 'Reports', surface: 'cli' },
  { name: 'jobs:read', description: 'See jobs and their runs', group: 'Jobs', surface: 'cli' },
];

async function renderBuilder(path: string, options: Options = {}, permissions = ['*'], catalog: Response | null = null) {
  const reports = reportsServer(options);
  // The permission catalog (users plugin) is answered here; without one the route is not found, as on a server without it
  const server: typeof reports.server = (p, init) => (p.startsWith('/api/v1/qcli/permissions') ? (catalog?.clone() ?? json({ error: 'Not Found' }, 404)) : reports.server(p, init));
  fake = fakeConsole('reports', { server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return reports;
}

const calls = (r: Awaited<ReturnType<typeof renderBuilder>>, method: string, suffix: string) => r.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const pick = async (combo: string | RegExp, option: string | RegExp, scope: HTMLElement | Document = document) => {
  fireEvent.click(within(scope as HTMLElement).getByRole('combobox', { name: combo }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('builder: validation and saving', () => {
  it('keeps Save disabled while the report is invalid and lists what to fix', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    expect(save().disabled).toBe(true);
    const problems = screen.getByTestId('builder-problems');
    expect(problems.textContent).toContain('id');
    expect(problems.textContent).toContain('title');
    expect(problems.textContent).toContain('blocks');
    fireEvent.change(screen.getByLabelText(/^Id \*$/), { target: { value: 'Bad Id' } });
    expect(screen.getByText(/Lowercase letters, digits/, { selector: 'p[role="alert"]' })).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Id \*$/), { target: { value: 'weekly.users' } });
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Weekly users' } });
    // Still no block
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add Text' }));
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('builder-problems').textContent).toContain('blocks[0].markdown');
    fireEvent.change(screen.getByLabelText('Markdown'), { target: { value: 'Hello' } });
    expect(save().disabled).toBe(false);
    expect(screen.queryByTestId('builder-problems')).toBeNull();
  });

  it('creates a report with a SQL dataset and a block, and opens it', async () => {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.change(screen.getByLabelText(/^Id \*$/), { target: { value: 'weekly.users' } });
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Weekly users' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }));
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: 'range' } });
    await pick('Type', 'Date range');
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    await pick('Data source', /^main/);
    fireEvent.change(screen.getByLabelText('SQL query'), { target: { value: 'SELECT 1 AS n WHERE 1 >= 0' } });
    // The editor completes the parameters of the report
    expect(screen.getByLabelText('SQL query').getAttribute('data-parameters')).toBe('range_from,range_to');
    fireEvent.click(screen.getByRole('button', { name: 'Add Stat' }));
    await pick('Dataset', 'data1', screen.getByRole('group', { name: /Block 1/ }) as HTMLElement).catch(() => {});
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Value column'), { target: { value: 'n' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(r, 'POST', '/reports').filter(c => c.path.endsWith('/reports'))).toHaveLength(1));
    const body = calls(r, 'POST', '/reports').find(c => c.path.endsWith('/reports'))!.body!;
    expect(body).toMatchObject({
      id: 'weekly.users',
      title: 'Weekly users',
      parameters: [{ key: 'range', type: 'dateRange' }],
      datasets: [{ id: 'data1', source: { provider: 'data-explorer', source: 'main', query: 'SELECT 1 AS n WHERE 1 >= 0' } }],
      blocks: [{ id: 'b1', type: 'stat', dataset: 'data1', value: 'n', width: 3 }],
    });
    expect('version' in body).toBe(false);
    await waitFor(() => expect(fake.state.path).toBe('/weekly.users'));
  });

  it('picks the required permission from the server’s catalog, and can clear it', async () => {
    await renderBuilder('/new', {}, ['*'], json(PERMISSION_CATALOG));
    await screen.findByRole('heading', { name: 'New report' });
    expect(fake.state.requests.some(r => r.path === '/api/v1/qcli/permissions?all=true')).toBe(true);
    await pick('Required permission', /See jobs and their runs/);
    expect(screen.getByRole('combobox', { name: 'Required permission' }).textContent).toContain('See jobs and their runs');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('combobox', { name: 'Required permission' }).textContent).not.toContain('See jobs');
  });

  it('types the required permission when the server lists none (404)', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('combobox', { name: 'Required permission' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search…' }), { target: { value: 'deploy:run' } });
    fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    expect(screen.getByRole('combobox', { name: 'Required permission' }).textContent).toContain('deploy:run');
  });

  it('shows an id that is taken, and any other refusal of the server', async () => {
    await renderBuilder('/new', { onPost: () => json({ error: 'taken', code: 'id_taken' }, 409) });
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.change(screen.getByLabelText(/^Id \*$/), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Text' }));
    fireEvent.change(screen.getByLabelText('Markdown'), { target: { value: 'hi' } });
    fireEvent.click(save());
    expect((await screen.findByText(/already exists/, { selector: '[role="alert"] *, [role="alert"]' })).textContent).toContain('already exists');
    expect(fake.state.path).toBe('/new');
  });

  it('edits a report: saves with the version it was opened at', async () => {
    const r = await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    expect((screen.getByLabelText(/^Id \*$/) as HTMLInputElement).disabled).toBe(true);
    expect(save().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Sales 2' } });
    fireEvent.click(save());
    await waitFor(() => expect(calls(r, 'PUT', '/sales')).toHaveLength(1));
    expect(calls(r, 'PUT', '/sales')[0].body).toMatchObject({ id: 'sales', title: 'Sales 2', version: 3 });
    await waitFor(() => expect(fake.state.path.startsWith('/sales')).toBe(true));
    expect(fake.state.path.startsWith('/sales/edit')).toBe(false);
  });

  it('asks to reload on a stale version, and can keep the edits on top of the latest one', async () => {
    let first = true;
    const r = await renderBuilder('/sales/edit', {
      definitions: [SALES],
      onPut: (_id, body) => {
        if (first) {
          first = false;
          return json({ error: 'changed', code: 'stale_version' }, 409);
        }
        return json({ ...body, version: 5 });
      },
    });
    await screen.findByRole('heading', { name: /Edit Sales/ });
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Mine' } });
    fireEvent.click(save());
    expect(await screen.findByText(/Someone saved this report after you opened it/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    // Reload drops the edits
    fireEvent.click(screen.getByRole('button', { name: 'Reload (drop my edits)' }));
    await waitFor(() => expect((screen.getByLabelText(/^Title \*$/) as HTMLInputElement).value).toBe('Sales'));
    expect(screen.queryByText(/Someone saved this report/)).toBeNull();
    expect(r.calls.filter(c => c.method === 'GET' && c.path.endsWith('/reports/sales')).length).toBeGreaterThan(1);
    // Keep my edits: save again
    first = true;
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Mine again' } });
    fireEvent.click(save());
    await screen.findByText(/Someone saved this report/);
    fireEvent.click(screen.getByRole('button', { name: 'Keep my edits' }));
    await waitFor(() => expect(save().disabled).toBe(false));
    expect((screen.getByLabelText(/^Title \*$/) as HTMLInputElement).value).toBe('Mine again');
    fireEvent.click(save());
    await waitFor(() => expect(calls(r, 'PUT', '/sales')).toHaveLength(3));
  });

  it('does not edit a report from code: it offers a duplicate', async () => {
    const r = await renderBuilder('/ratebell.users/edit');
    expect(await screen.findByText(/comes from code and cannot be edited here/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(calls(r, 'POST', '/ratebell.users/duplicate')).toHaveLength(1));
    expect(CODE_REPORT.origin).toBe('code');
  });

  it('is closed without reports:write', async () => {
    await renderBuilder('/new', {}, ['reports:read']);
    expect(await screen.findByText(/access/i)).toBeTruthy();
  });

  it('exports the definition as JSON without the server fields, and imports a file into the draft', async () => {
    await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    let saved: Blob | undefined;
    Object.assign(URL, { createObjectURL: (b: Blob) => { saved = b; return 'blob:x'; }, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));
    expect(names).toEqual(['sales.json']);
    const exported = JSON.parse(await saved!.text());
    expect(exported.id).toBe('sales');
    expect(exported.origin).toBeUndefined();
    expect(exported.version).toBeUndefined();
    expect(exported.blocks).toHaveLength(5);
    // Import replaces the draft (the id of a saved report stays)
    const file = new File([JSON.stringify({ id: 'other', title: 'Imported title', parameters: [], datasets: [], blocks: [{ id: 'n', type: 'text', markdown: 'x' }] })], 'r.json');
    fireEvent.change(screen.getByLabelText('Import JSON'), { target: { files: [file] } });
    await waitFor(() => expect((screen.getByLabelText(/^Title \*$/) as HTMLInputElement).value).toBe('Imported title'));
    expect((screen.getByLabelText(/^Id \*$/) as HTMLInputElement).value).toBe('sales');
  });
});

describe('builder: parameters, datasets and blocks', () => {
  it('checks parameter keys and enum options', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }));
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: '1bad' } });
    expect(screen.getByTestId('builder-problems').textContent).toContain('parameters[0].key');
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: 'plan' } });
    await pick('Type', 'One of a list');
    expect(screen.getByTestId('builder-problems').textContent).toContain('parameters[0].options');
    fireEvent.change(screen.getByLabelText('Value 1'), { target: { value: 'pro' } });
    expect(screen.getByTestId('builder-problems').textContent).not.toContain('parameters[0].options');
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }));
    fireEvent.change(screen.getAllByLabelText('Key')[1], { target: { value: 'plan' } });
    expect(screen.getByTestId('builder-problems').textContent).toContain('“plan” is used twice');
  });

  it('previews a dataset with 200 rows and feeds the block forms from its columns', async () => {
    const r = await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    const dataset = document.querySelector('[data-dataset="daily"]') as HTMLElement;
    fireEvent.click(within(dataset).getByRole('button', { name: 'Preview (200 rows)' }));
    await waitFor(() => expect(calls(r, 'POST', '/preview')).toHaveLength(1));
    const body = calls(r, 'POST', '/preview')[0].body!;
    expect(body.maxRows).toBe(200);
    expect(body.definition.datasets).toHaveLength(1);
    expect(body.definition.datasets[0].id).toBe('daily');
    expect(body.params.range).toBe('last-30-days');
    const preview = await within(dataset).findByTestId('dataset-preview');
    expect(within(preview).getByText('Rows shown: 3')).toBeTruthy();
    expect(within(preview).getAllByRole('row')).toHaveLength(4);
    // The chart block's column fields suggest the preview's columns
    const chart = document.querySelector('[data-block-editor="signups"]') as HTMLElement;
    const options = Array.from(chart.querySelectorAll('datalist option')).map(o => o.getAttribute('value'));
    expect(options).toEqual(expect.arrayContaining(['day', 'revenue', 'signups']));
  });

  it('shows a failing preview as an error', async () => {
    await renderBuilder('/sales/edit', { preview: () => json({ error: 'syntax error near FROM', code: 'invalid_definition' }, 400) });
    await screen.findByRole('heading', { name: /Edit Sales/ });
    fireEvent.click(within(document.querySelector('[data-dataset="daily"]') as HTMLElement).getByRole('button', { name: 'Preview (200 rows)' }));
    expect(await screen.findByText('syntax error near FROM')).toBeTruthy();
  });

  it('lays blocks out: type, width, title, move and remove', async () => {
    await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    const ids = () => Array.from(document.querySelectorAll('[data-block-editor]')).map(e => e.getAttribute('data-block-editor'));
    expect(ids()).toEqual(['revenue', 'signups', 'mix', 'rows', 'note']);
    const second = document.querySelector('[data-block-editor="signups"]') as HTMLElement;
    fireEvent.click(within(second).getByRole('button', { name: 'Move up' }));
    expect(ids().slice(0, 2)).toEqual(['signups', 'revenue']);
    fireEvent.click(within(document.querySelector('[data-block-editor="signups"]') as HTMLElement).getByRole('button', { name: 'Move down' }));
    expect(ids().slice(0, 2)).toEqual(['revenue', 'signups']);
    // Width must be 1-12
    fireEvent.change(within(second).getByLabelText('Width (1-12)'), { target: { value: '13' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(within(second).getByLabelText('Width (1-12)'), { target: { value: '8' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(within(document.querySelector('[data-block-editor="note"]') as HTMLElement).getByRole('button', { name: 'Remove' }));
    expect(ids()).toEqual(['revenue', 'signups', 'mix', 'rows']);
  });

  it('shows the chart form of a combo with a right axis', async () => {
    await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    const chart = document.querySelector('[data-block-editor="signups"]') as HTMLElement;
    expect(within(chart).queryByRole('combobox', { name: 'Axis' })).toBeNull();
    await pick('Chart type', 'Bars and lines', chart);
    expect(within(chart).getByRole('combobox', { name: 'Axis' })).toBeTruthy();
    expect(within(chart).getByRole('combobox', { name: 'Drawn as' })).toBeTruthy();
    expect(within(chart).getByLabelText('Stacked')).toBeTruthy();
    await pick('Chart type', 'Donut', chart);
    expect(within(chart).queryByRole('button', { name: 'Add series' })).toBeNull();
  });

  it('previews the whole report with the blocks', async () => {
    const r = await renderBuilder('/sales/edit');
    await screen.findByRole('heading', { name: /Edit Sales/ });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh preview' }));
    await screen.findByTestId('block-grid');
    const preview = calls(r, 'POST', '/preview').at(-1)!.body!;
    expect(preview.definition.blocks).toHaveLength(5);
    expect(preview.definition.origin).toBeUndefined();
    expect(document.querySelector('[data-series="signups"]')).toBeTruthy();
  });
});

describe('builder: visual mode', () => {
  async function visualDataset() {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    // The first source that can build visually is the one added
    fireEvent.click(await screen.findByRole('combobox', { name: 'Data source' }));
    fireEvent.click(await screen.findByRole('option', { name: /^main/ }));
    const dataset = () => document.querySelector('[data-dataset="data1"]') as HTMLElement;
    await within(dataset()).findByRole('combobox', { name: 'Table' });
    await pick('Table', 'users', dataset());
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add column' }));
    await pick('Column', 't0.plan', within(dataset()).getByRole('group', { name: 'Column 1' }));
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add column' }));
    const second = within(dataset()).getByRole('group', { name: 'Column 2' });
    await pick('Aggregate', 'Count', second);
    await pick('Column', '*', second);
    return { r, dataset };
  }

  it('builds a query from a table, columns with an aggregate, and shows the SQL the server compiles', async () => {
    const { r, dataset } = await visualDataset();
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Show query' }));
    await waitFor(() => expect(calls(r, 'POST', '/compile')).toHaveLength(1));
    expect(calls(r, 'POST', '/compile')[0].body).toEqual({
      provider: 'data-explorer',
      source: 'main',
      model: { from: { table: 'users', alias: 't0' }, columns: [{ column: 't0.plan' }, { column: '*', aggregate: 'count' }], joins: [], where: [], orderBy: [] },
    });
    expect((await within(dataset()).findByTestId('compiled-sql')).textContent).toContain('GROUP BY');
  });

  it('adds a condition with a literal and one with a report parameter, an order and a limit', async () => {
    const { r, dataset } = await visualDataset();
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add filter' }));
    const filter = within(dataset()).getByRole('group', { name: 'Filter 1' });
    await pick('Column', 't0.plan', filter);
    fireEvent.change(within(filter).getByLabelText('Value'), { target: { value: 'pro' } });
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add order' }));
    await pick('Column', 'count', within(dataset()).getByRole('group', { name: 'Order 1' }));
    fireEvent.click(within(dataset()).getByLabelText('Descending'));
    fireEvent.change(within(dataset()).getByLabelText('Row limit'), { target: { value: '10' } });
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Show query' }));
    await waitFor(() => expect(calls(r, 'POST', '/compile')).toHaveLength(1));
    const model = calls(r, 'POST', '/compile')[0].body!.model;
    expect(model.where).toEqual([{ column: 't0.plan', op: '=', value: 'pro' }]);
    expect(model.orderBy).toEqual([{ column: 'count', desc: true }]);
    expect(model.limit).toBe(10);
  });

  it('joins a second table on matching columns', async () => {
    const { r, dataset } = await visualDataset();
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add join' }));
    const join = within(dataset()).getByRole('group', { name: 'Join 1' });
    await pick('Table', 'orders', join);
    await pick('Column (left)', 't0.id', join);
    await pick('Column (right)', 't1.user_id', join);
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Show query' }));
    await waitFor(() => expect(calls(r, 'POST', '/compile')).toHaveLength(1));
    expect(calls(r, 'POST', '/compile')[0].body!.model.joins).toEqual([{ table: 'orders', alias: 't1', type: 'inner', on: [{ left: 't0.id', right: 't1.user_id' }] }]);
  });

  it('converts to SQL: the dataset becomes the compiled query, with the bound literals written in', async () => {
    const { r, dataset } = await visualDataset();
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Convert to query' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Convert to query' }));
    await waitFor(() => expect(calls(r, 'POST', '/compile')).toHaveLength(1));
    const editor = (await within(dataset()).findByLabelText('SQL query')) as HTMLTextAreaElement;
    expect(editor.value).toBe(`SELECT "t0"."plan", COUNT(*) AS "count" FROM "users" AS "t0" WHERE "t0"."plan" = 'pro' GROUP BY "t0"."plan"`);
    // Visual mode is not offered back without a warning
    expect(within(dataset()).queryByRole('button', { name: 'Show query' })).toBeNull();
  });

  it('shows the error of a model the server cannot compile, and keeps the dataset visual', async () => {
    const r = await renderBuilder('/new', { compile: json({ error: 'Unknown column t0.nope', code: 'unknown_column', column: 't0.nope' }, 400) });
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    await pick('Data source', /^main/);
    const dataset = () => document.querySelector('[data-dataset="data1"]') as HTMLElement;
    await within(dataset()).findByRole('combobox', { name: 'Table' });
    await pick('Table', 'users', dataset());
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add column' }));
    await pick('Column', 't0.plan', within(dataset()).getByRole('group', { name: 'Column 1' }));
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Convert to query' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Convert to query' }));
    await waitFor(() => expect(calls(r, 'POST', '/compile')).toHaveLength(1));
    expect(await within(dataset()).findByText('Unknown column t0.nope')).toBeTruthy();
    expect(within(dataset()).queryByLabelText('SQL query')).toBeNull();
  });

  it('does not preview a dataset that is not complete yet (the server would only refuse it)', async () => {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    await pick('Data source', /^main/);
    const dataset = () => document.querySelector('[data-dataset="data1"]') as HTMLElement;
    await within(dataset()).findByRole('combobox', { name: 'Table' });
    await pick('Table', 'users', dataset());
    const preview = () => within(dataset()).getByRole('button', { name: 'Preview (200 rows)' }) as HTMLButtonElement;
    // no column yet
    expect(preview().disabled).toBe(true);
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add column' }));
    // a column without a name
    expect(preview().disabled).toBe(true);
    await pick('Column', 't0.plan', within(dataset()).getByRole('group', { name: 'Column 1' }));
    expect(preview().disabled).toBe(false);
    expect(calls(r, 'POST', '/preview')).toHaveLength(0);
  });

  it('refuses the visual mode when the server has no builder', async () => {
    await renderBuilder('/new', { caps: { builder: false } });
    await screen.findByRole('heading', { name: 'New report' });
    expect((screen.getByRole('button', { name: 'Add visual dataset' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks before dropping a SQL text for the visual mode', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    await pick('Data source', /^main/);
    fireEvent.change(screen.getByLabelText('SQL query'), { target: { value: 'SELECT 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Visual' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start a visual query' }));
    expect(await screen.findByRole('button', { name: 'Show query' })).toBeTruthy();
    expect(screen.queryByLabelText('SQL query')).toBeNull();
  });
});

describe('builder: data providers', () => {
  const dataset = () => document.querySelector('[data-dataset="data1"]') as HTMLElement;
  const openPicker = async () => {
    fireEvent.click(await screen.findByRole('combobox', { name: 'Data source' }));
    return within(await screen.findByRole('listbox'));
  };

  it('offers every source in ONE picker, grouped by provider, with the description under the title', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    const list = await openPicker();
    expect(list.getAllByRole('group').map(g => g.getAttribute('aria-label') ?? g.textContent?.split('\n')[0])).toEqual(expect.arrayContaining([expect.stringContaining('Data explorer'), expect.stringContaining('Code'), expect.stringContaining('HTTP')]));
    const names = list.getAllByRole('option').map(o => o.textContent);
    expect(names).toEqual([expect.stringContaining('main'), expect.stringContaining('legacy'), expect.stringContaining('Plan mix'), expect.stringContaining('Rates API')]);
    expect(names[0]).toContain('Main database');
    expect(names[0]).toContain('postgres');
    expect(names[2]).toContain('Users per plan, computed in code');
  });

  it('offers Visual and Query for a source that builds, only Query for one that does not, neither for a code source', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    const mode = () => within(dataset()).queryByRole('group', { name: 'Query mode' });
    await within(dataset()).findByLabelText('SQL query');
    expect(within(mode()!).getByRole('button', { name: 'Visual' })).toBeTruthy();
    expect(within(mode()!).getByRole('button', { name: 'SQL' })).toBeTruthy();
    await pick('Data source', /^legacy/, dataset());
    expect(mode()).toBeNull();
    expect(within(dataset()).getByLabelText('SQL query')).toBeTruthy();
    await pick('Data source', /^Plan mix/, dataset());
    expect(mode()).toBeNull();
    expect(within(dataset()).queryByLabelText('SQL query')).toBeNull();
    expect(within(dataset()).queryByRole('button', { name: 'Show query' })).toBeNull();
    expect(within(dataset()).getByText(/Users per plan, computed in code/)).toBeTruthy();
  });

  it('writes a query of another language in a plain text area with the language shown, and keeps no stale SQL', async () => {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    fireEvent.change(await within(dataset()).findByLabelText('SQL query'), { target: { value: 'SELECT 1' } });
    await pick('Data source', /^Rates API/, dataset());
    expect(within(dataset()).getByTestId('query-language').textContent).toContain('jsonpath');
    const editor = within(dataset()).getByLabelText('Query (jsonpath)') as HTMLTextAreaElement;
    expect(editor.tagName).toBe('TEXTAREA');
    expect(editor.value).toBe('');
    fireEvent.change(editor, { target: { value: '$.rates[*]' } });
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Preview (200 rows)' }));
    await waitFor(() => expect(calls(r, 'POST', '/preview')).toHaveLength(1));
    expect(calls(r, 'POST', '/preview')[0].body!.definition.datasets[0].source).toEqual({ provider: 'http', source: 'rates', query: '$.rates[*]' });
    // No schema is read for a source without one
    expect(r.calls.some(c => c.path.includes('/sources/http/rates/schema'))).toBe(false);
  });

  it('reads the schema from the provider\'s route', async () => {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    await within(dataset()).findByRole('combobox', { name: 'Table' });
    expect(r.calls.some(c => c.method === 'GET' && c.path === '/api/v1/qcli/reports/sources/data-explorer/main/schema')).toBe(true);
  });

  it('adds the parameters a code source declares to the report, the ones it has not yet', async () => {
    await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add parameter' }));
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: 'range' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    await pick('Data source', /^Plan mix/, dataset());
    expect(within(dataset()).getByText(/range, region/)).toBeTruthy();
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add these parameters to the report' }));
    // `range` was there: only `region` is added, as the server declared it
    expect(screen.getAllByLabelText('Key').map(i => (i as HTMLInputElement).value)).toEqual(['range', 'region']);
    expect((within(dataset()).getByRole('button', { name: 'Add these parameters to the report' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('saves a code source with only provider and source, and keeps Save disabled for an empty query', async () => {
    const r = await renderBuilder('/new');
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.change(screen.getByLabelText(/^Id \*$/), { target: { value: 'plans' } });
    fireEvent.change(screen.getByLabelText(/^Title \*$/), { target: { value: 'Plans' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Text' }));
    fireEvent.change(screen.getByLabelText('Markdown'), { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add SQL dataset' }));
    expect(save().disabled).toBe(true);
    await pick('Data source', /^Plan mix/, dataset());
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(r, 'POST', '/reports').filter(c => c.path.endsWith('/reports'))).toHaveLength(1));
    expect(calls(r, 'POST', '/reports')[0].body!.datasets).toEqual([{ id: 'data1', source: { provider: 'code', source: 'sales.plans' } }]);
  });

  it('shows the sources of an older server under the Data explorer when providers answers 404', async () => {
    const r = await renderBuilder('/new', {
      providers: json({ error: 'Not Found' }, 404),
      sources: [{ name: 'main', language: 'sql', dialect: 'postgres', builder: true }, { name: 'legacy', language: 'sql', builder: false }],
    });
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    const list = await openPicker();
    expect(list.getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringContaining('main'), expect.stringContaining('legacy')]);
    expect(list.getByText('Data explorer')).toBeTruthy();
    expect(dataset()).toBeTruthy();
    expect(r.calls.some(c => c.path.endsWith('/reports/providers'))).toBe(true);
  });

  it('opens a report of an older server (sources with a kind) in the provider shape and saves it so', async () => {
    const old = {
      ...SALES,
      datasets: [{ id: 'daily', source: { kind: 'query', source: 'main', query: 'SELECT 1' } }, { id: 'plans', source: { kind: 'handler', handler: 'sales.plans' } }],
    } as unknown as typeof SALES;
    const r = await renderBuilder('/sales/edit', { definitions: [old, CODE_REPORT] });
    await screen.findByRole('heading', { name: /Edit Sales/ });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh preview' }));
    await waitFor(() => expect(calls(r, 'POST', '/preview')).toHaveLength(1));
    expect(calls(r, 'POST', '/preview')[0].body!.definition.datasets).toEqual([
      { id: 'daily', source: { provider: 'data-explorer', source: 'main', query: 'SELECT 1' } },
      { id: 'plans', source: { provider: 'code', source: 'sales.plans' } },
    ]);
  });

  it('shows the query the server compiled in its language and converts with it unchanged for a language that is not SQL', async () => {
    const r = await renderBuilder('/new', {
      sources: [{ provider: 'data-explorer', id: 'main', title: 'main', language: 'sql', capabilities: { query: true, builder: true, schema: true, parameters: false } }],
      compile: { query: 'db.users.find({})', language: 'mongo', parameters: {} },
    });
    await screen.findByRole('heading', { name: 'New report' });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual dataset' }));
    await within(dataset()).findByRole('combobox', { name: 'Table' });
    await pick('Table', 'users', dataset());
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Add column' }));
    await pick('Column', 't0.plan', within(dataset()).getByRole('group', { name: 'Column 1' }));
    fireEvent.click(within(dataset()).getByRole('button', { name: 'Show query' }));
    expect((await within(dataset()).findByTestId('compiled-sql')).textContent).toBe('db.users.find({})');
    expect(calls(r, 'POST', '/compile')[0].body).toMatchObject({ provider: 'data-explorer', source: 'main' });
  });
});
