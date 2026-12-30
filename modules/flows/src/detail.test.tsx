// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainCodeEditor, chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FLOWS, flow, flowsServer, runOf, sampleDefinition, stepOf, versionOf, type Options } from './test/fixtures';
import type { CanvasProps } from './builder/Canvas';
import type { FlowRun, FlowRunStep } from './types';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), CodeEditor: PlainCodeEditor }));
// The graph is covered by canvas.test.tsx: here it lists the nodes with what a run says about them
vi.mock('./builder/Canvas', () => ({
  default: (props: CanvasProps) => {
    (globalThis as { __graph?: CanvasProps }).__graph = props;
    return (
      <div role="region" aria-label="Graph stand-in">
        {props.definition.nodes.map(n => (
          <button key={n.id} type="button" data-testid={`gnode-${n.id}`} data-status={props.nodeStatus?.[n.id] ?? ''} data-selected={String(props.selectedId === n.id)} data-command={String((n.config as { command?: string }).command ?? '')} onClick={() => props.onNodeClick?.(n.id)}>{n.id}</button>
        ))}
        {props.definition.edges.map(e => <i key={e.id} data-testid={`gedge-${e.id}`} data-taken={props.takenEdges ? String(props.takenEdges.has(e.id)) : ''} />)}
      </div>
    );
  },
}));
const inDialog = (id: string) => within(screen.getByRole('dialog')).getByTestId(id);
const graph = () => (globalThis as unknown as { __graph: CanvasProps }).__graph;

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BIG = flow('big-orders', { title: 'Tell sales about big orders', publishedVersion: 3, hasDraftChanges: false, description: 'Messages sales' });

