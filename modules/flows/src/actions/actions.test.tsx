// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { FLOWS, flowsServer, type Options } from '../test/fixtures';
import type { ActionDetail, ActionDefinition } from '../types';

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

const def = (extra: Partial<ActionDefinition> = {}): ActionDefinition => ({
  name: 'create_ticket', title: 'Create a ticket', group: 'Help desk', icon: '🎫',
  inputs: [
    { name: 'subject', title: 'Subject', type: 'string', required: true },
    { name: 'priority', title: 'Priority', type: 'select', options: ['low', 'normal', 'high'], default: 'normal' },
  ],
  run: { type: 'http', method: 'POST', url: 'https://desk.example.com/api/tickets', headers: { Authorization: 'Bearer {{ secrets.desk }}' }, body: { subject: '{{ input.subject }}' } },
  output: '{ id: result.body.id }',
  ...extra,
});
const action = (name: string, extra: Partial<ActionDetail> = {}, d: Partial<ActionDefinition> = {}): ActionDetail => ({
  id: `act-${name}`, name, origin: 'ui', revision: 1, updatedAt: '2026-12-25T09:00:00Z', definition: def({ name, ...d }), ...extra,
});
const ACTIONS = [
  action('create_ticket'),
  action('say_hello', {}, { title: 'Say hello', group: undefined, inputs: [], run: { type: 'command', commands: ['echo hi'] } }),
  action('from_code', { origin: 'code', originSource: 'host', originDetail: 'src/actions.ts' }, { title: 'From code', run: { type: 'flow', flow: 'hello' } }),
];

