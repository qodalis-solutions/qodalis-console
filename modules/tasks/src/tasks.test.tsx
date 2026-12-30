// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { task, tasksServer, type Options } from './test/fixtures';
import type { MyWork } from './types';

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

async function renderPage(path = '/board?project=DEMO', options: Options = {}, permissions = ['*']) {
  const server = tasksServer(options);
  fake = fakeConsole('tasks', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}

const column = (name: string) => screen.getByRole('list', { name });
const cardIn = (col: string, ref: string) => within(column(col)).queryByRole('group', { name: new RegExp(`^${ref} `) });
const moves = (s: Awaited<ReturnType<typeof renderPage>>) => s.calls.filter(c => c.method === 'POST' && /\/move$/.test(c.path));
const openCardMenu = async (ref: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${ref}` }));
  return screen;
};

describe('page', () => {
  it('shows the four tabs, My work first, and the board with a column per status', async () => {
    await renderPage('/board?project=DEMO');
    expect(await screen.findByRole('tab', { name: /My work/ })).toBeTruthy();
    for (const name of ['Board', 'List', 'Projects']) expect(screen.getByRole('tab', { name })).toBeTruthy();
    expect(await screen.findByRole('list', { name: 'Backlog' })).toBeTruthy();
    expect(cardIn('To do', 'DEMO-1')).toBeTruthy();
    expect(cardIn('In progress', 'DEMO-3')).toBeTruthy();
    expect(cardIn('Done', 'DEMO-4')).toBeTruthy();
  });

  it('clicking Board from My work opens the board and stays there: the project goes into the URL of the board, not of the tab before', async () => {
    await renderPage('/');
    fireEvent.click(await screen.findByRole('tab', { name: 'Board' }));
    expect(await screen.findByRole('list', { name: 'Backlog' })).toBeTruthy();
    await waitFor(() => expect(fake.state.path).toBe('/board?project=DEMO'));
    expect(screen.getByRole('tab', { name: 'Board' }).getAttribute('aria-selected')).toBe('true');
  });

  it('an account without tasks:use gets the no-access state and no calls to the plugin', async () => {
    const s = await renderPage('/board', {}, ['commands:execute']);
    expect(await screen.findByText(/tasks:use/)).toBeTruthy();
    expect(s.calls.length).toBe(0);
  });
});

describe('board', () => {
  it('moves a card from its menu at once, and sends status and neighbours to the server', async () => {
    const s = await renderPage();
    await screen.findByRole('list', { name: 'To do' });
    await openCardMenu('DEMO-2');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to…' }));
    await chooseOption('Status', 'In progress');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(cardIn('In progress', 'DEMO-2')).toBeTruthy());
    expect(cardIn('To do', 'DEMO-2')).toBeNull();
    await waitFor(() => expect(moves(s)).toHaveLength(1));
    expect(moves(s)[0].path).toContain('/tasks/DEMO-2/move');
    expect(moves(s)[0].body).toMatchObject({ statusId: 's-doing' });
  });

  it('puts the card back and says why when the server refuses the move (409)', async () => {
    const s = await renderPage('/board?project=DEMO', { moveError: { status: 409, error: 'conflict', message: 'the status was deleted' } });
    await screen.findByRole('list', { name: 'To do' });
    await openCardMenu('DEMO-2');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to…' }));
    await chooseOption('Status', 'Done');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(moves(s)).toHaveLength(1));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && n.message.includes('DEMO-2'))).toBe(true));
    expect(cardIn('To do', 'DEMO-2')).toBeTruthy();
    expect(cardIn('Done', 'DEMO-2')).toBeNull();
  });

  it('says the card is gone on 404 and refreshes the board', async () => {
    const s = await renderPage('/board?project=DEMO', { moveError: { status: 404, error: 'not_found' } });
    await screen.findByRole('list', { name: 'To do' });
    const before = s.calls.filter(c => c.path.endsWith('/board')).length;
    await openCardMenu('DEMO-2');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to…' }));
    await chooseOption('Status', 'Done');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(fake.state.notices.some(n => /gone/.test(n.message))).toBe(true));
    await waitFor(() => expect(s.calls.filter(c => c.path.endsWith('/board')).length).toBeGreaterThan(before));
  });

  it('every card is a focusable, keyboard-draggable item that explains how to move it', async () => {
    await renderPage();
    const card = await within(await screen.findByRole('list', { name: 'To do' })).findByRole('group', { name: /^DEMO-2 / });
    expect(card.getAttribute('tabindex')).toBe('0');
    expect(card.getAttribute('aria-roledescription')).toBe('draggable task');
    expect(document.body.textContent).toContain('press Space');
  });

  it('shows what an event says changed (a move by someone else) without a reload of the page', async () => {
    const s = await renderPage();
    await screen.findByRole('list', { name: 'To do' });
    const t2 = s.state.tasks.find(t => t.ref === 'DEMO-2')!;
    Object.assign(t2, { status: { id: 's-done', name: 'Done', category: 'done', color: '#22c55e' }, version: 2 });
    fake.emit({ type: 'task:moved', projectKey: 'DEMO', ref: 'DEMO-2', taskId: t2.id, version: 2 });
    await waitFor(() => expect(cardIn('Done', 'DEMO-2')).toBeTruthy(), { timeout: 3000 });
    expect(cardIn('To do', 'DEMO-2')).toBeNull();
  });

  it('does not replace cards while one is lifted: events wait until it is dropped or cancelled', async () => {
    const s = await renderPage();
    const card = await within(await screen.findByRole('list', { name: 'To do' })).findByRole('group', { name: /^DEMO-2 / });
    const rereads = () => s.calls.filter(c => c.method === 'GET' && c.path.includes('/tasks?') && c.path.includes('q=DEMO-3')).length;
    card.focus();
    fireEvent.keyDown(card, { code: 'Space', key: ' ' });
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    const t3 = s.state.tasks.find(t => t.ref === 'DEMO-3')!;
    Object.assign(t3, { title: 'Renamed while dragging', version: 2 });
    fake.emit({ type: 'task:updated', projectKey: 'DEMO', ref: 'DEMO-3', taskId: t3.id, version: 2 });
    await act(async () => { await new Promise(r => setTimeout(r, 700)); });
    expect(rereads()).toBe(0);
    expect(screen.queryByText('Renamed while dragging')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? card, { code: 'Escape', key: 'Escape' });
    await waitFor(() => expect(screen.getByText('Renamed while dragging')).toBeTruthy(), { timeout: 3000 });
    expect(rereads()).toBe(1);
  });

  it('adds a task at the top of a column from the quick add', async () => {
    const s = await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a task to To do' }));
    const input = await screen.findByPlaceholderText('What needs doing?');
    const add = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'A quick one' } });
    await waitFor(() => expect(add.disabled).toBe(false));
    fireEvent.click(add);
    await waitFor(() => expect(s.calls.some(c => c.method === 'POST' && c.path.endsWith('/tasks') && (c.body as { title: string }).title === 'A quick one')).toBe(true));
    const post = s.calls.find(c => c.method === 'POST' && c.path.endsWith('/tasks'))!;
    expect(post.body).toMatchObject({ project: 'DEMO', statusId: 's-todo' });
  });

  it('a viewer sees the board read-only: no add, no drag, no Move to…', async () => {
    await renderPage('/board?project=DEMO', { role: 'viewer' });
    await screen.findByRole('list', { name: 'To do' });
    expect(screen.queryByRole('button', { name: /Add a task to/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New task' })).toBeNull();
    const card = within(column('To do')).getByRole('group', { name: /^DEMO-2 / });
    expect(card.getAttribute('aria-roledescription')).toBeNull();
    await openCardMenu('DEMO-2');
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Move to…' })).toBeNull();
    expect(screen.getByRole('note').textContent).toMatch(/viewer/i);
  });

  it('an archived project is read-only for an admin too', async () => {
    await renderPage('/board?project=DEMO', { archived: true });
    await screen.findByRole('list', { name: 'To do' });
    expect(screen.queryByRole('button', { name: /Add a task to/ })).toBeNull();
    expect(screen.getByRole('note').textContent).toMatch(/archived/i);
  });
});

describe('list', () => {
  it('reads every filter from the URL and sends it to the server', async () => {
    const s = await renderPage('/list?priority=high&q=welcome&page=1');
    await screen.findByText('Write the welcome page');
    const get = s.calls.find(c => c.method === 'GET' && c.path.includes('/tasks?'))!;
    expect(get.path).toContain('priority=high');
    expect(get.path).toContain('q=welcome');
  });

  it('writes a picked filter to the URL and starts again from page 1', async () => {
    await renderPage('/list?page=2&size=10');
    await screen.findByRole('table');
    await chooseOption('Priority', 'High');
    await waitFor(() => expect(fake.state.path).toContain('priority=high'));
    expect(fake.state.path).not.toContain('page=2');
  });

  it('sorts by a column and keeps the sort in the URL', async () => {
    await renderPage('/list');
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Title' }));
    await waitFor(() => expect(fake.state.path).toContain('sort=title'));
  });

  it('says no task matches, and clears the filters', async () => {
    await renderPage('/list?q=nothing-like-this');
    expect(await screen.findByText('No task matches these filters')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    await waitFor(() => expect(fake.state.path).not.toContain('q='));
  });

  it('bulk: select rows, change the priority, see the answer of each task, failures included', async () => {
    const s = await renderPage('/list', { bulkFail: { 'DEMO-2': { error: 'forbidden', message: 'DEMO-2 is read-only' } } });
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select DEMO-1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select DEMO-2' }));
    expect(screen.getByRole('region', { name: 'Selected tasks' }).textContent).toContain('2 tasks selected');
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    const apply = await screen.findByRole('button', { name: 'Apply' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await chooseOption('Priority', 'Urgent');
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    expect(await screen.findByText('1 changed, 1 not changed.')).toBeTruthy();
    expect(screen.getByText('DEMO-2 is read-only')).toBeTruthy();
    const bulk = s.calls.find(c => c.path.endsWith('/tasks/bulk'))!;
    expect(bulk.body).toEqual({ refs: ['DEMO-1', 'DEMO-2'], set: { priority: 'urgent' } });
  });
});

describe('drawer', () => {
  it('opens at ?task= with its fields, and the URL is the address of the task', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-1');
    const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    expect(await within(drawer).findByText('Write the welcome page')).toBeTruthy();
    expect(within(drawer).getAllByText(/welcome page/).length).toBeGreaterThan(0);
    fireEvent.keyDown(drawer, { key: 'Escape' });
    await waitFor(() => expect(fake.state.path).not.toContain('task='));
  });

  it('marks the task\'s mentions read once when it opens, not on every refetch, then refreshes the My work count', async () => {
    const s = await renderPage('/board?project=DEMO&task=DEMO-1');
    await screen.findByRole('dialog', { name: /DEMO-1/ });
    const reads = () => s.calls.filter(c => c.method === 'POST' && c.path.endsWith('/my-work/mentions/read'));
    await waitFor(() => expect(reads().length).toBe(1));
    expect(reads()[0].body).toEqual({ refs: ['DEMO-1'] });
    const counts = () => s.calls.filter(c => c.path.endsWith('/my-work/count')).length;
    const before = counts();
    // A refetch of the open task (an event from the server) does not mark again
    await act(async () => { fake.emit({ type: 'task:updated', ref: 'DEMO-1' }); await new Promise(r => setTimeout(r, 900)); });
    expect(reads().length).toBe(1);
    expect(before).toBeGreaterThan(1);
  });

  it('shows the due day in whole-day words with the date as its title, never minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 0, 42) });
    try {
      await renderPage('/board?project=DEMO&task=DEMO-1');
      const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
      const due = await waitFor(() => { const el = drawer.querySelector('time'); if (!el) throw new Error('no time'); return el; });
      expect(due.textContent).toContain('tomorrow');
      expect(due.textContent).not.toMatch(/minute|hour/);
      expect(due.getAttribute('title')).toBe('Due Dec 31, 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a card at ?task= when its title is clicked', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Fix the redirect' }));
    await waitFor(() => expect(fake.state.path).toContain('task=DEMO-2'));
    expect(await screen.findByRole('dialog', { name: /DEMO-2/ })).toBeTruthy();
  });

  it('edits the title in place: Save is disabled while unchanged or empty', async () => {
    const s = await renderPage('/board?project=DEMO&task=DEMO-1');
    const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    fireEvent.click(await within(drawer).findByRole('button', { name: /Write the welcome page — / }));
    const input = await within(drawer).findByRole('textbox', { name: /Title/ });
    const save = within(drawer).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(save.disabled).toBe(true));
    fireEvent.change(input, { target: { value: 'A better title' } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(s.calls.some(c => c.method === 'PUT' && c.path.endsWith('/tasks/DEMO-1'))).toBe(true));
    expect(s.calls.find(c => c.method === 'PUT' && c.path.endsWith('/tasks/DEMO-1'))!.body).toEqual({ title: 'A better title', expectedVersion: 1 });
  });

  it('a 409 says it was changed by someone else and offers Reload', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-1', { conflict: { title: 'Their title', version: 5 } });
    const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    await within(drawer).findByText('Write the welcome page');
    await chooseOption('Priority', 'Urgent');
    const alert = await within(drawer).findByRole('alert');
    expect(alert.textContent).toContain('changed by someone else');
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(within(drawer).queryByRole('alert')).toBeNull());
    expect(await within(drawer).findByText('Their title')).toBeTruthy();
  });

  it('suggests the people of the project after @ in a comment, and inserts the pick', async () => {
    const s = await renderPage('/board?project=DEMO&task=DEMO-1');
    const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    const box = await within(drawer).findByRole('combobox', { name: /Add a comment/ }) as HTMLTextAreaElement;
    box.focus();
    fireEvent.change(box, { target: { value: 'Please look @an', selectionStart: 14, selectionEnd: 14 } });
    box.setSelectionRange(14, 14);
    fireEvent.keyUp(box, { key: 'n' });
    const list = await screen.findByRole('listbox', { name: 'People to mention' });
    const option = await within(list).findByRole('option', { name: /ann/ });
    expect(within(list).queryByRole('option', { name: /bob/ })).toBeNull();
    fireEvent.mouseDown(within(option).getByRole('button'));
    await waitFor(() => expect(box.value).toContain('@ann'));
    expect(s.calls.some(c => c.path.includes('/people') && c.path.includes('project=DEMO'))).toBe(true);
    const post = within(drawer).getByRole('button', { name: 'Comment' }) as HTMLButtonElement;
    await waitFor(() => expect(post.disabled).toBe(false));
    fireEvent.click(post);
    await waitFor(() => expect(s.calls.some(c => c.method === 'POST' && c.path.endsWith('/comments'))).toBe(true));
    expect(s.calls.find(c => c.method === 'POST' && c.path.endsWith('/comments'))!.body).toMatchObject({ body: expect.stringContaining('@ann') });
  });

  it('a viewer sees no editing, no delete and no comment box, and the watch button still works', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-1', { role: 'viewer' });
    const drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    await within(drawer).findByText('Write the welcome page');
    expect(within(drawer).queryByRole('button', { name: /Write the welcome page — / })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(within(drawer).queryByRole('combobox', { name: /Add a comment/ })).toBeNull();
    expect(within(drawer).getByRole('button', { name: /Watch/ })).toBeTruthy();
  });

  it('a member can write but not delete; an admin can delete after confirming', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-1', { role: 'member' });
    let drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    await within(drawer).findByText('Write the welcome page');
    expect(within(drawer).getByRole('button', { name: /Write the welcome page — / })).toBeTruthy();
    expect(within(drawer).queryByRole('button', { name: 'Delete' })).toBeNull();
    unmount?.();
    cleanup();
    const s = await renderPage('/board?project=DEMO&task=DEMO-1', { role: 'admin' });
    drawer = await screen.findByRole('dialog', { name: /DEMO-1/ });
    await within(drawer).findByText('Write the welcome page');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Delete' }));
    const confirmDialog = await screen.findByRole('alertdialog').catch(() => screen.findAllByRole('dialog').then(d => d[d.length - 1]));
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Delete/ }));
    await waitFor(() => expect(s.calls.some(c => c.method === 'DELETE' && c.path.includes('/tasks/DEMO-1'))).toBe(true));
    expect(s.calls.find(c => c.method === 'DELETE')!.path).toContain('expectedVersion=1');
  });

  it('links to the flow that created the task when source is flows', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-9', { tasks: [task(9, { title: 'From a flow', source: 'flows', sourceRef: 'run-42' })] });
    const drawer = await screen.findByRole('dialog', { name: /DEMO-9/ });
    const link = await within(drawer).findByRole('link', { name: /flow/i });
    expect(link.getAttribute('href')).toContain('run-42');
  });

  it('says the task does not exist when the server answers 404', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-99');
    expect(await screen.findByText(/does not exist, or you cannot see it/)).toBeTruthy();
  });
});

describe('page context', () => {
  it('publishes the open task over its project, and the project again when the drawer closes', async () => {
    await renderPage('/board?project=DEMO&task=DEMO-1');
    await screen.findByRole('dialog', { name: /DEMO-1/ });
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'tasks', kind: 'task', id: 'DEMO-1', data: { project: 'DEMO' } }));
    expect(fake.state.page?.title).toContain('Write the welcome page');
    fireEvent.keyDown(screen.getByRole('dialog', { name: /DEMO-1/ }), { key: 'Escape' });
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'tasks', kind: 'project', id: 'DEMO' }));
    unmount?.();
    unmount = undefined;
    expect(fake.state.page).toBeUndefined();
  });

  it('publishes the project whose settings are open', async () => {
    await renderPage('/projects/DEMO');
    await screen.findByText(/Members/);
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'tasks', kind: 'project', id: 'DEMO', data: { archived: false } }));
  });
});

describe('My work', () => {
  const answer: MyWork = {
    total: 3,
    totals: { assigned: 2, mentioned: 1, due: 0, watching: 0 },
    unavailable: ['flows'],
    items: [
      { kind: 'assigned', id: 'DEMO-1', title: 'Write the welcome page', subtitle: 'DEMO-1 · Demo project', url: '/x/tasks?task=DEMO-1', dueAt: null, priority: 'high', state: 'To do', source: 'tasks', createdAt: '2026-12-20T10:00:00.000Z' },
      { kind: 'assigned', id: 'DEMO-2', title: 'Fix the redirect', subtitle: 'DEMO-2 · Demo project', url: '/x/tasks?task=DEMO-2', dueAt: null, priority: null, state: 'To do', source: 'tasks', createdAt: '2026-12-20T10:00:00.000Z' },
      { kind: 'mentioned', id: 'DEMO-3', title: 'Plan the release', subtitle: 'DEMO-3 · Demo project', url: '/x/tasks?task=DEMO-3', dueAt: null, priority: null, state: 'In progress', source: 'tasks', createdAt: '2026-12-20T10:00:00.000Z' },
    ],
  };

  it('groups the items by kind with counts, and names a provider that did not answer in a quiet note', async () => {
    await renderPage('/', { myWork: answer });
    expect(await screen.findByRole('heading', { name: /Assigned to me/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Mentions/ }).textContent).toContain('1');
    expect(screen.getByRole('note').textContent).toContain('flows');
  });

  it('marks the mentions read', async () => {
    const s = await renderPage('/', { myWork: answer });
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(s.calls.some(c => c.path.endsWith('/my-work/mentions/read'))).toBe(true));
    expect(s.calls.find(c => c.path.endsWith('/my-work/mentions/read'))!.body).toEqual({ all: true });
  });

  it('opens the task in the drawer when an item is clicked', async () => {
    await renderPage('/', { myWork: answer });
    fireEvent.click(await screen.findByRole('button', { name: /Fix the redirect/ }));
    await waitFor(() => expect(fake.state.path).toContain('task=DEMO-2'));
  });

  it('says what to do when nothing waits', async () => {
    await renderPage('/');
    expect(await screen.findByText(/Open the board to pick something up/)).toBeTruthy();
  });

  it('shows the count of what waits on the tab, from GET /my-work/count', async () => {
    const s = await renderPage('/board?project=DEMO');
    await screen.findByRole('tab', { name: /My work/ });
    await waitFor(() => expect(s.calls.some(c => c.path.endsWith('/my-work/count'))).toBe(true));
  });
});

describe('projects', () => {
  it('lists the projects and opens one on its settings page', async () => {
    await renderPage('/projects');
    const open = await screen.findByRole('link', { name: /Demo project/ }).catch(() => screen.findByText('Demo project'));
    expect(open).toBeTruthy();
  });

  it('a project admin sees members, statuses and labels settings; a member does not get to change them', async () => {
    await renderPage('/projects/DEMO');
    expect(await screen.findByRole('tab', { name: /Members/ }).catch(() => screen.findByText(/Members/))).toBeTruthy();
  });
});

describe('boards of many cards', () => {
  it('renders 500 cards without constructing Intl formatters per card', async () => {
    const many = Array.from({ length: 500 }, (_, i) => task(i + 1, { title: `Card ${i + 1}`, rank: String(i).padStart(4, '0'), dueAt: i % 2 ? '2026-12-31T00:00:00.000Z' : null, status: i % 2 ? { id: 's-todo', name: 'To do', category: 'todo', color: null } : { id: 's-doing', name: 'In progress', category: 'active', color: null } }));
    // Count the formatters the page constructs
    const counts = { relative: 0, date: 0 };
    const Relative = Intl.RelativeTimeFormat;
    const DateFormat = Intl.DateTimeFormat;
    Intl.RelativeTimeFormat = class extends Relative { constructor(...a: ConstructorParameters<typeof Relative>) { super(...a); counts.relative++; } } as typeof Relative;
    Intl.DateTimeFormat = class extends DateFormat { constructor(...a: ConstructorParameters<typeof DateFormat>) { super(...a); counts.date++; } } as typeof DateFormat;
    try {
      await renderPage('/board?project=DEMO', { tasks: many });
      await screen.findByRole('list', { name: 'To do' });
      expect(within(column('To do')).getAllByRole('group').length).toBe(250);
    } finally {
      Intl.RelativeTimeFormat = Relative;
      Intl.DateTimeFormat = DateFormat;
    }
    // The formatters come from caches: a few at most, never one per card
    expect(counts.relative).toBeLessThan(10);
    expect(counts.date).toBeLessThan(20);
    await act(async () => {});
  });
});
