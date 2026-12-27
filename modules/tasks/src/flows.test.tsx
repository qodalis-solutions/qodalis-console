// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { task, tasksServer, type Options } from './test/fixtures';
import type { Activity, Comment, MyWork } from './types';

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

async function renderPage(path: string, options: Options = {}, permissions = ['*']) {
  const server = tasksServer(options);
  fake = fakeConsole('tasks', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}

const FLOWS = [{ id: 'f1', name: 'refund-approvals', title: 'Refund approvals' }, { id: 'f2', name: 'welcome-mail' }];
const FLOW_PERSON = { id: 'flow:f1', name: 'Flow: refund-approvals' };
const settle = () => act(async () => {});

describe('flows as members of a project', () => {
  const open = (options: Options = {}, permissions?: string[]) => renderPage('/projects/DEMO?section=members', options, permissions);
  const kindOptions = async () => {
    fireEvent.click(await screen.findByRole('combobox', { name: 'Kind' }));
    return screen.getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent);
  };

  it('offers the kind Flow next to person and group, and a flow is picked from a searchable list of the flows the person may read', async () => {
    const s = await open({ flows: FLOWS });
    await settle();
    expect(await kindOptions()).toEqual(['Person', 'Group', 'Flow']);
    fireEvent.click(screen.getAllByRole('option')[2]);
    await settle();
    await chooseOption('Pick a flow', 'Refund approvals');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const row = (await screen.findByText('refund-approvals')).closest('li')!;
    expect(within(row).getByRole('img', { name: 'Flow' })).toBeTruthy();
    expect(within(row).getByText('Flow', { selector: 'span' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.calls.some(c => c.method === 'PUT' && c.path.endsWith('/members'))).toBe(true));
    expect(s.calls.find(c => c.method === 'PUT' && c.path.endsWith('/members'))!.body).toEqual({
      members: expect.arrayContaining([{ kind: 'flow', subjectId: 'f1', role: 'member' }]),
    });
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qcli/flows?') && c.path.includes('size='))).toBe(true);
  });

  it('searches the flows on the server as you type', async () => {
    const s = await open({ flows: FLOWS });
    await settle();
    await kindOptions();
    fireEvent.click(screen.getAllByRole('option')[2]);
    await settle();
    fireEvent.click(screen.getByRole('combobox', { name: 'Pick a flow' }));
    fireEvent.change(await screen.findByRole('combobox', { name: /Search/ }), { target: { value: 'welcome' } });
    await waitFor(() => expect(s.calls.some(c => c.path.includes('q=welcome'))).toBe(true));
  });

  it('is not offered without the flows plugin (404) or without flows:read', async () => {
    await open({});
    await settle();
    expect(await kindOptions()).toEqual(['Person', 'Group']);
    cleanup();
    unmount?.();
    const s = await open({ flows: FLOWS }, ['tasks:use', 'tasks:admin']);
    await settle();
    expect(await kindOptions()).toEqual(['Person', 'Group']);
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qcli/flows'))).toBe(false);
  });

  it('lists a flow member with its icon and name and a role select; a removal asks first', async () => {
    const s = await open({ flows: FLOWS, members: [{ kind: 'user', subjectId: 'u-root', name: 'root', role: 'admin' }, { kind: 'flow', subjectId: 'f1', name: 'refund-approvals', role: 'member' }] });
    const row = (await screen.findByText('refund-approvals')).closest('li')!;
    expect(within(row).getByRole('img', { name: 'Flow' })).toBeTruthy();
    expect(within(row).getByRole('combobox', { name: 'Role of refund-approvals' })).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Remove refund-approvals' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('refund-approvals');
    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel/ }));
    await settle();
    expect(screen.queryByText('refund-approvals')).not.toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Remove refund-approvals' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByText('refund-approvals')).toBeNull());
    expect(s.calls.some(c => c.method === 'PUT')).toBe(false);
  });

  it('a member whose flow no longer exists reads "Flow (deleted)"', async () => {
    await open({ flows: FLOWS, members: [{ kind: 'user', subjectId: 'u-root', name: 'root', role: 'admin' }, { kind: 'flow', subjectId: 'gone-id', name: 'gone-id', role: 'viewer' }] });
    expect(await screen.findByText('Flow (deleted)')).toBeTruthy();
  });

  it('a flow does not count as the project’s admin', async () => {
    await open({ flows: FLOWS, members: [{ kind: 'user', subjectId: 'u-root', name: 'root', role: 'admin' }, { kind: 'flow', subjectId: 'f1', name: 'refund-approvals', role: 'admin' }] });
    const row = (await screen.findByText('root')).closest('li')!;
    fireEvent.click(within(row).getByRole('combobox', { name: 'Role of root' }));
    fireEvent.click(screen.getAllByRole('option').find(o => o.textContent?.startsWith('Member'))!);
    expect(await screen.findByText('A project needs at least one admin.')).toBeTruthy();
  });
});

