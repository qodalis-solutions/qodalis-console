// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import type { DataExplorerPlan, DataExplorerPlanNode, DataExplorerRefusalCode } from '../api';
import type { PlanState, RunState, TabRunState } from '../run/useRun';
import ResultsPane from './ResultsPane';
import { caps, mountNode, outcomeRun, relational, resultSet, rowsRun, runOf } from './testUtils';
import { useResultsUi } from './useResultsUi';

let unmount: (() => void) | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

interface PaneProps {
  state?: TabRunState;
  tab?: string;
  onUseQuery?: (q: string) => void;
  onConfirm?: (run: RunState) => void;
  onDismiss?: () => void;
  onHidePlan?: () => void;
}
function Pane({ state, tab = 't1', onUseQuery = () => {}, onConfirm = () => {}, onDismiss = () => {}, onHidePlan = () => {} }: PaneProps) {
  const memory = useResultsUi();
  return (
    <ResultsPane
      tabId={tab}
      source={relational()}
      state={state}
      ui={memory.ui[tab]}
      onUi={change => memory.patch(tab, change)}
      onUseQuery={onUseQuery}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
      onHidePlan={onHidePlan}
    />
  );
}

async function mount(props: PaneProps = {}, options: { language?: string } = {}) {
  const mounted = await mountNode(<Pane {...props} />, options);
  unmount = mounted.unmount;
  return { ...mounted, show: (next: PaneProps) => mounted.update(<Pane {...next} />) };
}

const view = (name: string) => screen.getByRole('tab', { name });
const viewNames = () => within(screen.getByRole('tablist', { name: 'Result views' })).getAllByRole('tab').map(t => t.textContent);
const planOf = (plan: DataExplorerPlanNode | undefined, over: Partial<DataExplorerPlan> = {}): PlanState => ({
  status: 'ok', source: 'pg', query: 'SELECT 1', plan: { source: 'pg', format: 'tree', plan, raw: { Plan: 'x' }, ...over },
});