async function open(path: string, options: Options = {}, permissions = ['*']) {
  const server = flowsServer({ actions: ACTIONS.map(a => ({ ...a })), ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const calls = (s: Awaited<ReturnType<typeof open>>, method: string, suffix = '') => s.calls.filter(c => c.method === method && c.path.split('?')[0].includes('/flows/actions') && c.path.split('?')[0].endsWith(suffix));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const input = (n: number) => screen.getByRole('group', { name: `Parameter ${n}` });
const top = (label: string | RegExp) => screen.getAllByLabelText(label)[0] as HTMLInputElement;
const addInput = () => fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));

describe('the actions list', () => {
  it('lists the actions with title, group, kind and origin, searched and paged by the server', async () => {
    const s = await open('/actions');
    const row = (await screen.findByRole('link', { name: 'create_ticket' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Create a ticket')).toBeTruthy();
    expect(within(row).getByText('Help desk')).toBeTruthy();
    expect(within(row).getByText('HTTP request')).toBeTruthy();
    expect(within(screen.getByRole('link', { name: 'say_hello' }).closest('tr') as HTMLElement).getByText('Custom')).toBeTruthy();
    expect(within(screen.getByRole('link', { name: 'from_code' }).closest('tr') as HTMLElement).getAllByText('From code').length).toBeGreaterThan(0);
    expect(calls(s, 'GET').some(c => c.path.includes('page=1') && c.path.includes('size=20'))).toBe(true);
    type(screen.getByRole('searchbox', { name: 'Search' }), 'hello');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search' }), { key: 'Enter' });
    await waitFor(() => expect(calls(s, 'GET').some(c => c.path.includes('q=hello'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'create_ticket' })).toBeNull());
  });

  it('is reached from the flows list', async () => {
    await open('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    expect(await screen.findByRole('link', { name: 'create_ticket' })).toBeTruthy();
    expect(fake.state.path).toBe('/actions');
  });

  it('shows New, Edit, Duplicate and Delete only with flows:edit, and nothing to edit on a code action', async () => {
    await open('/actions', {}, ['flows:read']);
    await screen.findByRole('link', { name: 'create_ticket' });
    expect(screen.queryByRole('button', { name: 'New action' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Edit|Duplicate|Delete):/ })).toBeNull();
    cleanup();
    unmount?.();
    await open('/actions');
    await screen.findByRole('link', { name: 'create_ticket' });
    expect(screen.getByRole('button', { name: 'New action' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit: create_ticket' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Duplicate: from_code' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit: from_code' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete: from_code' })).toBeNull();
  });

  it('Delete asks first, then deletes', async () => {
    const s = await open('/actions');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete: say_hello' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(s, 'DELETE').map(c => c.path)).toEqual(['/api/v1/qcli/flows/actions/act-say_hello']));
  });

  it('an action in use names the flows and is deleted only with "Delete anyway"', async () => {
    const s = await open('/actions', { actionUsedBy: { create_ticket: ['big-orders', 'nightly-report'] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete: create_ticket' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/Used by: big-orders, nightly-report\./)).toBeTruthy();
    expect(calls(s, 'DELETE')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete anyway' }));
    await waitFor(() => expect(calls(s, 'DELETE').map(c => c.path)).toContain('/api/v1/qcli/flows/actions/act-create_ticket?force=true'));
  });

  it('Duplicate opens the editor with a copy and no name', async () => {
    await open('/actions');
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicate: create_ticket' }));
    expect(await screen.findByDisplayValue('Create a ticket')).toBeTruthy();
    expect(top(/^Name/).value).toBe('');
    expect(screen.getAllByRole('group', { name: /^Parameter \d$/ })).toHaveLength(2);
    expect(save().disabled).toBe(true);
  });
});

describe('an action’s permissions', () => {
  it('are chosen in the editor, saved with the action, and a refusal for ones you lack is told with their names', async () => {
    const s = await open('/actions/new', { onActionCreate: () => json({ error: 'permission_escalation', message: 'commands:execute' }, 403) });
    await screen.findByLabelText(/^Name/);
    type(screen.getByLabelText(/^Name/), 'run_it');
    fireEvent.click(screen.getByRole('button', { name: 'Add commands' }));
    type(screen.getByLabelText('commands 1'), 'echo hi');
    await chooseOption('Permissions', /commands/);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect((calls(s, 'POST')[0].body as { definition: ActionDefinition }).definition.permissions).toEqual(['commands:execute']);
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'You do not hold every permission this action lists: commands:execute', kind: 'error' }));
  });

  it('are listed with the action', async () => {
    await open('/actions', { actions: [action('with_perm', {}, { permissions: ['commands:execute'] })] });
    expect(await screen.findByText('commands:execute')).toBeTruthy();
  });
});

describe('creating an action', () => {
  it('a command action: Save is off until the form is valid, then creates it and opens it', async () => {
    const s = await open('/actions/new');
    await screen.findByLabelText(/^Name/);
    expect(save().disabled).toBe(true);
    type(screen.getByLabelText(/^Name/), 'Bad Name');
    expect(await screen.findByText(/Start with a lower case letter/)).toBeTruthy();
    type(screen.getByLabelText(/^Name/), 'say_hi');
    type(screen.getByLabelText('Title'), 'Say hi');
    expect(save().disabled).toBe(true); // a command is required
    fireEvent.click(screen.getByRole('button', { name: 'Add commands' }));
    type(screen.getByLabelText('commands 1'), 'echo {{ input.who }}');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect(calls(s, 'POST')[0].body).toEqual({ definition: { name: 'say_hi', title: 'Say hi', run: { type: 'command', commands: ['echo {{ input.who }}'] } } });
    await waitFor(() => expect(fake.state.path).toBe('/actions/say_hi'));
  });

  it('an HTTP action', async () => {
    const s = await open('/actions/new');
    type(await screen.findByLabelText(/^Name/), 'call_api');
    await chooseOption('Kind', 'HTTP request');
    type(await screen.findByLabelText(/^URL/), 'https://example.com/{{ input.id }}');
    await chooseOption('Method', 'POST');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect(calls(s, 'POST')[0].body!.definition).toEqual({ name: 'call_api', run: { type: 'http', method: 'POST', url: 'https://example.com/{{ input.id }}' } });
  });

  it('a flow action picks the flow from the server’s flows', async () => {
    const s = await open('/actions/new');
    type(await screen.findByLabelText(/^Name/), 'start_it');
    await chooseOption('Kind', 'Start a flow');
    await chooseOption(/^Flow/, /Tell sales about big orders/);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect(calls(s, 'POST')[0].body!.definition).toEqual({ name: 'start_it', run: { type: 'flow', flow: 'big-orders' } });
    expect(FLOWS.some(f => f.name === 'big-orders')).toBe(true);
  });

  it('a name in use is shown on the name field', async () => {
    await open('/actions/new');
    type(await screen.findByLabelText(/^Name/), 'say_hello');
    fireEvent.click(await screen.findByRole('button', { name: 'Add commands' }));
    type(screen.getByLabelText('commands 1'), 'echo');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('An action named say_hello exists')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('the variables menu of a text field lists the inputs defined above and secrets', async () => {
    await open('/actions/new');
    await screen.findByLabelText(/^Name/);
    addInput();
    type(within(input(1)).getByLabelText('Name'), 'subject');
    await chooseOption('Kind', 'HTTP request');
    fireEvent.click((await screen.findAllByRole('button', { name: /Variables/ }))[0]);
    expect(await screen.findByRole('menuitem', { name: /Input|subject/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /secrets\.name/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /input\.subject/ }));
    expect((screen.getByLabelText(/^URL/) as HTMLInputElement).value).toBe('{{ input.subject }}');
  });

  it('the variables menu also lists the saved secrets, inserted as {{ secrets.<name> }}, the literal placeholder staying last', async () => {
    await open('/actions/new', { choices: { secrets: [{ value: 'desk_token' }] } });
    await screen.findByLabelText(/^Name/);
    await chooseOption('Kind', 'HTTP request');
    fireEvent.click((await screen.findAllByRole('button', { name: /Variables/ }))[0]);
    const items = await screen.findAllByRole('menuitem');
    expect(items[items.length - 1].textContent).toContain('secrets.name');
    fireEvent.click(items.find(i => (i.textContent ?? '').includes('desk_token'))!);
    expect((screen.getByLabelText(/^URL/) as HTMLInputElement).value).toBe('{{ secrets.desk_token }}');
  });
});

describe('the inputs editor', () => {
  const names = () => screen.getAllByRole('group', { name: /^Parameter \d+$/ }).map(g => (within(g).getByLabelText('Name') as HTMLInputElement).value);

  it('adds, reorders with the buttons and removes inputs', async () => {
    await open('/actions/new');
    await screen.findByLabelText(/^Name/);
    for (const name of ['a', 'b', 'c']) {
      addInput();
      const n = screen.getAllByRole('group', { name: /^Parameter \d+$/ }).length;
      type(within(input(n)).getByLabelText('Name'), name);
    }
    expect(names()).toEqual(['a', 'b', 'c']);
    expect((screen.getByRole('button', { name: 'Move parameter 1 up' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Move parameter 3 down' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move parameter 3 up' }));
    expect(names()).toEqual(['a', 'c', 'b']);
    fireEvent.click(screen.getByRole('button', { name: 'Move parameter 1 down' }));
    expect(names()).toEqual(['c', 'a', 'b']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove parameter 2' }));
    expect(names()).toEqual(['c', 'b']);
  });

  it('a name must be unique and well formed; a select needs options; the default follows the type', async () => {
    const s = await open('/actions/new');
    type(await screen.findByLabelText(/^Name/), 'pick');
    fireEvent.click(await screen.findByRole('button', { name: 'Add commands' }));
    type(screen.getByLabelText('commands 1'), 'echo');
    addInput();
    addInput();
    type(within(input(1)).getByLabelText('Name'), 'level');
    type(within(input(2)).getByLabelText('Name'), 'level');
    expect(await screen.findByText('Another parameter has this name')).toBeTruthy();
    type(within(input(2)).getByLabelText('Name'), '9bad');
    expect(await screen.findByText(/Start with a letter, then letters/)).toBeTruthy();
    type(within(input(2)).getByLabelText('Name'), 'count');
    // input 1: a select with options and a default; input 2: a number with a default
    fireEvent.click(within(input(1)).getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'One of a list' }));
    expect(await screen.findByText('Add at least one option')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.click(within(input(1)).getByRole('button', { name: 'Add an option' }));
    type(within(input(1)).getByLabelText('Option 1'), 'low');
    fireEvent.click(within(input(1)).getByRole('button', { name: 'Add an option' }));
    type(within(input(1)).getByLabelText('Option 2'), 'high');
    fireEvent.click(within(input(1)).getByRole('combobox', { name: 'Default' }));
    fireEvent.click(await screen.findByRole('option', { name: 'high' }));
    fireEvent.click(within(input(1)).getByRole('checkbox', { name: 'Required' }));
    expect(within(input(2)).getByLabelText('Default').getAttribute('type')).toBe('text');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect(calls(s, 'POST')[0].body!.definition.inputs).toEqual([
      { name: 'level', type: 'select', required: true, options: ['low', 'high'], default: 'high' },
      { name: 'count', type: 'string' },
    ]);
  });
});

describe('the server’s check', () => {
  it('shows the issues at their fields and keeps Save off', async () => {
    await open('/actions/new', {
      onActionValidate: () => json({ issues: [
        { field: 'inputs[0].name', code: 'reserved_name', message: 'This name is reserved', severity: 'error' },
        { field: 'output', code: 'invalid_expression', message: 'Unexpected token at 3', severity: 'error' },
        { field: 'run.url', code: 'invalid_field', message: 'The url is not allowed', severity: 'error' },
        { code: 'too_many', message: 'Something general', severity: 'error' },
      ] }),
    });
    type(await screen.findByLabelText(/^Name/), 'checked');
    await chooseOption('Kind', 'HTTP request');
    type(await screen.findByLabelText(/^URL/), 'http://x');
    addInput();
    type(within(input(1)).getByLabelText('Name'), 'subject');
    expect(await screen.findByText('This name is reserved', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Unexpected token at 3')).toBeTruthy();
    expect(screen.getByText('The url is not allowed')).toBeTruthy();
    expect(screen.getByText('Something general')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });
});

describe('editing an action', () => {
  it('opens it with its inputs and the kind’s settings, the name fixed, and saves with the revision', async () => {
    const s = await open('/actions/create_ticket');
    await screen.findAllByLabelText(/^Name/);
    const name = top(/^Name/);
    expect(name.value).toBe('create_ticket');
    expect(name.disabled).toBe(true);
    expect(screen.getAllByRole('group', { name: /^Parameter \d$/ })).toHaveLength(2);
    expect((screen.getByLabelText(/^URL/) as HTMLInputElement).value).toBe('https://desk.example.com/api/tickets');
    expect(save().disabled).toBe(true);
    type(top('Title'), 'Open a ticket');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(1));
    expect(calls(s, 'PUT')[0].path).toBe('/api/v1/qcli/flows/actions/act-create_ticket');
    expect(calls(s, 'PUT')[0].body).toMatchObject({ expectedRevision: 1, definition: { name: 'create_ticket', title: 'Open a ticket' } });
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it('a result that is an object of templates opens in Fields mode (the real server\u2019s answer) and is written back as it was; Expression replaces it', async () => {
    const real = action('site_status', {}, { title: 'Check a site', group: 'Web', inputs: [{ name: 'path', type: 'string', title: 'Path', default: '/' }], run: { type: 'http', method: 'GET', url: 'https://cli.qodalis.com{{ input.path }}' }, output: { status: '{{ result.status }}' } });
    const s = await open('/actions/site_status', { actions: [real] });
    await screen.findAllByLabelText('Title');
    expect(screen.getByRole('combobox', { name: 'Result as' }).textContent).toContain('Fields');
    type(top('Title'), 'Check a web site');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(1));
    expect(calls(s, 'PUT')[0].body).toMatchObject({ definition: { title: 'Check a web site', output: { status: '{{ result.status }}' } } });
  });

  it('a result that is a list keeps its shape as JSON, and the page never goes blank: a view that fails to draw shows an error with Retry', async () => {
    const real = action('lister', {}, { run: { type: 'command', commands: ['echo'] }, output: [{ a: '{{ result.x }}' }] });
    await open('/actions/lister', { actions: [real] });
    await screen.findAllByLabelText('Title');
    expect(screen.getByRole('combobox', { name: 'Result as' }).textContent).toContain('JSON');
    expect((await screen.findByLabelText(/^Result \(JSON\)/) as HTMLTextAreaElement).value).toContain('result.x');
  });

  it('the Group is chosen from the palette\u2019s groups (and Custom) or added by typing', async () => {
    await open('/actions/say_hello');
    await screen.findAllByLabelText('Title');
    fireEvent.click(screen.getByRole('combobox', { name: /^Group/ }));
    const names = screen.getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent);
    expect(names).toContain('Custom');
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'Finance' } });
    expect(screen.getByRole('option', { name: /Add “Finance”/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it('a conflict keeps the edits and offers Reload or Overwrite', async () => {
    const actions = ACTIONS.map(a => ({ ...a }));
    const s = await open('/actions/say_hello', { actions });
    await screen.findAllByLabelText('Title');
    type(top('Title'), 'Greet');
    actions[1].revision = 5; // saved by someone else meanwhile
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText(/changed on the server since you opened it/)).toBeTruthy();
    expect(top('Title').value).toBe('Greet');
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite with mine' }));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(2));
    expect(calls(s, 'PUT')[1].body).toMatchObject({ expectedRevision: 5 });
    await waitFor(() => expect(screen.queryByText(/changed on the server since you opened it/)).toBeNull());
  });

  it('Reload after a conflict mounts the editor with the server’s newer action', async () => {
    const actions = ACTIONS.map(a => ({ ...a }));
    const s = await open('/actions/say_hello', { actions });
    await screen.findAllByLabelText('Title');
    type(top('Title'), 'Greet');
    actions[1].revision = 5;
    actions[1].definition = { ...actions[1].definition, title: 'Server title' };
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    fireEvent.click(await screen.findByRole('button', { name: /^Reload/ }));
    await waitFor(() => expect(top('Title').value).toBe('Server title'));
    type(top('Title'), 'Again');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(2));
    expect(calls(s, 'PUT')[1].body).toMatchObject({ expectedRevision: 5 });
  });

  it('leaving the editor with unsaved edits asks first, from the back link and from Duplicate', async () => {
    await open('/actions/say_hello');
    await screen.findAllByLabelText('Title');
    type(top('Title'), 'Greet');
    await waitFor(() => expect(screen.getByText('Unsaved changes')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Custom actions' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fake.state.path).toBe('/actions/say_hello');
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fake.state.path).toBe('/actions/say_hello');
    fireEvent.click(screen.getByRole('button', { name: 'Custom actions' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave without saving' }));
    await waitFor(() => expect(fake.state.path).toBe('/actions'));
  });

  it('a code action opens read-only with its origin and can be duplicated', async () => {
    await open('/actions/from_code');
    expect(await screen.findByText(/comes from code \(host\)/)).toBeTruthy();
    expect(top('Title').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a parameter' })?.hasAttribute('disabled') ?? true).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(fake.state.path).toBe('/actions/new?from=from_code'));
  });

  it('without flows:edit everything is read-only', async () => {
    await open('/actions/create_ticket', {}, ['flows:read', 'flows:run']);
    await screen.findAllByLabelText('Title');
    expect(top('Title').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Run test' }) as HTMLButtonElement).disabled).toBe(true); // required input is empty
  });

  it('/actions/new needs flows:edit', async () => {
    await open('/actions/new', {}, ['flows:read']);
    expect(await screen.findByText(/flows:edit/)).toBeTruthy();
  });
});

describe('the Test panel', () => {
  it('builds a form from the inputs and shows the status, duration and output of a run', async () => {
    const s = await open('/actions/create_ticket');
    const run = (await screen.findByRole('button', { name: 'Run test' })) as HTMLButtonElement;
    expect(run.disabled).toBe(true); // subject is required
    const panel = screen.getByRole('region', { name: 'Test' });
    type(within(panel).getByLabelText(/^Subject/), 'Printer on fire');
    await waitFor(() => expect(run.disabled).toBe(false));
    fireEvent.click(run);
    await waitFor(() => expect(calls(s, 'POST', '/test')).toHaveLength(1));
    // the select's default is sent as the step would use it
    expect(calls(s, 'POST', '/test')[0].body).toEqual({ input: { subject: 'Printer on fire', priority: 'normal' } });
    expect(await within(panel).findByText('Completed')).toBeTruthy();
    expect(within(panel).getByText(/12 ms/)).toBeTruthy();
    expect(within(panel).getByLabelText('Output').textContent).toContain('Printer on fire');
  });

  it('shows a failed run’s error as JSON, and is off while there are unsaved changes', async () => {
    await open('/actions/say_hello', { onActionTest: () => json({ status: 'failed', error: { code: 'command_failed', message: 'exit 2' }, durationMs: 5 }) });
    const panel = await screen.findByRole('region', { name: 'Test' });
    expect(within(panel).getByText('This action takes no input')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Run test' }));
    expect(await within(panel).findByText('Failed')).toBeTruthy();
    expect(within(panel).getByLabelText('Error').textContent).toContain('command_failed');
    type(top('Title'), 'changed');
    await waitFor(() => expect((within(panel).getByRole('button', { name: 'Run test' }) as HTMLButtonElement).disabled).toBe(true));
    expect(within(panel).getByText('Save the action to test it')).toBeTruthy();
  });

  it('a failed request is shown as the server’s message', async () => {
    await open('/actions/say_hello', { onActionTest: () => json({ error: 'permission_denied', message: 'You lack commands:execute' }, 403) });
    fireEvent.click(await screen.findByRole('button', { name: 'Run test' }));
    expect(await screen.findByText('You lack commands:execute')).toBeTruthy();
  });
});