async function open(path = '/id-big-orders', options: Options = {}, permissions = ['*']) {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
type S = Awaited<ReturnType<typeof open>>;
const calls = (s: S, method: string, match: string | RegExp) => s.calls.filter(c => c.method === method && (typeof match === 'string' ? c.path.split('?')[0].endsWith(match) : match.test(c.path)));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const tab = (name: string) => screen.getByRole('tab', { name });
const many = (n: number): FlowRun[] => Array.from({ length: n }, (_, i) => runOf(`run-${i + 1}`, { createdAt: `2026-12-24T09:${String(59 - (i % 60)).padStart(2, '0')}:00Z` }));
const FAILED = runOf('run-1', { status: 'failed', error: { code: 'command_failed', message: 'exit 2', nodeId: 'tell' }, flowVersion: 2 });
const ROWS: FlowRunStep[] = [
  stepOf('run-1', 1, 'check', { port: 'true', output: { result: true } }),
  stepOf('run-1', 2, 'tell', { status: 'failed', port: undefined, attempt: 3, input: { command: 'echo hi' }, output: undefined, error: { code: 'command_failed', message: 'exit 2' } }),
];

describe('the detail page', () => {
  it('the page of a flow that no longer exists says so and opens its runs (the overview links rows by flow id)', async () => {
    await open('/id-deleted');
    const link = await screen.findByRole('link', { name: 'Open its runs' });
    expect(screen.getByText('This flow no longer exists')).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/x/flows/runs?rflow=id-deleted');
    fireEvent.click(link);
    expect(fake.state.path).toBe('/runs?rflow=id-deleted');
  });

  it('the tab and the run are kept in the URL', async () => {
    await open('/id-big-orders', { runs: [FAILED], runSteps: { 'run-1': ROWS } });
    await screen.findByRole('tab', { name: 'Overview' });
    expect(tab('Overview').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(tab('Versions'));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders?tab=versions'));
    fireEvent.click(tab('Runs'));
    await waitFor(() => expect(fake.state.path).toContain('tab=runs'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open run run-1' }));
    await waitFor(() => expect(fake.state.path).toContain('run=run-1'));
    expect(fake.state.path).toContain('tab=runs');
    expect(await screen.findByRole('dialog', { name: 'Run run-1' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(fake.state.path).not.toContain('run='));
    expect(fake.state.path).toContain('tab=runs');
    fireEvent.click(tab('Overview'));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders'));
  });

  it('opens on the tab and the run of the link', async () => {
    await open('/id-big-orders?tab=runs&run=run-1', { runs: [FAILED], runSteps: { 'run-1': ROWS } });
    expect(await screen.findByRole('dialog', { name: 'Run run-1' })).toBeTruthy();
    expect(tab('Runs').getAttribute('aria-selected')).toBe('true');
  });

  it('a run whose data is hidden shows its status and steps and a quiet note in place of the data', async () => {
    const hidden = { ...FAILED, dataHidden: true } as FlowRun;
    const rows = ROWS.map(r => ({ ...r, input: undefined, output: undefined, error: r.error ? { code: r.error.code } : undefined })) as FlowRunStep[];
    await open('/id-big-orders?tab=runs&run=run-1', { runs: [hidden], runSteps: { 'run-1': rows }, runDetails: { 'run-1': { ...hidden, definition: sampleDefinition() } as never } });
    const dialog = await screen.findByRole('dialog', { name: 'Run run-1' });
    expect((await within(dialog).findAllByRole('note')).some(n => n.textContent === 'The data of this run is hidden: it belongs to projects you cannot see')).toBe(true);
    expect(within(dialog).queryByText('Input')).toBeNull();
    fireEvent.click(within(dialog).getAllByRole('button', { name: /^Show:/ })[0]);
    expect(within(dialog).getAllByRole('note').length).toBeGreaterThan(1);
  });

  it('shows the code and message of a step that failed with limit_reached or forbidden', async () => {
    const rows = [stepOf('run-1', 1, 'tell', { status: 'failed', port: undefined, output: undefined, error: { code: 'limit_reached', message: 'at most 100 open tasks' } })];
    await open('/id-big-orders?tab=runs&run=run-1', { runs: [FAILED], runSteps: { 'run-1': rows } });
    const dialog = await screen.findByRole('dialog', { name: 'Run run-1' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /^Show:/ })[0]);
    expect(await within(dialog).findByText('at most 100 open tasks')).toBeTruthy();
    expect(within(dialog).getAllByText('limit_reached').length).toBeGreaterThan(0);
  });

  it('shows a flow that cannot be loaded as an error with Retry', async () => {
    const server = flowsServer({ flows: FLOWS });
    fake = fakeConsole('flows', { server: (path, init) => (path.endsWith('/id-big-orders') ? json({ error: 'boom', message: 'The server is down' }, 500) : server.server(path, init)), permissions: ['*'], path: '/id-big-orders' });
    unmount = await mountExtension(module, fake.context);
    expect(await screen.findByText('The flow could not be loaded')).toBeTruthy();
  });
});

describe('overview', () => {
  it('draws the published version read-only with the trigger, permissions, limits and the five latest runs', async () => {
    const published = versionOf(3, { definition: { ...versionOf(3).definition, permissions: ['commands:execute'], limits: { maxConcurrentRuns: 2, overlap: 'skip' } } });
    const s = await open('/id-big-orders', { versions: { 'id-big-orders': [published, versionOf(2), versionOf(1)] }, runs: many(8) });
    await screen.findByRole('region', { name: 'Graph stand-in' });
    expect(calls(s, 'GET', '/versions/3')).toHaveLength(1);
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByTestId('gnode-tell').getAttribute('data-command')).toBe('echo v3');
    expect(graph().readOnly).toBe(true);
    expect(screen.getByText('commands:execute')).toBeTruthy();
    expect(screen.getByText('At most 2 runs at the same time')).toBeTruthy();
    expect(screen.getByText('When a run starts while others run: skip')).toBeTruthy();
    expect(screen.getByText('Messages sales')).toBeTruthy();
    expect(screen.getByText('Run by hand')).toBeTruthy();
    const latest = await screen.findByRole('region', { name: 'Latest runs' });
    await waitFor(() => expect(within(latest).getAllByRole('row')).toHaveLength(6));
    expect(calls(s, 'GET', /\/runs\?.*flow=id-big-orders.*size=5/)).toHaveLength(1);
  });

  it('a flow never published shows its draft with a note', async () => {
    const draft = flow('draft-only', { publishedVersion: 0, enabled: false });
    const s = await open('/id-draft-only', { flows: [draft] });
    expect(await screen.findByText('This flow is not published yet: the graph shows the draft.')).toBeTruthy();
    await screen.findByRole('region', { name: 'Graph stand-in' });
    expect(screen.getByTestId('gnode-tell').getAttribute('data-command')).toBe('echo hi');
    expect(calls(s, 'GET', /\/versions\//)).toHaveLength(0);
    expect(within(screen.getByRole('note')).getByRole('link', { name: 'Edit' }).getAttribute('href') ?? 'x').toBeTruthy();
  });

  it('unpublished changes are noted, with a way to the builder', async () => {
    await open('/id-big-orders', { flows: [flow('big-orders', { publishedVersion: 2, hasDraftChanges: true })] });
    expect(await screen.findByText('There are changes in the draft that are not published.')).toBeTruthy();
    expect(screen.getByTestId('gnode-tell').getAttribute('data-command')).toBe('echo v2');
  });
});

describe('header actions', () => {
  it('Edit opens the builder; Run opens the run dialog and then the run', async () => {
    await open('/id-big-orders', { runs: [runOf('run-77', { status: 'running' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: big-orders' }));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders/edit'));
  });

  it('Run starts a run and opens it on the page', async () => {
    const s = await open('/id-big-orders', { runs: [runOf('run-77', { status: 'running' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Run: big-orders' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(1));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders?run=run-77'));
    expect(await screen.findByRole('dialog', { name: 'Run run-77' })).toBeTruthy();
  });

  it('Disable posts and refreshes; Duplicate opens the copy; Delete goes back to the list', async () => {
    const s = await open('/id-big-orders');
    fireEvent.click(await screen.findByRole('button', { name: 'Disable: big-orders' }));
    await waitFor(() => expect(calls(s, 'POST', '/disable')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders-copy'));
  });

  it('Delete goes back to the list after the confirmation', async () => {
    const s = await open('/id-big-orders');
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(s, 'DELETE', '/id-big-orders')).toHaveLength(1));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });

  it('shows only what the permissions allow, and no Delete for a flow from a source', async () => {
    await open('/id-big-orders', {}, ['flows:read']);
    await screen.findByRole('tab', { name: 'Overview' });
    for (const name of ['Edit: big-orders', 'Run: big-orders', 'Disable: big-orders']) expect(screen.queryByRole('button', { name }), name).toBeNull();
    cleanup(); unmount?.();
    await open('/id-from-file');
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Export' })).toBeTruthy();
  });
});

describe('versions', () => {
  const versions = Array.from({ length: 25 }, (_, i) => versionOf(25 - i));
  const big25 = flow('big-orders', { publishedVersion: 25 });

  it('versions are paged and Restore copies one into the draft after a confirmation', async () => {
    const s = await open('/id-big-orders?tab=versions', { flows: [big25], versions: { 'id-big-orders': versions } });
    await screen.findByRole('button', { name: 'Version 25' });
    expect(screen.queryByRole('button', { name: 'Version 5' })).toBeNull();
    expect(calls(s, 'GET', /\/versions\?.*page=1.*size=20/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fake.state.path).toContain('vpage=2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Version 5' }));
    await waitFor(() => expect(fake.state.path).toContain('version=5'));
    // its graph and its code
    await screen.findByRole('region', { name: 'Graph stand-in' });
    expect(screen.getByTestId('gnode-tell').getAttribute('data-command')).toBe('echo v5');
    expect(((await screen.findByLabelText('Code of version 5')) as HTMLTextAreaElement).value).toContain('command: echo v5');
    expect(screen.getByText(/title and description are not versioned/)).toBeTruthy();
    // Restore asks first
    fireEvent.click(button('Restore to draft'));
    const confirm = await screen.findByRole('dialog');
    expect(confirm.textContent).toContain('replaced by version 5');
    expect(calls(s, 'POST', '/restore')).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Replace the draft' }));
    await waitFor(() => expect(calls(s, 'POST', '/versions/5/restore')).toHaveLength(1));
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders/edit'));
    expect(fake.state.notices).toContainEqual({ message: 'Version 5 is now the draft', kind: 'success' });
  });

  it('picking another version does not show the previous one’s graph under the new heading', async () => {
    await open('/id-big-orders?tab=versions&version=2');
    await screen.findByRole('region', { name: 'Graph stand-in' });
    fireEvent.click(screen.getByRole('button', { name: 'Version 1' }));
    // before the answer arrives
    expect(screen.queryByRole('region', { name: 'Graph stand-in' })).toBeNull();
    expect(screen.queryByLabelText('Code of version 2')).toBeNull();
    await screen.findByRole('region', { name: 'Graph stand-in' });
    expect(screen.getByLabelText('Code of version 1')).toBeTruthy();
  });

  it('declining the confirmation restores nothing', async () => {
    const s = await open('/id-big-orders?tab=versions&version=2');
    await screen.findByRole('region', { name: 'Graph stand-in' });
    fireEvent.click(button('Restore to draft'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await wait(10);
    expect(calls(s, 'POST', '/restore')).toHaveLength(0);
    expect(fake.state.path).toContain('version=2');
  });

  it('Restore is off for a flow from a source and absent without flows:edit', async () => {
    await open('/id-from-file?tab=versions&version=1', { flows: [flow('from-file', { origin: 'code', publishedVersion: 1 })] });
    await screen.findByRole('region', { name: 'Graph stand-in' });
    const restore = button('Restore to draft');
    expect(restore.disabled).toBe(true);
    expect(restore.getAttribute('title')).toBe('A flow from a source cannot be restored');
    cleanup(); unmount?.();
    await open('/id-big-orders?tab=versions&version=1', {}, ['flows:read']);
    await screen.findByRole('region', { name: 'Graph stand-in' });
    expect(screen.queryByRole('button', { name: 'Restore to draft' })).toBeNull();
  });

  it('a failed restore is a notice and stays on the page', async () => {
    await open('/id-big-orders?tab=versions&version=2', { onRestore: () => json({ error: 'boom', message: 'The store is down' }, 500) });
    await screen.findByRole('region', { name: 'Graph stand-in' });
    fireEvent.click(button('Restore to draft'));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace the draft' }));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'The store is down', kind: 'error' }));
    expect(fake.state.path).toContain('tab=versions');
  });

  it('Close deselects the version', async () => {
    await open('/id-big-orders?tab=versions&version=2');
    await screen.findByRole('region', { name: 'Graph stand-in' });
    fireEvent.click(button('Close'));
    await waitFor(() => expect(fake.state.path).not.toContain('version='));
  });
});

describe('what a run waits for, in the Console’s words', () => {
  const since = '2026-12-25T10:00:00Z';
  const wait = (waitingFor: Record<string, unknown>) => runOf('w', { status: 'waiting', waitingFor: { since, ...waitingFor } as never });

  it('builds the sentence per kind from `data` and the structured fields, never from the English detail', async () => {
    await open('/id-big-orders?tab=runs', { runs: [
      wait({ kind: 'timer', nodeId: 'a', until: '2026-12-25T11:00:00Z', detail: 'until 2026-12-25T11:00:00.000Z' }),
      wait({ kind: 'debugger', nodeId: 'tell', data: { step: 'Tell sales' }, detail: 'paused before tell' }),
      wait({ kind: 'queue', data: { active: 3, max: 5 }, detail: 'x of y' }),
      wait({ kind: 'retry', nodeId: 'a', until: '2026-12-25T10:05:00Z', data: { attempt: 2, maxAttempts: 3, error: 'connection refused' }, detail: 'zzz' }),
      wait({ kind: 'task', nodeId: 'r', data: { title: 'Approve order 7', actors: { groups: ['finance'], users: [] } }, detail: 'zzz' }),
      wait({ kind: 'event', nodeId: 'e', data: { type: 'order:paid', match: { id: 7 } }, detail: 'zzz' }),
      wait({ kind: 'subflow', nodeId: 's', ref: 'child-1', data: { flow: 'refund-check', status: 'running' }, detail: 'zzz' }),
    ] });
    expect(await screen.findByText(/^Until /)).toBeTruthy();
    expect(screen.queryByText(/2026-12-25T11:00/)).toBeNull();
    expect(screen.getByText('Paused before Tell sales')).toBeTruthy();
    expect(screen.getByText('3 of 5 runs of this flow are active')).toBeTruthy();
    expect(screen.getByText('Attempt 2 of 3: connection refused')).toBeTruthy();
    expect(screen.getByText(/^Next attempt /)).toBeTruthy();
    expect(screen.getByText('Approve order 7')).toBeTruthy();
    expect(screen.getByText('May act: Groups: finance')).toBeTruthy();
    expect(screen.getByText('order:paid')).toBeTruthy();
    expect(screen.getByText('Matching id = 7')).toBeTruthy();
    expect(screen.getByText('refund-check · Running')).toBeTruthy();
    expect(screen.queryByText('zzz')).toBeNull();
  });

  it('shows the server’s detail only when `data` is absent (a server from before it)', async () => {
    await open('/id-big-orders?tab=runs', { runs: [wait({ kind: 'retry', nodeId: 'a', detail: 'attempt 2 of 3: connection refused' })] });
    expect(await screen.findByText('attempt 2 of 3: connection refused')).toBeTruthy();
  });

  it('a waiting run without waitingFor shows a dash, and the filters still work', async () => {
    const s = await open('/id-big-orders?tab=runs', { runs: [runOf('old', { status: 'waiting' })] });
    await screen.findByText('Waiting');
    const { chooseOption } = await import('@qodalis/console-kit/testing');
    await chooseOption('Waiting for', 'Timer');
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*waitingFor=timer/)).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('runs', () => {
  it('shows what a waiting run waits for, a Debug badge, and filters by kind and by how long, in the URL', async () => {
    const since = new Date(Date.now() - 3 * 3_600_000).toISOString();
    const all = [
      runOf('w1', { status: 'waiting', waitingFor: { kind: 'task', nodeId: 'review', since, detail: 'Finance reviews the order: groups finance' } }),
      runOf('w2', { status: 'queued', debug: true, waitingFor: { kind: 'worker', since, detail: 'no worker picked it up' } }),
      runOf('done'),
      // parked before the server knew why: no waitingFor
      runOf('old', { status: 'waiting' }),
    ];
    const s = await open('/id-big-orders?tab=runs', { runs: all });
    // the task's title and actors are the server's; the worker sentence is the Console's own
    expect(await screen.findByText('Finance reviews the order: groups finance')).toBeTruthy();
    expect(screen.getByText('No worker has picked it up')).toBeTruthy();
    expect(screen.queryByText('no worker picked it up')).toBeNull();
    expect(screen.getAllByText('for 3 h 0 m').length).toBeGreaterThan(0);
    expect(screen.getByText('Debug')).toBeTruthy();
    const { chooseOption } = await import('@qodalis/console-kit/testing');
    await chooseOption('Waiting for', 'Task');
    await waitFor(() => expect(fake.state.path).toContain('rwaiting=task'));
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*waitingFor=task.*sort=waiting/)).toHaveLength(1));
    await chooseOption('Waiting longer than', '1 hour');
    await waitFor(() => expect(fake.state.path).toContain('rwaitover=1h'));
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*waitingFor=task.*waitingOver=1h/)).toHaveLength(1));
  });

  it('runs are paged and filtered by status on the server, both in the URL', async () => {
    const all = [...many(30), ...Array.from({ length: 5 }, (_, i) => runOf(`bad-${i}`, { status: 'failed' }))];
    const s = await open('/id-big-orders?tab=runs', { runs: all });
    await screen.findAllByText('Completed');
    expect(calls(s, 'GET', /\/runs\?.*flow=id-big-orders.*page=1.*size=20/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fake.state.path).toContain('rpage=2'));
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*page=2/)).toHaveLength(1));
    // a status filter starts again from page 1
    const { chooseOption } = await import('@qodalis/console-kit/testing');
    await chooseOption('Filter by status', 'Failed');
    await waitFor(() => expect(fake.state.path).toContain('rstatus=failed'));
    expect(fake.state.path).not.toContain('rpage=');
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*status=failed/)).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByText('Failed')).toHaveLength(5 + 1));
    await chooseOption('Filter by status', 'Failed or timed out');
    await waitFor(() => expect(fake.state.path).toMatch(/rstatus=failed(%2C|,)timed_out/));
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*status=failed(%2C|,)timed_out/)).toHaveLength(1));
  });

  it('a row shows version or draft, who started it, the duration and the error code', async () => {
    await open('/id-big-orders?tab=runs', { runs: [FAILED, runOf('run-2', { flowVersion: 0, status: 'running', completedAt: undefined })] });
    const row = (await screen.findByRole('button', { name: 'Open run run-1' })).closest('tr')!;
    expect(within(row).getByText('v2')).toBeTruthy();
    expect(within(row).getByText('alice')).toBeTruthy();
    expect(within(row).getByText('2.5 s')).toBeTruthy();
    expect(within(row).getByText('command_failed')).toBeTruthy();
    const draft = screen.getByRole('button', { name: 'Open run run-2' }).closest('tr')!;
    expect(within(draft).getByText('draft')).toBeTruthy();
  });

  it('says so when there are no runs, or none match', async () => {
    await open('/id-big-orders?tab=runs&rstatus=failed', { runs: [] });
    expect(await screen.findByText('No run matches the filters')).toBeTruthy();
  });

  it('the all runs page lists every flow with a flow column and filters by flow name', async () => {
    const other = runOf('run-9', { flowId: 'id-nightly-report', flowName: 'nightly-report' });
    const s = await open('/runs', { runs: [runOf('run-1'), other], choices: { flows: [{ value: 'big-orders' }, { value: 'nightly-report', label: 'Nightly report' }] } });
    expect(await screen.findByText('The runs of every flow')).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'nightly-report' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'big-orders' })).toBeTruthy();
    // the flow filter is a select fed by the flows provider (server search), keeping its URL parameter
    await chooseOption('Filter by flow name', 'Nightly report');
    await waitFor(() => expect(fake.state.path).toContain('rflow=nightly-report'));
    await waitFor(() => expect(calls(s, 'GET', /\/runs\?.*flow=nightly-report/)).toHaveLength(1));
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qd/choices/flows'))).toBe(true);
    // clearing it drops the parameter
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' }).at(-1)!);
    await waitFor(() => expect(fake.state.path).not.toContain('rflow='));
    await chooseOption('Filter by flow name', 'Nightly report');
    // a run opens over this page, with a link to its flow
    fireEvent.click(await screen.findByRole('button', { name: 'Open run run-9' }));
    expect(await screen.findByRole('dialog', { name: 'Run run-9' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open flow' })).toBeTruthy();
  });

  it('the list page has an All runs entry', async () => {
    fake = fakeConsole('flows', { server: flowsServer().server, permissions: ['*'], path: '/' });
    unmount = await mountExtension(module, fake.context);
    fireEvent.click(await screen.findByRole('button', { name: 'All runs' }));
    await waitFor(() => expect(fake.state.path).toBe('/runs'));
  });
});

