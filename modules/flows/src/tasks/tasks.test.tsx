// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { flow, flowsServer, runOf, stepOf, type Options } from '../test/fixtures';
import type { FlowTask } from '../types';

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

const task = (id: string, extra: Partial<FlowTask> = {}): FlowTask => ({
  id, runId: `run-${id}`, flowId: 'id-refunds', flowName: 'refunds', nodeId: 'approve', title: `Approve refund ${id}`, description: 'Order 7 asked by Ann',
  outcomes: [{ name: 'approve', title: 'Approve', style: 'primary' }, { name: 'reject', title: 'Reject', style: 'danger' }],
  form: [{ name: 'note', title: 'Note', type: 'text', required: true }], actors: { groups: ['finance'], users: ['ann'] },
  status: 'open', createdAt: '2026-12-25T09:00:00Z', ...extra,
});
const TASKS = [task('t1'), task('t2', { claimedBy: { id: '1', name: 'root' }, title: 'Ship order 9', form: [] }), task('t3', { claimedBy: { id: '9', name: 'bob' }, title: 'Review contract' }), task('t4', { status: 'completed', outcome: 'approve', completedBy: { id: '1', name: 'root' }, values: { note: 'fine' }, comment: 'ok', title: 'Old one' })];

async function open(path: string, options: Options = {}, permissions = ['*']) {
  const server = flowsServer({ flows: [flow('refunds')], tasks: TASKS.map(t => ({ ...t })), ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const posts = (s: Awaited<ReturnType<typeof open>>, suffix: string) => s.calls.filter(c => c.method === 'POST' && c.path.endsWith(suffix));

describe('My tasks', () => {
  it('lists the tasks with their state and who holds them, paged and filtered by the server, and a row opens the task', async () => {
    const s = await open('/tasks');
    const row = (await screen.findByRole('link', { name: 'Approve refund t1' })).closest('tr') as HTMLElement;
    expect(within(row).getAllByText('Open').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('link', { name: 'Ship order 9' }).closest('tr') as HTMLElement).getAllByText('Claimed').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('link', { name: 'Review contract' }).closest('tr') as HTMLElement).getByText('bob')).toBeTruthy();
    expect(s.calls.some(c => c.path.includes('/tasks?') && c.path.includes('page=1') && c.path.includes('size=20'))).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: 'State' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Completed' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Approve refund t1' })).toBeNull());
    expect(screen.getByRole('link', { name: 'Old one' })).toBeTruthy();
    expect(fake.state.path).toContain('state=completed');
    fireEvent.click(screen.getByRole('link', { name: 'Old one' }));
    await waitFor(() => expect(fake.state.path).toBe('/tasks/t4'));
  });

  it('the flow filter is a select fed by the flows provider (server search), keeps ?flow= and can be cleared', async () => {
    const s = await open('/tasks', { choices: { flows: [{ value: 'refunds', label: 'Refunds' }, { value: 'orders' }] } });
    await screen.findByRole('link', { name: 'Approve refund t1' });
    await chooseOption('Flow', 'Refunds');
    await waitFor(() => expect(fake.state.path).toContain('flow=refunds'));
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qcli/choices/flows'))).toBe(true);
    await waitFor(() => expect(s.calls.some(c => c.path.includes('/tasks?') && c.path.includes('flow=refunds'))).toBe(true));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' }).at(-1)!);
    await waitFor(() => expect(fake.state.path).not.toContain('flow='));
  });

  it('says so when nothing waits, and only flows:admin may see all tasks', async () => {
    await open('/tasks', { tasks: [] }, ['flows:read', 'flows:tasks']);
    expect(await screen.findByText('Nothing waits for you')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Which tasks' })).toBeNull();
    cleanup(); unmount?.();
    const admin = await open('/tasks?scope=all', {}, ['*']);
    await screen.findByRole('link', { name: 'Approve refund t1' });
    expect(screen.getByRole('combobox', { name: 'Which tasks' })).toBeTruthy();
    expect(admin.calls.some(c => c.path.includes('scope=all'))).toBe(true);
  });

  it('needs flows:tasks; the flows list has a My tasks button with the open count only with it', async () => {
    await open('/tasks', {}, ['flows:read']);
    expect(await screen.findByText(/flows:tasks/)).toBeTruthy();
    cleanup(); unmount?.();
    await open('/', {}, ['flows:read']);
    await screen.findByRole('link', { name: 'refunds' });
    expect(screen.queryByRole('button', { name: /My tasks/ })).toBeNull();
    cleanup(); unmount?.();
    await open('/', {}, ['flows:read', 'flows:tasks']);
    fireEvent.click(await screen.findByRole('button', { name: 'My tasks (3)' }));
    await waitFor(() => expect(fake.state.path).toBe('/tasks'));
  });
});