describe('a flow in the task drawer', () => {
  const comment: Comment = { id: 'c1', taskId: 't1', author: FLOW_PERSON, body: 'Looks fine to me', editedAt: null, deletedAt: null, createdAt: '2026-12-26T10:00:00.000Z', updatedAt: '2026-12-26T10:00:00.000Z' };
  const activity: Activity[] = [{ id: 'a1', kind: 'changed', field: 'status', from: 'To do', to: 'Done', at: '2026-12-26T11:00:00.000Z', actor: FLOW_PERSON }];
  const drawer = async (options: Options = {}) => {
    await renderPage('/board?project=DEMO&task=DEMO-1', { comments: [comment], activity, tasks: [task(1, { title: 'Refund #7', reporter: FLOW_PERSON, source: 'flows', sourceRef: 'run-9' })], ...options });
    return screen.findByRole('dialog', { name: /DEMO-1/ });
  };

  it('shows the reporter and the comment author as "Flow: <name>" with the flow icon, linked to the flow', async () => {
    const d = await drawer();
    const reporter = await within(d).findByRole('link', { name: 'Flow: refund-approvals', description: '' }).catch(() => within(d).findAllByRole('link', { name: 'Flow: refund-approvals' }).then(l => l[0]));
    expect(reporter.getAttribute('href')).toMatch(/\/x\/flows\/f1$/);
    const links = within(d).getAllByRole('link', { name: 'Flow: refund-approvals' });
    // the reporter (in the fields of both layouts) and the author of the comment
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(within(d).getAllByRole('img', { name: 'Flow' }).length).toBeGreaterThan(0);
    expect(within(d).getByText('Looks fine to me')).toBeTruthy();
  });

  it('shows the actor of the history as a flow too', async () => {
    const d = await drawer();
    fireEvent.click(within(d).getByRole('tab', { name: 'History' }));
    const item = (await within(d).findByText(/changed Status/i)).closest('li')!;
    const link = within(item).getByRole('link', { name: 'Flow: refund-approvals' });
    expect(link.getAttribute('href')).toMatch(/\/x\/flows\/f1$/);
    expect(within(item).getByRole('img', { name: 'Flow' })).toBeTruthy();
  });

  it('a deleted flow is named "Flow (deleted)" and is not a link', async () => {
    const gone = { id: 'flow:f9', name: 'Flow: (deleted)' };
    const d = await drawer({ comments: [{ ...comment, author: gone }], tasks: [task(1, { reporter: gone, source: 'flows', sourceRef: 'run-9' })] });
    expect((await within(d).findAllByText('Flow (deleted)')).length).toBeGreaterThan(0);
    expect(within(d).queryByRole('link', { name: /Flow \(deleted\)/ })).toBeNull();
  });

  it('a task made by a flow links to the run (the Runs page opens it)', async () => {
    const d = await drawer();
    const link = within(d).getByRole('link', { name: 'Created by a flow' });
    expect(link.getAttribute('href')).toMatch(/\/x\/flows\/runs\?run=run-9$/);
  });

  it('a source reference of the form run:node:visit links to the run, and a bare run id still does', async () => {
    let d = await drawer({ tasks: [task(1, { source: 'flows', sourceRef: 'run-9:create:2' })] });
    expect(within(d).getByRole('link', { name: 'Created by a flow' }).getAttribute('href')).toMatch(/\/x\/flows\/runs\?run=run-9$/);
    cleanup();
    unmount?.();
    d = await drawer({ tasks: [task(1, { source: 'flows', sourceRef: 'run-7' })] });
    expect(within(d).getByRole('link', { name: 'Created by a flow' }).getAttribute('href')).toMatch(/\/x\/flows\/runs\?run=run-7$/);
  });

  it('a person is shown as before', async () => {
    const d = await drawer({ comments: [{ ...comment, author: { id: 'u-ann', name: 'ann' } }], tasks: [task(1, { reporter: { id: 'u-root', name: 'root' } })] });
    expect(await within(d).findByText('ann')).toBeTruthy();
    expect(within(d).queryByRole('img', { name: 'Flow' })).toBeNull();
  });
});