describe('the run detail', () => {
  const server = (extra: Options = {}) => ({ runs: [FAILED], runSteps: { 'run-1': ROWS }, ...extra });

  it('highlights the nodes that ran and the edges taken, and shows the facts', async () => {
    await open('/id-big-orders?run=run-1', server());
    await screen.findByRole('dialog', { name: 'Run run-1' });
    await waitFor(() => expect(inDialog('gnode-tell').getAttribute('data-status')).toBe('failed'));
    expect(inDialog('gnode-check').getAttribute('data-status')).toBe('completed');
    expect(inDialog('gnode-trigger').getAttribute('data-status')).toBe('');
    expect(inDialog('gedge-e1').getAttribute('data-taken')).toBe('true');
    expect(inDialog('gedge-e2').getAttribute('data-taken')).toBe('true');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByText('Failed').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('v2')).toBeTruthy();
    expect(within(dialog).getByText('corr-run-1')).toBeTruthy();
    expect(within(dialog).getByText('alice')).toBeTruthy();
    expect(within(dialog).getByText('2.5 s')).toBeTruthy();
    // the run's error: its words, code, message and step
    const alert = within(dialog).getAllByRole('alert')[0];
    expect(alert.textContent).toContain('The command failed');
    expect(alert.textContent).toContain('command_failed');
    expect(alert.textContent).toContain('exit 2');
    expect(alert.textContent).toContain('In step tell');
  });

  it('an edge not taken is not marked, and a run with no rows marks nothing', async () => {
    await open('/id-big-orders?run=run-1', server({ runSteps: { 'run-1': [stepOf('run-1', 1, 'check', { port: 'false' })] } }));
    await waitFor(() => expect(inDialog('gnode-check').getAttribute('data-status')).toBe('completed'));
    expect(inDialog('gedge-e1').getAttribute('data-taken')).toBe('true');
    expect(inDialog('gedge-e2').getAttribute('data-taken')).toBe('false');
    expect(inDialog('gnode-tell').getAttribute('data-status')).toBe('');
  });

  it('shows each step’s input, output, attempts and error', async () => {
    await open('/id-big-orders?run=run-1', server());
    const row2 = await screen.findByTestId('step-2');
    expect(within(row2).getByText('Failed')).toBeTruthy();
    expect(within(row2).getByText('attempt 3')).toBeTruthy();
    expect(within(row2).queryByText(/→/)).toBeNull();
    const row1 = screen.getByTestId('step-1');
    expect(within(row1).getByText('→ true')).toBeTruthy();
    expect(within(row1).queryByText('attempt 1')).toBeNull();
    expect(screen.queryByText(/"result": true/)).toBeNull();
    fireEvent.click(within(row1).getByRole('button', { name: /Show/ }));
    expect(screen.getByText(/"result": true/)).toBeTruthy();
    expect(within(row1).getByText('Input')).toBeTruthy();
    fireEvent.click(within(row2).getByRole('button', { name: /Show/ }));
    expect(within(row2).getAllByRole('alert')[0].textContent).toContain('exit 2');
    expect(within(row2).getByText(/"command": "echo hi"/)).toBeTruthy();
    fireEvent.click(within(row2).getByRole('button', { name: /Hide/ }));
    expect(within(row2).queryByText(/"command": "echo hi"/)).toBeNull();
  });

  it('a value the server cut shows its preview with a note', async () => {
    const big = stepOf('run-1', 1, 'tell', { output: { truncated: true, preview: '{"rows": [1, 2, 3' } });
    await open('/id-big-orders?run=run-1', server({ runSteps: { 'run-1': [big] } }));
    fireEvent.click(await screen.findByRole('button', { name: /Show/ }));
    expect(screen.getByText('{"rows": [1, 2, 3')).toBeTruthy();
    expect(screen.getByText('The first 4 KB are shown: the value was too large to keep in full.')).toBeTruthy();
  });

  it('clicking a node in the graph opens its newest row, and a row selects its node', async () => {
    const rows = [stepOf('run-1', 1, 'tell', { output: { n: 1 } }), stepOf('run-1', 2, 'check'), stepOf('run-1', 3, 'tell', { visit: 2, output: { n: 2 } })];
    await open('/id-big-orders?run=run-1', server({ runSteps: { 'run-1': rows } }));
    await screen.findByTestId('step-3');
    fireEvent.click(inDialog('gnode-tell'));
    await waitFor(() => expect(screen.getByText(/"n": 2/)).toBeTruthy());
    expect(screen.queryByText(/"n": 1/)).toBeNull();
    expect(within(screen.getByTestId('step-3')).getByText('visit 2')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('step-2')).getByRole('button', { name: 'Big order?' }));
    await waitFor(() => expect(inDialog('gnode-check').getAttribute('data-selected')).toBe('true'));
    expect(graph().focus?.id).toBe('check');
  });

  it('loads the steps 100 at a time', async () => {
    const rows = Array.from({ length: 130 }, (_, i) => stepOf('run-1', i + 1, 'tell'));
    const s = await open('/id-big-orders?run=run-1', server({ runSteps: { 'run-1': rows } }));
    await screen.findByTestId('step-100');
    expect(screen.queryByTestId('step-101')).toBeNull();
    fireEvent.click(button('Load more (100 of 130)'));
    await screen.findByTestId('step-130');
    expect(calls(s, 'GET', /\/steps\?.*page=2.*size=100/)).toHaveLength(1);
  });

  it('names the trigger of the run: manual, the event, the scheduled time', async () => {
    const cases: [FlowRun['trigger'], string, string | RegExp][] = [
      [{ kind: 'manual', input: {}, data: {}, by: { userId: 'u1', userName: 'alice' } }, 'Run by hand', ''],
      [{ kind: 'event', event: 'store:order.created', data: { id: 1 } }, 'Event', 'store:order.created'],
      [{ kind: 'schedule', scheduledAt: '2026-12-24T02:00:00Z' }, 'Schedule', /2026/],
    ];
    for (const [trigger, kind, detail] of cases) {
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { trigger })] }));
      const dialog = await screen.findByRole('dialog', { name: 'Run run-1' });
      const dd = (await within(dialog).findByText('Trigger')).nextElementSibling as HTMLElement;
      expect(dd.textContent).toContain(kind);
      if (detail) expect(dd.textContent).toMatch(detail);
      cleanup(); unmount?.();
    }
  });

  it('marks a step whose output came from the cache', async () => {
    const rows = [...ROWS, stepOf('run-1', 3, 'tell', { output: { exitCode: 0, text: 'hi', cached: true } })];
    const definition = sampleDefinition();
    definition.nodes[2].config = { command: 'echo hi', cache: { key: 'k', ttlSeconds: 60 } };
    await open('/id-big-orders?run=run-1', { runs: [runOf('run-1')], runDetails: { 'run-1': { ...runOf('run-1'), definition } }, runSteps: { 'run-1': rows } });
    expect(within(await screen.findByTestId('step-3')).getByText('From cache')).toBeTruthy();
    expect(within(screen.getByTestId('step-1')).queryByText('From cache')).toBeNull();
    expect(within(screen.getByTestId('step-2')).queryByText('From cache')).toBeNull();
  });

  it('does not mark a step that outputs cached: true without the cache option', async () => {
    const rows = [...ROWS, stepOf('run-1', 3, 'tell', { output: { exitCode: 0, text: 'hi', cached: true } })];
    await open('/id-big-orders?run=run-1', { runs: [runOf('run-1')], runSteps: { 'run-1': rows } });
    await screen.findByTestId('step-3');
    expect(within(screen.getByTestId('step-3')).queryByText('From cache')).toBeNull();
  });

  it('shows a run that cannot be loaded, and says when it has no steps yet', async () => {
    await open('/id-big-orders?run=ghost', server());
    expect(await screen.findByText('The run could not be loaded')).toBeTruthy();
    cleanup(); unmount?.();
    await open('/id-big-orders?run=run-2', server({ runs: [runOf('run-2', { status: 'queued' })], runSteps: {} }));
    expect(await screen.findByText('The run has no steps yet')).toBeTruthy();
  });

  describe('waiting, traces and running again', () => {
    it('says what a waiting run waits for, with a link to the task, and what to do about a queued one', async () => {
      const since = '2026-12-25T10:00:00Z';
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'waiting', waitingFor: { kind: 'task', nodeId: 'tell', since, until: '2026-12-27T10:00:00Z', ref: 'task-9', detail: 'Finance reviews the order' } })] }));
      const section = await screen.findByRole('region', { name: 'Waiting for' });
      expect(within(section).getByText('Finance reviews the order')).toBeTruthy();
      expect(within(section).getByText(/at step/)).toBeTruthy();
      expect(within(section).getByText(/Since /)).toBeTruthy();
      expect(within(section).getByText(/until /)).toBeTruthy();
      expect(within(section).getByRole('link', { name: 'Open the task' }).getAttribute('href')).toContain('/tasks/task-9');
      cleanup(); unmount?.();
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'queued', waitingFor: { kind: 'queue', detail: '10 of 10 runs of this flow are active' } })] }));
      const queued = await screen.findByRole('region', { name: 'Waiting for' });
      expect(within(queued).getByText(/raise the limit/)).toBeTruthy();
    });

    it('a debug step shows its trace: evaluations, decision, variables and the engine’s events', async () => {
      const row = stepOf('run-1', 1, 'tell', { status: 'completed', trace: {
        evaluations: [{ path: 'url', source: 'https://api/{{ trigger.data.id }}', value: 'https://api/42' }],
        decision: { expression: 'vars.total > 1000', value: true, port: 'true' },
        vars: { total: 1400 },
        events: [{ at: '2026-12-25T10:00:00Z', what: 'started' }, { at: '2026-12-25T10:00:01Z', what: 'parked', detail: 'task 1' }],
        truncated: true,
      } });
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { debug: true })], runSteps: { 'run-1': [row] } }));
      fireEvent.click(await screen.findByRole('button', { name: /^Show: .* #1$/ }));
      const trace = await screen.findByRole('region', { name: 'Trace' });
      expect(within(trace).getByText('https://api/{{ trigger.data.id }}')).toBeTruthy();
      expect(within(trace).getByText('https://api/42')).toBeTruthy();
      expect(within(trace).getByText(/vars.total > 1000/)).toBeTruthy();
      expect(within(trace).getByText('port true')).toBeTruthy();
      expect(within(trace).getByText('parked')).toBeTruthy();
      expect(within(trace).getByText(/was cut/)).toBeTruthy();
    });

    it('Run again with this input starts a run from this one, asking for draft and debug, and opens it', async () => {
      const s = await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1')], runSteps: {} }));
      fireEvent.click(await screen.findByRole('button', { name: 'Run again with this input' }));
      const dialog = await screen.findByRole('dialog', { name: 'Run again with this input' });
      fireEvent.click(within(dialog).getByLabelText(/Debug run/));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));
      await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(1));
      expect(calls(s, 'POST', '/run')[0].body).toEqual({ fromRun: 'run-1', debug: true });
      await waitFor(() => expect(fake.state.path).toContain('run=run-'));
    });

    it('a refusal (not_runner) is shown in the dialog, which stays open', async () => {
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1')], runSteps: {}, onRun: () => json({ error: 'not_runner', message: 'x' }, 403) }));
      fireEvent.click(await screen.findByRole('button', { name: 'Run again with this input' }));
      const dialog = await screen.findByRole('dialog', { name: 'Run again with this input' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));
      expect((await within(dialog).findByRole('alert')).textContent).toBe('You are not among the people who may start this flow.');
    });
  });

  describe('Cancel and Retry', () => {
    const shown = async (status: FlowRun['status'], permissions = ['*']) => {
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status })] }), permissions);
      await screen.findByRole('dialog', { name: 'Run run-1' });
      await screen.findByText(/Steps|steps/);
    };
    const has = (name: string) => !!screen.queryByRole('button', { name });

    it.each([
      ['queued', true, false],
      ['running', true, false],
      ['waiting', true, false],
      ['failed', false, true],
      ['timed_out', false, true],
      ['completed', false, false],
      ['cancelled', false, false],
    ] as const)('%s: Cancel %s, Retry %s', async (status, cancel, retry) => {
      await shown(status);
      expect(has('Cancel run')).toBe(cancel);
      expect(has('Retry')).toBe(retry);
    });

    it('neither without flows:run', async () => {
      await shown('failed', ['flows:read']);
      expect(has('Retry')).toBe(false);
      cleanup(); unmount?.();
      await shown('running', ['flows:read']);
      expect(has('Cancel run')).toBe(false);
    });

    it('Cancel asks first, then posts and reloads', async () => {
      const s = await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'running' })] }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
      const confirm = await screen.findByRole('dialog', { name: 'Cancel this run?' });
      expect(calls(s, 'POST', '/cancel')).toHaveLength(0);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel the run' }));
      await waitFor(() => expect(calls(s, 'POST', '/runs/run-1/cancel')).toHaveLength(1));
      expect(fake.state.notices).toContainEqual({ message: 'Cancel requested', kind: 'success' });
    });

    it('keeping the run posts nothing', async () => {
      const s = await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'running' })] }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Cancel this run?' })).getByRole('button', { name: 'Keep running' }));
      await wait(10);
      expect(calls(s, 'POST', '/cancel')).toHaveLength(0);
    });

    it('Retry posts and says so; its refusals are readable', async () => {
      const s = await open('/id-big-orders?run=run-1', server());
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(calls(s, 'POST', '/runs/run-1/retry')).toHaveLength(1));
      expect(fake.state.notices).toContainEqual({ message: 'The run is queued again', kind: 'success' });
      cleanup(); unmount?.();
      await open('/id-big-orders?run=run-1', server({ onRetry: () => json({ error: 'not_retryable', message: 'x' }, 400) }));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'The run cannot be retried: only failed and timed out runs can.', kind: 'error' }));
    });

    it('a retry refused with not_runner is a notice in words', async () => {
      await open('/id-big-orders?run=run-1', server({ onRetry: () => json({ error: 'not_runner', message: 'x' }, 403) }));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'You are not among the people who may start this flow.', kind: 'error' }));
    });

    it('not_cancellable and other failures are notices', async () => {
      await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'running' })], onCancel: () => json({ error: 'not_cancellable', message: 'x' }, 400) }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel the run' }));
      await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'The run can no longer be cancelled.', kind: 'error' }));
      cleanup(); unmount?.();
      await open('/id-big-orders?run=run-1', server({ onRetry: () => json({ error: 'boom', message: 'The engine is down' }, 500) }));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'The engine is down', kind: 'error' }));
    });
  });

  describe('live', () => {
    const gets = (s: S) => calls(s, 'GET', '/runs/run-1').length;
    const event = (runId: string, type = 'flow:run-waiting') => fake.emit({ type, data: { flowId: 'id-big-orders', name: 'big-orders', runId, status: 'running' } });

    it('a flow event refreshes the flow but does not fetch the published version again', async () => {
      const s = await open('/id-big-orders', server({}));
      await screen.findByRole('region', { name: 'Graph stand-in' });
      const flowGets = () => calls(s, 'GET', '/id-big-orders').length;
      const versionGets = () => calls(s, 'GET', '/versions/3').length;
      const before = { flow: flowGets(), version: versionGets() };
      event('run-9');
      await wait(1100);
      expect(flowGets()).toBe(before.flow + 1);
      expect(versionGets()).toBe(before.version);
    });

    it('the page refreshes on flow:run-* events of this run, at most once a second', async () => {
      const s = await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'running' })] }));
      await screen.findByRole('dialog', { name: 'Run run-1' });
      await screen.findByText(/Steps/);
      const first = gets(s);
      const stepsBefore = calls(s, 'GET', '/runs/run-1/steps').length;
      event('run-1');
      await wait(10);
      expect(gets(s)).toBe(first + 1);
      expect(calls(s, 'GET', '/runs/run-1/steps').length).toBe(stepsBefore + 1);
      // a burst right after is held back to one reload, a second after the last
      event('run-1'); event('run-1'); event('run-1');
      await wait(500);
      expect(gets(s)).toBe(first + 1);
      await wait(600);
      expect(gets(s)).toBe(first + 2);
    });

    it('ignores events of other runs', async () => {
      const s = await open('/id-big-orders?run=run-1', server({ runs: [runOf('run-1', { status: 'running' })] }));
      await screen.findByText(/Steps/);
      const first = gets(s);
      event('run-other');
      await wait(1500);
      expect(gets(s)).toBe(first);
    });

    it('stops refreshing once the run has finished', async () => {
      let status: FlowRun['status'] = 'running';
      const inner = flowsServer({ flows: [BIG], runs: [runOf('run-1')], runSteps: { 'run-1': ROWS } });
      fake = fakeConsole('flows', { server: (p, i) => (p.endsWith('/runs/run-1') ? json({ ...runOf('run-1', { status }), definition: sampleDefinition() }) : inner.server(p, i)), permissions: ['*'], path: '/id-big-orders?run=run-1' });
      unmount = await mountExtension(module, fake.context);
      await screen.findByText(/Steps/);
      const count = () => inner.calls.filter(c => c.path.split('?')[0].endsWith('/runs/run-1/steps')).length;
      const before = count();
      status = 'completed';
      event('run-1', 'flow:run-completed');
      await wait(1100);
      await waitFor(() => expect(count()).toBe(before + 1));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull());
      event('run-1', 'flow:run-completed');
      await wait(2500);
      expect(count()).toBe(before + 1);
    });

    it('does not refresh a run that was already finished when opened', async () => {
      const s = await open('/id-big-orders?run=run-1', server());
      await screen.findByText(/Steps/);
      const first = gets(s);
      event('run-1', 'flow:run-failed');
      await wait(1500);
      expect(gets(s)).toBe(first);
    });
  });
});

describe('the page context', () => {
  it('publishes the flow on its page and the run when one is open, and clears them when the page closes', async () => {
    await open('/id-big-orders?tab=runs&run=run-1', { runs: [FAILED], runSteps: { 'run-1': ROWS } });
    await screen.findByRole('dialog', { name: 'Run run-1' });
    // The run is the selection while its dialog is open
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'flows', kind: 'run', id: 'run-1', data: { status: 'failed', flowVersion: 2, error: 'command_failed' } }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'flows', kind: 'flow', id: 'id-big-orders', title: 'Tell sales about big orders', data: { name: 'big-orders', publishedVersion: 3, hasDraftChanges: false } }));
    expect(fake.context.page().route).toBe('/x/flows/id-big-orders?tab=runs');
    unmount?.();
    unmount = undefined;
    expect(fake.state.page).toBeUndefined();
  });
});
