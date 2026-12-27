// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { DataExplorerSource } from '../api';
import extension from '../index';
import { ALL, object, source } from '../tree/fixtures';
import { stubClipboard } from './testUtils';

// CodeMirror is covered by the kit's tests; here the editor is a text area
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

const CAPS = { ...ALL, objects: false, describe: false, browse: false, count: false, cancel: 'database' as const, parameters: true, multipleResults: true, explain: true, export: true };
const PG = source('pg', { dialect: 'postgres', readOnly: true, kind: 'relational', terms: { object: 'table', field: 'column' }, capabilities: CAPS });
const OBJECTS = source('shop', { dialect: 'postgres', readOnly: true, kind: 'relational', terms: { object: 'table', field: 'column' }, capabilities: { ...ALL, explain: false, export: true, cancel: 'database' } });

type Reply = Response | Promise<Response>;
let sources: DataExplorerSource[];
let routes: { execute?: (body: Record<string, unknown>) => Reply; explain?: (body: Record<string, unknown>) => Reply; exportRows?: (body: Record<string, unknown>) => Reply; browse?: (body: Record<string, unknown>) => Reply };
let state: ReturnType<typeof fakeConsole>;
let unmount: (() => void) | undefined;
let clipboard: ReturnType<typeof stubClipboard>;
const saved: string[] = [];

async function mount() {
  state = fakeConsole('data-explorer', {
    server: (p, init) => {
      const url = new URL(p, 'http://server');
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const path = url.pathname;
      if (path.endsWith('/data-explorer/sources')) return json(sources);
      if (path.endsWith('/data-explorer/execute')) return routes.execute?.(body) ?? json({ error: 'nope' }, 404);
      if (path.endsWith('/data-explorer/explain')) return routes.explain?.(body) ?? json({ error: 'nope' }, 404);
      if (path.endsWith('/data-explorer/export')) return routes.exportRows?.(body) ?? json({ error: 'nope' }, 404);
      if (path.endsWith('/objects/browse')) return routes.browse?.(body) ?? json({ error: 'nope' }, 404);
      if (path.endsWith('/data-explorer/objects')) return json({ source: 'shop', items: [object('orders')], total: 1 });
      if (path.endsWith('/data-explorer/schema')) return json({ source: 'pg', tables: [] });
      return json({ error: 'not found' }, 404);
    },
  });
  unmount = await mountExtension(extension, state.context);
  await screen.findByRole('tablist', { name: 'Query tabs' });
}

