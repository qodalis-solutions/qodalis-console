// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { FLOWS, flow, flowsServer, runOf, stepOf, type Options } from '../test/fixtures';
import type { CanvasProps } from './Canvas';

// The canvas is a list of nodes that exposes what a debug run draws on it
vi.mock('./Canvas', () => ({
  default: (props: CanvasProps) => {
    (globalThis as { __canvas?: CanvasProps }).__canvas = props;
    return (
      <div role="region" aria-label="Canvas stand-in" data-readonly={String(props.readOnly)}>
        <ul>
          {props.definition.nodes.map(n => (
            <li key={n.id} data-testid={`node-${n.id}`} data-status={props.nodeStatus?.[n.id]} data-paused={String(props.debug?.pausedAt === n.id)} data-breakpoint={String(props.debug?.breakpoints.has(n.id) ?? false)}>
              <button type="button" onClick={() => props.onSelect(n.id)}>{`select ${n.id}`}</button>
              {props.debug && <button type="button" onClick={() => props.debug!.toggle(n.id)}>{props.debug.label(n.id, props.debug.breakpoints.has(n.id))}</button>}
            </li>
          ))}
        </ul>
      </div>
    );
  },
}));
const canvas = () => (globalThis as unknown as { __canvas: CanvasProps }).__canvas;

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const BIG = flow('big-orders', { title: 'Tell sales about big orders', hasDraftChanges: true });
const waitingRun = (extra = {}) => runOf('dbg-1', { status: 'waiting', debug: true, flowVersion: 0, waitingFor: { kind: 'debugger', nodeId: 'check', since: '2026-12-25T10:00:00Z', detail: 'paused before Big order?' }, ...extra });

async function open(options: Options = {}, permissions = ['*'], path = '/id-big-orders/edit') {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], runs: [waitingRun()], runSteps: { 'dbg-1': [] }, onRun: () => json({ runId: 'dbg-1' }, 202), ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  await screen.findByRole('region', { name: 'Canvas stand-in' });
  return server;
}
const calls = (s: Awaited<ReturnType<typeof open>>, method: string, suffix = '') => s.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

async function startDebug(s: Awaited<ReturnType<typeof open>>) {
  fireEvent.click(button('Debug'));
  const dialog = await screen.findByRole('dialog', { name: 'Debug big-orders' });
  expect((within(dialog).getByLabelText('Pause before the first step') as HTMLInputElement).checked).toBe(true);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Start debugging' }));
  await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(1));
  await screen.findByRole('toolbar', { name: 'Debug' });
  return calls(s, 'POST', '/run')[0].body as Record<string, unknown>;
}