describe('the states of a run', () => {
  it('idle: says to run a query and which keys run it, with no tabs', async () => {
    await mount();
    expect(screen.getByText('Run a query to see its result here.')).toBeTruthy();
    expect(screen.getByText(/(Ctrl|Cmd|⌘).*runs/)).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('running: a status with the seconds it has taken', async () => {
    await mount({ state: { run: runOf({ status: 'running', startedAt: Date.now() - 2500, elapsedMs: 0 }) } });
    const status = screen.getByText('Running…').closest('[role="status"]')!;
    expect(status.textContent).toMatch(/2\.\d s/);
  });

  it('cancelled: one text when the source stopped the query, another when only the wait ended', async () => {
    const view = await mount({ state: { run: runOf({ status: 'cancelled', cancel: 'database' }) } });
    expect(screen.getByText('Cancelled')).toBeTruthy();
    await view.show({ state: { run: runOf({ status: 'cancelled', cancel: 'request' }) } });
    expect(screen.getByText('Stopped waiting. The query may still be running on the source.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['timeout', 'The query timed out', /did not answer within its time limit/],
    ['read_only', 'This source is read-only', /Only queries that read data/],
    ['forbidden', 'Not allowed', /lacks a permission/],
    ['masked_column', 'Masked column', /hides the values/],
    ['single_statement', 'One statement at a time', /runs one statement at a time/],
    ['not_supported', 'Not supported', /does not support/],
    ['unknown_object', 'Unknown object', /no such table/],
  ] as const)('refused (%s): its own title, hint and the server\'s message', async (code, title, hint) => {
    await mount({ state: { run: outcomeRun({ kind: 'refused', code, message: `server says ${code}` }) } });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(title)).toBeTruthy();
    expect(within(alert).getByText(hint)).toBeTruthy();
    expect(within(alert).getByText(`server says ${code}`)).toBeTruthy();
    expect(within(alert).getByText(code)).toBeTruthy();
  });

  const RESTRICTS = /This source restricts what may be read\. Rewrite the query in a simpler form/;
  it.each(['masked_column', 'object_not_allowed'] as const)('refused (%s): the restriction hint is added and the server message stays', async code => {
    await mount({ state: { run: outcomeRun({ kind: 'refused', code, message: `server says ${code}` }) } });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(RESTRICTS)).toBeTruthy();
    expect(within(alert).getByText(`server says ${code}`)).toBeTruthy();
  });

  it('a failure whose message says the checks cannot follow the query gets the hint, other failures and refusals do not', async () => {
    const message = 'This source restricts what may be read, and the checks cannot follow a table-valued function';
    const view = await mount({ state: { run: outcomeRun({ kind: 'failed', message }) } });
    expect(within(screen.getByRole('alert')).getByText(RESTRICTS)).toBeTruthy();
    expect(within(screen.getByRole('alert')).getByText(message)).toBeTruthy();
    await view.show({ state: { run: outcomeRun({ kind: 'failed', message: 'syntax error' }) } });
    expect(screen.queryByText(RESTRICTS)).toBeNull();
    await view.show({ state: { run: outcomeRun({ kind: 'refused', code: 'read_only', message: 'no writes' }) } });
    expect(screen.queryByText(RESTRICTS)).toBeNull();
  });

  it('a refusal code the area has no text for is shown as a failure with the server\'s message', async () => {
    await mount({ state: { run: outcomeRun({ kind: 'refused', code: 'weird' as DataExplorerRefusalCode, message: 'odd answer' }) } });
    expect(within(screen.getByRole('alert')).getByText('The query failed')).toBeTruthy();
    expect(screen.getByText('odd answer')).toBeTruthy();
  });

  it('failed: the message in a mono block and the query as the server ran it, which can be edited', async () => {
    const onUseQuery = vi.fn();
    await mount({ onUseQuery, state: { run: outcomeRun({ kind: 'failed', message: 'syntax error near "FORM"', executedQuery: 'SELECT "A" FORM t' }) } });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('syntax error near "FORM"').className).toContain('font-mono');
    expect(screen.getByText('Ran as:')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this query' }));
    expect(onUseQuery).toHaveBeenCalledWith('SELECT "A" FORM t');
  });

  it('no rows: says so and still shows the column names', async () => {
    await mount({ state: { run: rowsRun([resultSet(['id', 'name'], [])]) } });
    expect(screen.getByText('No rows')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Columns' })).getAllByRole('listitem').map(li => li.textContent)).toEqual(['id', 'name']);
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('rows affected: a write says how many', async () => {
    const view = await mount({ state: { run: rowsRun([resultSet([], [], { affectedRows: 3 })]) } });
    expect(screen.getByText('3 rows affected')).toBeTruthy();
    await view.show({ state: { run: rowsRun([resultSet(null, [], { affectedRows: 1 })], [], { seq: 2 }) } });
    expect(screen.getByText('1 row affected')).toBeTruthy();
  });

  it('needs confirmation: the statements, with Run anyway and Cancel', async () => {
    const onConfirm = vi.fn();
    const onDismiss = vi.fn();
    const run = outcomeRun({ kind: 'confirmation', message: '', confirmation: { statements: [{ statement: 'DELETE FROM t', kind: 'delete', object: 't', estimatedRows: 40 }] } });
    await mount({ onConfirm, onDismiss, state: { run } });
    const block = screen.getByRole('alert', { name: 'This will change data' });
    expect(within(block).getByText('about 40 rows')).toBeTruthy();
    fireEvent.click(within(block).getByRole('button', { name: 'Run anyway' }));
    expect(onConfirm).toHaveBeenCalledWith(run);
    fireEvent.click(within(block).getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('ignores a run of another source', async () => {
    await mount({ state: { run: rowsRun([resultSet(['a'], [[1]])], [], { source: 'elsewhere' }) } });
    expect(screen.getByText('Run a query to see its result here.')).toBeTruthy();
  });

  it('speaks the language of the Console', async () => {
    await mount({ state: { run: rowsRun([resultSet(['a'], [[1]])]) } }, { language: 'fr' });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Résultats', 'Messages', 'Graphique']);
  });
});

describe('result sets', () => {
  const two = [resultSet(['a'], [['first-1'], ['first-2']]), resultSet(['b'], [['second-1']])];

  it('shows a sub-tab for each set with its row count, and the rows of the open one', async () => {
    await mount({ state: { run: rowsRun(two) } });
    const sets = within(screen.getByRole('tablist', { name: 'Result sets' })).getAllByRole('tab');
    expect(sets.map(s => s.textContent)).toEqual(['Result 1 · 2 rows', 'Result 2 · 1 row']);
    expect(screen.getByText('first-1')).toBeTruthy();
    fireEvent.click(sets[1]);
    expect(screen.getByText('second-1')).toBeTruthy();
    expect(screen.queryByText('first-1')).toBeNull();
  });

  it('has no sub-tabs for one set', async () => {
    await mount({ state: { run: rowsRun([two[0]]) } });
    expect(screen.queryByRole('tablist', { name: 'Result sets' })).toBeNull();
  });

  it('keeps the open set per tab in memory and goes back to the first for a new run', async () => {
    const view = await mount({ state: { run: rowsRun(two) } });
    fireEvent.click(screen.getAllByRole('tab', { name: /^Result 2/ })[0]);
    await view.show({ tab: 't2', state: undefined });
    await view.show({ tab: 't1', state: { run: rowsRun(two) } });
    expect(screen.getByText('second-1')).toBeTruthy();
    await view.show({ tab: 't1', state: { run: rowsRun(two, [], { seq: 2 }) } });
    await waitFor(() => expect(screen.getByText('first-1')).toBeTruthy());
  });

  it('shows the partial sets of a failed batch under the failure', async () => {
    await mount({ state: { run: outcomeRun({ kind: 'failed', message: 'statement 2 failed', results: [two[0]] }) } });
    expect(screen.getByText('statement 2 failed')).toBeTruthy();
    expect(screen.getByText('first-1')).toBeTruthy();
  });
});

describe('the Chart tab', () => {
  it('is not there without a numeric column, or without rows', async () => {
    const view = await mount({ state: { run: rowsRun([resultSet(['name'], [['a'], ['b']])]) } });
    expect(viewNames()).toEqual(['Results', 'Messages']);
    await view.show({ state: { run: rowsRun([resultSet(['n'], [])], [], { seq: 2 }) } });
    expect(viewNames()).toEqual(['Results', 'Messages']);
    // a numeric type with only text that is not a number
    await view.show({ state: { run: rowsRun([resultSet(['n'], [['x']], { columnTypes: ['int8'] })], [], { seq: 3 }) } });
    expect(viewNames()).toEqual(['Results', 'Messages']);
  });

  it('is there with a numeric column, draws a chart and keeps the choices per tab', async () => {
    const run = rowsRun([resultSet(['region', 'sales', 'cost'], [['north', 10, 4], ['south', 20, 8], ['east', 5, 1]])]);
    const view = await mount({ state: { run } });
    expect(viewNames()).toEqual(['Results', 'Messages', 'Chart']);
    fireEvent.click(view_('Chart'));
    expect(screen.getAllByLabelText('Chart of the result').length).toBeGreaterThan(0);
    // the first column that is not numeric is the category, the first numeric column the value
    expect(screen.getByRole('combobox', { name: 'Category' }).textContent).toContain('region');
    expect((screen.getByRole('checkbox', { name: 'sales' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'cost' }) as HTMLInputElement).checked).toBe(false);

    fireEvent.click(screen.getByRole('checkbox', { name: 'cost' }));
    await chooseOption('Chart type', 'Line');
    // leaving the tab and coming back keeps them
    fireEvent.click(view_('Results'));
    fireEvent.click(view_('Chart'));
    expect(screen.getByRole('combobox', { name: 'Chart type' }).textContent).toContain('Line');
    expect((screen.getByRole('checkbox', { name: 'cost' }) as HTMLInputElement).checked).toBe(true);

    // a donut takes one value column: radios, the first one kept
    await chooseOption('Chart type', 'Donut');
    expect(screen.getAllByRole('radio').map(r => (r as HTMLInputElement).checked)).toEqual([true, false]);
    fireEvent.click(screen.getByRole('radio', { name: 'cost' }));
    expect((screen.getByRole('radio', { name: 'cost' }) as HTMLInputElement).checked).toBe(true);
    await view.show({ tab: 't2', state: undefined });
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('says it draws the first 500 loaded rows', async () => {
    const many = Array.from({ length: 600 }, (_, i) => [`k${i}`, i]);
    await mount({ state: { run: rowsRun([resultSet(['k', 'v'], many)]) } });
    fireEvent.click(view_('Chart'));
    expect(screen.getByText('Showing the first 500 loaded rows.')).toBeTruthy();
  });
});

function view_(name: string) {
  return view(name);
}

describe('the Plan tab', () => {
  const tree: DataExplorerPlanNode = {
    label: 'Hash Join', cost: 100, rows: 1000,
    properties: [{ name: 'Join Type', value: 'Inner' }],
    children: [
      { label: 'Seq Scan', detail: 'on orders', cost: 30, rows: 500, children: [] },
      { label: 'Index Scan', detail: 'on users', cost: 60, rows: 40, children: [] },
    ],
  };
  const run = rowsRun([resultSet(['a'], [['x']])]);

  it('is not there without a plan', async () => {
    await mount({ state: { run } });
    expect(viewNames()).toEqual(['Results', 'Messages']);
  });

  it('is not shown for another source than the one it was made for (the tab moved)', async () => {
    const view = await mount({ state: { run, plan: planOf(tree) } });
    expect(viewNames()).toEqual(['Results', 'Messages', 'Plan']);
    await view.show({ state: { run, plan: { ...planOf(tree), source: 'other' } as PlanState } });
    expect(viewNames()).toEqual(['Results', 'Messages']);
  });

  it('opens when Explain starts, shows the tree with the costliest node marked and its properties on expand', async () => {
    const view = await mount({ state: { run } });
    await view.show({ state: { run, plan: { status: 'loading' } } });
    expect(viewNames()).toEqual(['Results', 'Messages', 'Plan']);
    expect(view_('Plan').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Explaining…')).toBeTruthy();

    await view.show({ state: { run, plan: planOf(tree) } });
    // A plain nested list: it is not an ARIA tree (no arrow-key behaviour to go with the role)
    const treeEl = screen.getByRole('list', { name: 'Query plan' });
    expect(screen.queryByRole('tree', { name: 'Query plan' })).toBeNull();
    const items = within(treeEl).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    // Hash Join: 100 - 90 = 10 of its own; Index Scan: 60 is the highest of its own
    const badges = within(treeEl).getAllByText('Costliest');
    expect(badges).toHaveLength(1);
    expect(items[2].textContent).toContain('Costliest');
    expect(items[2].textContent).toContain('on users · cost 60 · 40 rows');
    expect(items[1].textContent).not.toContain('Costliest');

    expect(within(treeEl).queryByText('Join Type')).toBeNull();
    fireEvent.click(within(items[0]).getAllByRole('button', { name: 'Properties' })[0]);
    expect(within(treeEl).getByText('Join Type')).toBeTruthy();
    expect(within(treeEl).getByText('Inner')).toBeTruthy();
  });

  it('shows the raw plan as pretty JSON with the Raw toggle, and goes back to the tree', async () => {
    await mount({ state: { run, plan: planOf(tree, { raw: { Plan: { 'Node Type': 'Hash Join' } } }) } });
    fireEvent.click(view_('Plan'));
    const toggle = screen.getByRole('button', { name: 'Raw' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('list', { name: 'Query plan' })).toBeNull();
    expect(screen.getByText('"Node Type": "Hash Join"')).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByRole('list', { name: 'Query plan' })).toBeTruthy();
  });

  it('shows a text plan in a mono panel, without the tree and the Raw toggle', async () => {
    await mount({ state: { run, plan: planOf(undefined, { format: 'text', text: 'Seq Scan on users\n  Filter: (id = 1)' }) } });
    fireEvent.click(view_('Plan'));
    expect(screen.getByText('Seq Scan on users')).toBeTruthy();
    expect(screen.getByText('Filter: (id = 1)', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Query plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Raw' })).toBeNull();
  });

  it('marks no node when none has a cost', async () => {
    await mount({ state: { run, plan: planOf({ label: 'Scan', children: [] }) } });
    fireEvent.click(view_('Plan'));
    expect(screen.queryByText('Costliest')).toBeNull();
  });

  it('shows why an explain failed, in the Plan tab, and Hide plan calls back', async () => {
    const onHidePlan = vi.fn();
    await mount({ onHidePlan, state: { run, plan: { status: 'failed', message: 'cannot explain this', code: 'not_supported' } } });
    fireEvent.click(view_('Plan'));
    expect(screen.getByText('The query could not be explained')).toBeTruthy();
    expect(screen.getByText('cannot explain this')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide plan' }));
    expect(onHidePlan).toHaveBeenCalled();
  });

  it('a new run shows the Results again', async () => {
    const view = await mount({ state: { run, plan: planOf(tree) } });
    fireEvent.click(view_('Plan'));
    expect(screen.getByRole('list', { name: 'Query plan' })).toBeTruthy();
    await view.show({ state: { run: rowsRun([resultSet(['a'], [['y']])], [], { seq: 2 }), plan: planOf(tree) } });
    await waitFor(() => expect(view_('Results').getAttribute('aria-selected')).toBe('true'));
  });
});

describe('the Messages tab', () => {
  it('lists each statement with its rows or rows affected and time, the notices, the total time and the query as it ran', async () => {
    const onUseQuery = vi.fn();
    const long = 'SELECT a,\n b,\n c,\n d\nFROM t';
    const run = rowsRun(
      [
        resultSet(['a'], [[1], [2]], { statement: long, executionTime: 4 }),
        resultSet([], [], { statement: 'UPDATE t SET x = 1', affectedRows: 5, executionTime: 9 }),
      ],
      ['NOTICE: relation exists'],
      { elapsedMs: 1234 },
    );
    if (run.outcome?.kind === 'rows') run.outcome.result.executedQuery = 'SELECT "A" FROM t';
    await mount({ onUseQuery, state: { run } });
    fireEvent.click(view_('Messages'));
    const statements = screen.getAllByRole('listitem').filter(li => li.textContent?.startsWith('Statement'));
    expect(statements[0].textContent).toContain('Statement 1');
    expect(statements[0].textContent).toContain('2 rows');
    expect(statements[0].textContent).toContain('4 ms');
    expect(statements[1].textContent).toContain('5 rows affected');
    expect(statements[1].textContent).toContain('UPDATE t SET x = 1');
    // more than three lines: cut, with a button to see all of it
    const more = within(statements[0]).getByRole('button', { name: 'Show more' });
    fireEvent.click(more);
    expect(within(statements[0]).getByRole('button', { name: 'Show less' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Server messages' })).getByText('NOTICE: relation exists')).toBeTruthy();
    expect(screen.getByText('Total time: 1,234 ms')).toBeTruthy();
    expect(screen.getByText('Ran as:')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this query' }));
    expect(onUseQuery).toHaveBeenCalledWith('SELECT "A" FROM t');
  });

  it('says there are no messages before anything ran', async () => {
    await mount({ state: { run: runOf({ status: 'running', startedAt: Date.now() }) } });
    fireEvent.click(view_('Messages'));
    expect(screen.getByText('No messages.')).toBeTruthy();
  });
});

describe('column widths', () => {
  it('are kept per tab while the view changes and the grid is made again', async () => {
    await mount({ state: { run: rowsRun([resultSet(['a', 'b'], [[1, 2]])]) } });
    const handle = () => screen.getByRole('separator', { name: 'Resize column a' });
    expect(handle().getAttribute('aria-valuenow')).toBe('96');
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(handle().getAttribute('aria-valuenow')).toBe('112');
    fireEvent.click(view_('Messages'));
    expect(screen.queryByRole('grid')).toBeNull();
    fireEvent.click(view_('Results'));
    expect(handle().getAttribute('aria-valuenow')).toBe('112');
  });
});

void caps;