describe('approvals in My work', () => {
  const answer: MyWork = {
    total: 3,
    totals: { approval: 2, assigned: 1, mentioned: 0, due: 0, watching: 0 },
    unavailable: [],
    items: [
      { kind: 'approval', id: 'ft-1', title: 'Approve refund #7', subtitle: 'refund-approvals', url: '/x/flows/tasks/ft-1', dueAt: '2026-12-31T00:00:00.000Z', priority: null, state: 'open', source: 'flows', createdAt: '2026-12-26T10:00:00.000Z' },
      { kind: 'approval', id: 'ft-2', title: 'Approve refund #8', subtitle: 'refund-approvals', url: '/x/flows/tasks/ft-2', dueAt: null, priority: null, state: 'claimed', source: 'flows', createdAt: '2026-12-26T10:00:00.000Z' },
      { kind: 'assigned', id: 'DEMO-1', title: 'Write the welcome page', subtitle: 'DEMO-1 · Demo project', url: '/x/tasks?task=DEMO-1', dueAt: null, priority: null, state: 'To do', source: 'tasks', createdAt: '2026-12-20T10:00:00.000Z' },
    ],
  };

  it('shows the kind as "Approvals" first, with its count, the flow name, the due time when there is one, and a link to the flows Approvals page at that task', async () => {
    await renderPage('/', { myWork: answer });
    const heading = await screen.findByRole('heading', { name: /Approvals/ });
    expect(heading.textContent).toContain('2');
    const headings = screen.getAllByRole('heading', { name: /Approvals|Assigned to me/ }).map(h => h.textContent);
    expect(headings[0]).toMatch(/^Approvals/);
    expect(headings[1]).toMatch(/^Assigned to me/);
    const row = screen.getByText('Approve refund #7').closest('li')!;
    expect(within(row).getByText('refund-approvals')).toBeTruthy();
    expect(row.querySelector('time')).toBeTruthy();
    expect(within(row).getByRole('link').getAttribute('href')).toMatch(/\/x\/flows\/tasks\/ft-1$/);
    // no due time, no time element
    expect(screen.getByText('Approve refund #8').closest('li')!.querySelector('time')).toBeNull();
  });

  it('says in words whether the approval waits or is claimed', async () => {
    await renderPage('/', { myWork: answer });
    const rows = await screen.findAllByRole('listitem');
    expect(rows.find(r => r.textContent?.includes('#7'))!.textContent).toContain('Waiting');
    expect(rows.find(r => r.textContent?.includes('#8'))!.textContent).toContain('Claimed');
  });

  it('the tab count includes the approvals', async () => {
    await renderPage('/', { myWork: answer });
    const tab = await screen.findByRole('tab', { name: /My work/ });
    await waitFor(() => expect(tab.textContent).toContain('3'));
  });

  it('refreshes the list and the count when a flow task opens or closes, as for task events', async () => {
    const s = await renderPage('/', { myWork: answer });
    await screen.findByRole('heading', { name: /Approvals/ });
    const lists = () => s.calls.filter(c => c.path.includes('/my-work?')).length;
    const counts = () => s.calls.filter(c => c.path.endsWith('/my-work/count')).length;
    for (const type of ['flow:task-created', 'flow:task-completed', 'flow:task-cancelled', 'flow:task-expired', 'flow:task-claimed']) {
      const before = { lists: lists(), counts: counts() };
      await act(async () => { fake.emit({ type }); });
      await waitFor(() => { expect(lists(), type).toBeGreaterThan(before.lists); expect(counts(), type).toBeGreaterThan(before.counts); }, { timeout: 4000 });
    }
  }, 20000);

  it('still names a provider that did not answer, quietly', async () => {
    await renderPage('/', { myWork: { ...answer, unavailable: [{ source: 'flows' }] } });
    expect((await screen.findByRole('note')).textContent).toContain('flows');
  });
});