describe('the builder’s Debug', () => {
  it('starts a debug run of the draft paused at the first step, then shows it live and read-only', async () => {
    const s = await open();
    const body = await startDebug(s);
    expect(body).toMatchObject({ version: 'draft', debug: true, pause: 'first' });
    expect(canvas().readOnly).toBe(true);
    expect(screen.getByText('The flow is read-only while a debug run of it is open.')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole('toolbar', { name: 'Debug' })).getByRole('status').textContent).toBe('Paused before Big order?'));
    expect(screen.getByTestId('node-check').getAttribute('data-paused')).toBe('true');
    expect(button('Step').disabled).toBe(false);
  });

  it('is offered only to people who may edit and run', async () => {
    await open({}, ['flows:read', 'flows:run']);
    expect(screen.queryByRole('button', { name: 'Debug' })).toBeNull();
  });

  it('debugs the published version of a code flow, which has no draft', async () => {
    const s = await open({}, ['*'], '/id-from-file/edit');
    fireEvent.click(button('Debug'));
    const dialog = await screen.findByRole('dialog', { name: 'Debug from-file' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start debugging' }));
    await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(1));
    const body = calls(s, 'POST', '/run')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ debug: true, pause: 'first' });
    expect(body).not.toHaveProperty('version');
    expect(calls(s, 'PUT')).toHaveLength(0);
  });

  it('Step, Continue and Stop post the action with the breakpoints and mocks; Close leaves the run as it is', async () => {
    const s = await open();
    await startDebug(s);
    await waitFor(() => expect(button('Step').disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Set a breakpoint before tell' }));
    expect(JSON.parse(localStorage.getItem('qcli.flows.breakpoints.id-big-orders') ?? '[]')).toEqual(['tell']);
    fireEvent.click(button('Step'));
    await waitFor(() => expect(calls(s, 'POST', '/runs/dbg-1/debug')).toHaveLength(1));
    expect(calls(s, 'POST', '/runs/dbg-1/debug')[0].body).toEqual({ action: 'step', breakpoints: ['tell'], mocks: {} });
    fireEvent.click(button('Continue'));
    await waitFor(() => expect(calls(s, 'POST', '/runs/dbg-1/debug')).toHaveLength(2));
    expect(calls(s, 'POST', '/runs/dbg-1/debug')[1].body).toMatchObject({ action: 'continue' });
    fireEvent.click(button('Stop'));
    await waitFor(() => expect(calls(s, 'POST', '/runs/dbg-1/debug')).toHaveLength(3));
    expect(calls(s, 'POST', '/runs/dbg-1/debug')[2].body).toMatchObject({ action: 'stop' });
    fireEvent.click(button('Close debugging'));
    expect(screen.queryByRole('toolbar', { name: 'Debug' })).toBeNull();
    expect(canvas().readOnly).toBe(false);
    expect(calls(s, 'POST', '/runs/dbg-1/debug')).toHaveLength(3);
  });

  it('breakpoints are kept per flow in the browser and sent with the start', async () => {
    localStorage.setItem('qcli.flows.breakpoints.id-big-orders', JSON.stringify(['tell']));
    const s = await open();
    expect(await startDebug(s)).toMatchObject({ breakpoints: ['tell'] });
    expect(screen.getByTestId('node-tell').getAttribute('data-breakpoint')).toBe('true');
  });

  it('shows the run’s variables as they are now, not as the last traced step saw them', async () => {
    const rows = [stepOf('dbg-1', 1, 'check', { status: 'completed', port: 'true', trace: { vars: {} } })];
    const s = await open({ runs: [waitingRun({ state: { vars: { fee: 30 } } })], runSteps: { 'dbg-1': rows } });
    await startDebug(s);
    fireEvent.click(screen.getByRole('button', { name: 'select check' }));
    const panel = await screen.findByRole('complementary', { name: 'Debug panel' });
    await waitFor(() => expect(within(panel).getByText(/"fee": 30/)).toBeTruthy());
  });

  it('the panel shows a step’s input, output and trace, and a step that has not run can be skipped with an output', async () => {
    const rows = [stepOf('dbg-1', 1, 'check', { status: 'completed', port: 'true', input: { n: 1 }, output: { result: true }, trace: { decision: { expression: 'a > 1', value: true, port: 'true' }, vars: { total: 5 } } })];
    const s = await open({ runSteps: { 'dbg-1': rows } });
    await startDebug(s);
    await waitFor(() => expect(screen.getByTestId('node-check').getAttribute('data-status')).toBe('completed'));
    fireEvent.click(screen.getByRole('button', { name: 'select check' }));
    const panel = await screen.findByRole('complementary', { name: 'Debug panel' });
    expect(within(panel).getByRole('region', { name: 'Trace' })).toBeTruthy();
    expect(within(panel).getByText('Variables of the run')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'select tell' }));
    expect(await within(panel).findByText('This step has not run yet.')).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText('Output (JSON)'), { target: { value: '{ nope' } });
    expect(within(panel).getByText('The output is not valid JSON.')).toBeTruthy();
    expect((within(panel).getByRole('button', { name: 'Skip this step' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(panel).getByLabelText('Output (JSON)'), { target: { value: '{"exitCode":0}' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Skip this step' }));
    expect(within(panel).getByText('Will be skipped: leaves by port out')).toBeTruthy();
    fireEvent.click(button('Step'));
    await waitFor(() => expect(calls(s, 'POST', '/runs/dbg-1/debug')).toHaveLength(1));
    expect(calls(s, 'POST', '/runs/dbg-1/debug')[0].body).toMatchObject({ mocks: { tell: { port: 'out', output: { exitCode: 0 } } } });
  });

  it('Restart stops the run and starts another from its input', async () => {
    let n = 0;
    const s = await open({ onRun: () => json({ runId: `dbg-${++n}` }, 202), runs: [waitingRun(), waitingRun({ id: 'dbg-2' })], runSteps: { 'dbg-1': [], 'dbg-2': [] } });
    await startDebug(s);
    fireEvent.click(button('Restart'));
    await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(2));
    expect(calls(s, 'POST', '/runs/dbg-1/debug')[0].body).toMatchObject({ action: 'stop' });
    expect(calls(s, 'POST', '/run')[1].body).toMatchObject({ version: 'draft', debug: true, pause: 'first', fromRun: 'dbg-1' });
  });

  it('a refusal (not_paused) is a notice in words', async () => {
    const s = await open({ onDebug: () => json({ error: 'not_paused', message: 'x' }, 409) });
    await startDebug(s);
    await waitFor(() => expect(button('Step').disabled).toBe(false));
    fireEvent.click(button('Step'));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'The run is not paused.', kind: 'error' }));
  });
});