describe('a task', () => {
  it('shows the description, who may act and who holds it; Claim then Release', async () => {
    const s = await open('/tasks/t1');
    expect(await screen.findByText('Order 7 asked by Ann')).toBeTruthy();
    expect(screen.getByText('Users: ann')).toBeTruthy();
    expect(screen.getByText('Groups: finance')).toBeTruthy();
    expect(screen.getByText('Nobody has claimed it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    await waitFor(() => expect(posts(s, '/claim')).toHaveLength(1));
    expect(await screen.findByText('root')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(posts(s, '/release')).toHaveLength(1));
    expect(await screen.findByText('Nobody has claimed it')).toBeTruthy();
  });

  it('claiming a task keeps the comment and the form values typed so far', async () => {
    const s = await open('/tasks/t1');
    fireEvent.change(await screen.findByLabelText('Comment'), { target: { value: 'half written' } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'a note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    await waitFor(() => expect(posts(s, '/claim')).toHaveLength(1));
    expect(await screen.findByText('root')).toBeTruthy();
    expect((screen.getByLabelText('Comment') as HTMLTextAreaElement).value).toBe('half written');
    expect((screen.getByLabelText(/^Note/) as HTMLInputElement).value).toBe('a note');
  });

  it('completes with an outcome: the form is checked, the comment sent, the buttons carry the outcome styles', async () => {
    const s = await open('/tasks/t1');
    const approve = (await screen.findByRole('button', { name: 'Approve' })) as HTMLButtonElement;
    const reject = screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement;
    expect(reject.className).toContain('text-error');
    expect(approve.disabled).toBe(true); // the note is required
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'looks right' } });
    fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'thanks' } });
    await waitFor(() => expect(approve.disabled).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(posts(s, '/complete')).toHaveLength(1));
    expect(posts(s, '/complete')[0].body).toEqual({ outcome: 'approve', values: { note: 'looks right' }, comment: 'thanks' });
    expect(await screen.findByText(/Approve, by root/)).toBeTruthy();
  });

  it('a task claimed by somebody else cannot be completed from here', async () => {
    await open('/tasks/t3');
    expect((await screen.findAllByText('bob')).length).toBeGreaterThan(0);
    expect(screen.getByText(/only they can complete it/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Claim' })).toBeNull();
  });

  it('a task nobody asked for a form of just has its outcome buttons', async () => {
    const s = await open('/tasks/t2');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(posts(s, '/complete')).toHaveLength(1));
    expect(posts(s, '/complete')[0].body).toEqual({ outcome: 'reject' });
  });

  it('when somebody else was first the person is told and the task reloads', async () => {
    await open('/tasks/t2', { taskConflict: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fake.state.notices.some(n => /Someone else changed or completed this task/.test(n.message))).toBe(true));
  });

  it('the real server answers task_closed when somebody completed it first: the same notice and reload', async () => {
    await open('/tasks/t2', { taskConflict: 'task_closed' });
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fake.state.notices.some(n => /Someone else changed or completed this task/.test(n.message))).toBe(true));
  });

  it('a finished task shows its result, values and comment, with no buttons to decide', async () => {
    await open('/tasks/t4');
    expect(await screen.findByText(/Approve, by root/)).toBeTruthy();
    expect(screen.getByText('ok')).toBeTruthy();
    expect(screen.getByText(/"note": "fine"/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('flows:admin may reassign (a picker of actors) and cancel (after a confirmation)', async () => {
    const s = await open('/tasks/t1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reassign' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Users/ }));
    const search = within(document.body).getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'carol' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(screen.getAllByText('carol').length).toBeGreaterThan(0));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reassign' }));
    await waitFor(() => expect(posts(s, '/reassign')).toHaveLength(1));
    expect(posts(s, '/reassign')[0].body).toEqual({ actors: { users: ['ann', 'carol'], groups: ['finance'] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the task' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Cancel this task?' })).getByRole('button', { name: 'Cancel the task' }));
    await waitFor(() => expect(posts(s, '/cancel')).toHaveLength(1));
  });

  it('without flows:admin there is no Reassign or Cancel', async () => {
    await open('/tasks/t1', {}, ['flows:read', 'flows:tasks']);
    await screen.findByRole('button', { name: 'Claim' });
    expect(screen.queryByRole('button', { name: 'Reassign' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel the task' })).toBeNull();
  });
});

describe('around the task', () => {
  it('a waiting run names the task with who may act and links to it', async () => {
    await open('/id-refunds?run=run-t1', {
      flows: [flow('refunds')],
      runs: [runOf('run-t1', { flowId: 'id-refunds', flowName: 'refunds', status: 'waiting' })],
      runSteps: { 'run-t1': [stepOf('run-t1', 1, 'approve', { status: 'waiting', type: 'human.task' })] },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Run run-t1' });
    const waiting = await within(dialog).findByRole('region', { name: 'Waiting for a person' });
    expect(within(waiting).getByText('Approve refund t1')).toBeTruthy();
    expect(within(waiting).getByText(/May act: Users: ann; Groups: finance/)).toBeTruthy();
    fireEvent.click(within(waiting).getByRole('link', { name: 'Open the task' }));
    await waitFor(() => expect(fake.state.path).toBe('/tasks/t1'));
  });

  it('the overview card has a "Tasks for you" tile with the open count, only with flows:tasks', async () => {
    const card = module.overview!.cards!.find(c => c.id === 'flows')!;
    const mount = async (permissions: string[]) => {
      const server = flowsServer({ tasks: TASKS.map(t => ({ ...t })) });
      const f = fakeConsole('flows', { server: server.server, permissions });
      const host = document.createElement('div');
      document.body.appendChild(host);
      await card.mount(host, f.context);
      return { host, f };
    };
    const { host, f } = await mount(['*']);
    await waitFor(() => expect(within(host).getByRole('button', { name: /Tasks for you/ })).toBeTruthy());
    expect(within(host).getByRole('button', { name: /Tasks for you/ }).textContent).toContain('3');
    fireEvent.click(within(host).getByRole('button', { name: /Tasks for you/ }));
    expect(f.state.path).toBe('/tasks');
    host.remove();
    const second = await mount(['flows:read']);
    await waitFor(() => expect(within(second.host).getByText('Runs today')).toBeTruthy());
    expect(within(second.host).queryByRole('button', { name: /Tasks for you/ })).toBeNull();
    second.host.remove();
    void json;
  });
});