beforeEach(() => {
  localStorage.clear();
  saved.length = 0;
  sources = [PG];
  routes = {};
  clipboard = stubClipboard();
  Object.assign(URL, { createObjectURL: () => 'blob:page', revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
});
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  clipboard.restore();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const run = (text: string) => {
  fireEvent.change(editor(), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
};
const gridCells = () => within(screen.getByRole('grid')).getAllByRole('gridcell');
const viewTab = (name: string | RegExp) => within(screen.getByRole('tablist', { name: 'Result views' })).getByRole('tab', { name });
const requests = (suffix: string) => state.state.requests.filter(r => new URL(r.path, 'http://server').pathname.endsWith(suffix));

describe('results of a run (page)', () => {
  it('shows two result sets, the columns with the same name, a bigint, bytes and a masked value; the notices; the chart; and exports the last run query with its parameters', async () => {
    routes.execute = () => json({
      success: true, source: 'pg', executionTime: 12, columns: ['id', 'id', 'big', 'blob', 'secret'], rows: [[1, 2, '9007199254740993', { $binary: 'SGVsbG8=', size: 5 }, '***']],
      rowCount: 1, truncated: false, error: null,
      columnTypes: ['int4', 'int4', 'int8', 'bytea', 'text'],
      results: [
        { columns: ['id', 'id', 'big', 'blob', 'secret'], columnTypes: ['int4', 'int4', 'int8', 'bytea', 'text'], rows: [[1, 2, '9007199254740993', { $binary: 'SGVsbG8=', size: 5 }, '***']], rowCount: 1, truncated: false, executionTime: 5, statement: 'SELECT a.id, b.id FROM a, b' },
        { columns: ['n'], columnTypes: ['int4'], rows: [[5], [6], [7]], rowCount: 3, truncated: false, executionTime: 3, statement: 'SELECT n FROM c' },
      ],
      messages: ['NOTICE: two statements'],
    });
    routes.exportRows = () => new Response('id,id\n1,2\n', { headers: { 'X-Qcli-Export-Max-Rows': '100000' } });
    await mount();
    fireEvent.change(editor(), { target: { value: 'SELECT a.id, b.id FROM a, b WHERE x = @x' } });
    fireEvent.change(await screen.findByLabelText('x'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    // the first set: both id columns, the type under each name
    await screen.findByRole('grid');
    expect(within(screen.getByRole('grid')).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['#', 'idint4', 'idint4', 'bigint8', 'blobbytea', 'secrettext']);
    const cells = gridCells();
    expect(within(cells[3]).getByText('9007199254740993').className).toContain('text-right');
    expect(cells[4].textContent).toContain('5 B');
    expect(within(cells[5]).getByText('***').getAttribute('title')).toBe('Masked by the source');

    // the second set
    const sets = within(screen.getByRole('tablist', { name: 'Result sets' })).getAllByRole('tab');
    expect(sets.map(s => s.textContent)).toEqual(['Result 1 · 1 row', 'Result 2 · 3 rows']);
    fireEvent.click(sets[1]);
    expect(within(screen.getByRole('grid')).getAllByRole('row')).toHaveLength(4);

    // the chart of the open set
    fireEvent.click(viewTab('Chart'));
    expect(screen.getAllByLabelText('Chart of the result').length).toBeGreaterThan(0);

    // messages: both statements, the notice
    fireEvent.click(viewTab('Messages'));
    expect(screen.getByText('NOTICE: two statements')).toBeTruthy();
    expect(screen.getByText('SELECT n FROM c')).toBeTruthy();

    // export sends the text of the run (the set's statement is no statement of that text, so it is not used), with the parameters of the run
    fireEvent.click(viewTab('Results'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatch(/^pg-\d{8}-\d{6}\.csv$/);
    expect(requests('/export')[0].body).toMatchObject({ source: 'pg', query: 'SELECT a.id, b.id FROM a, b WHERE x = @x', format: 'csv', parameters: { x: 'abc' } });
  });

  it('opens Plan on Explain, comes back to Results on the next run, and a new result starts on the first page', async () => {
    const many = (prefix: string) => ({ success: true, source: 'pg', executionTime: 1, columns: ['n'], rows: Array.from({ length: 45 }, (_, i) => [`${prefix}-${String(i).padStart(2, '0')}`]), rowCount: 45, truncated: false, error: null });
    routes.execute = () => json(many('r'));
    routes.explain = () => json({ source: 'pg', format: 'tree', raw: {}, plan: { label: 'Seq Scan', cost: 9, children: [] } });
    await mount();
    run('SELECT n FROM t');
    expect(await screen.findByText('r-00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('r-20')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Explain' }));
    expect(await screen.findByRole('list', { name: 'Query plan' })).toBeTruthy();
    expect(viewTab('Plan').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Costliest')).toBeTruthy();

    routes.execute = () => json(many('s'));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('s-00')).toBeTruthy();
    expect(viewTab('Results').getAttribute('aria-selected')).toBe('true');
    // Hide plan takes the tab away
    fireEvent.click(viewTab('Plan'));
    fireEvent.click(screen.getByRole('button', { name: 'Hide plan' }));
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Result views' })).queryByRole('tab', { name: 'Plan' })).toBeNull());
    expect(viewTab('Results').getAttribute('aria-selected')).toBe('true');
  });
});

describe('an object tab (page)', () => {
  beforeEach(() => {
    sources = [OBJECTS];
    routes.browse = () => json({
      success: true, source: 'shop', columns: ['id', 'note', 'blob'], columnTypes: ['int4', 'text', 'bytea'],
      rows: [[1, 'first', { $binary: 'AQID', size: 3 }], [2, 'second', null]], rowCount: 2, truncated: false, size: 20, page: 1, total: 2,
    });
  });

  async function open() {
    await mount();
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: /orders/ }));
    await screen.findByRole('grid');
  }

  it('opens a row in the record view, copies it as INSERT for the object, and exports the object', async () => {
    routes.exportRows = () => new Response('[{"id":1}]', { headers: { 'X-Qcli-Export-Max-Rows': '100000' } });
    await open();
    fireEvent.click(within(screen.getByRole('grid')).getAllByRole('gridcell')[1]);
    const panel = await screen.findByRole('complementary', { name: 'Row 1' });
    expect(within(panel).getByText('first')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Show hex' }));
    expect(panel.querySelector('pre')?.textContent).toBe('00000000  01 02 03                                          |...|');
    fireEvent.click(within(panel).getByRole('button', { name: 'Copy' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Row: SQL INSERT' }));
    await waitFor(() => expect(clipboard.copied).toHaveLength(1));
    expect(clipboard.copied[0]).toBe("INSERT INTO orders (id, note, blob) VALUES (1, 'first', NULL); -- binary omitted");
    fireEvent.click(within(panel).getByRole('button', { name: 'Next row' }));
    expect(await screen.findByRole('complementary', { name: 'Row 2' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'JSON' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(requests('/export')[0].body).toMatchObject({ source: 'shop', object: 'orders', format: 'json' });
    expect(saved[0]).toMatch(/^shop-\d{8}-\d{6}\.json$/);
  });

  it('exports an object through a route that refuses, and tells why', async () => {
    routes.exportRows = () => json({ error: 'Export is not allowed for your account.' }, 403);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(state.state.notices.at(-1)).toEqual({ message: 'Export failed: Export is not allowed for your account.', kind: 'error' }));
    expect(saved).toHaveLength(0);
  });
});
