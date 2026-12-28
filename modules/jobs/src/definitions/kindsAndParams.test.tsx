// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainCodeEditor, chooseOption } from '@qodalis/console-kit/testing';
import { createHarness, json, type HarnessCall } from '../testHarness';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), CodeEditor: PlainCodeEditor }));

const D = '/api/v1/qcli/jobs/definitions';
const J = '/api/v1/qcli/jobs';
let server: ReturnType<typeof createHarness> | undefined;

beforeEach(() => localStorage.clear());
afterEach(() => {
  server?.close();
  server = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const kind = (type: string, title: string, props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  type, title, available: true, configSchema: { type: 'object', properties: props }, ...extra,
});
const KINDS = [
  kind('command', 'Command', { commands: { type: 'array', items: { type: 'string' }, title: 'Commands' } }),
  kind('http', 'HTTP request', { url: { type: 'string', title: 'URL' } }),
  kind('flow', 'Flow', {}),
  kind('action.notify', 'Notify', { severity: { type: 'string', enum: ['info', 'warning', 'error'], default: 'info', title: 'Severity' }, title: { type: 'string', title: 'Title' }, message: { type: 'string', title: 'Message' } }, { group: 'action' }),
  kind('action.publishEvent', 'Publish an event', { event: { type: 'string', format: 'event-type', title: 'Event' } }, { group: 'action' }),
  kind('jobs.trigger', 'Trigger a job', { job: { type: 'string', format: 'job', title: 'Job' } }, { group: 'jobs' }),
  kind('messaging.send', 'Send a message', { to: { type: 'string', title: 'To' } }, { group: 'messaging', available: false, reason: 'The messaging plugin is not installed' }),
  kind('custom.create_ticket', 'Create a ticket', { subject: { type: 'string', title: 'Subject' } }, { group: 'Help desk' }),
  kind('demo.roll_dice', 'Roll the dice', { sides: { type: 'integer', title: 'How many sides' } }, { group: 'demo' }),
];
const stored = (def: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: `def:${def.name}`, name: def.name, origin: 'ui', kind: (def.run as { type: string }).type, enabled: true, revision: 2, definition: def, ...extra });

function open(path: string, routes: Record<string, unknown> = {}, { permissions }: { permissions?: string[] } = {}) {
  server = createHarness({
    [`${D}/schema`]: { type: 'object', kinds: KINDS },
    '/api/v1/qcli/flows': { items: [], total: 0 },
    '/api/v1/qcli/flows/steps': [],
    ...routes,
  }, { permissions });
  return server.open(path);
}
/** What the detail page the editor opens after a create asks for. */
const afterCreate = (name: string) => ({
  [`${J}/def%3A${name}`]: { id: `def:${name}`, name, description: '', group: '', status: 'active', schedule: null, interval: null, enabled: true, lastRunAt: null, nextRunAt: null, lastRunDuration: null, overlapPolicy: 'skip', timeout: null, maxRetries: 0, origin: 'ui', kind: 'command' },
  [`${J}/def%3A${name}/history`]: { items: [], total: 0, limit: 20, offset: 0 },
  [`${D}/${name}/versions`]: { items: [], total: 0 },
});
const created = () => server!.calls.filter((c: HarnessCall) => c.method === 'POST' && c.path === D);
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('any action as the job’s kind', () => {
  it('groups the kinds (Built in first, then the step groups), greys an unavailable one with its reason, and is searchable', async () => {
    await open('/new');
    const trigger = await screen.findByRole('combobox', { name: 'What it does' });
    fireEvent.click(trigger);
    const list = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    const headers = Array.from(list.querySelectorAll('div.sticky')).map(h => h.textContent);
    expect(headers).toEqual(['Built in', 'Demo', 'Help desk', 'Jobs', 'Messaging']);
    const options = within(list).getAllByRole('option').map(o => o.textContent ?? '');
    expect(options.slice(0, 5).map(o => o.replace(/\s.*$/, ''))).toEqual(['Command', 'HTTP', 'Flow', 'Notify', 'Publish']);
    const messaging = within(list).getByRole('option', { name: /Send a message/ });
    expect(messaging.getAttribute('aria-disabled')).toBe('true');
    expect(messaging.textContent).toContain('not available');
    expect(messaging.textContent).toContain('The messaging plugin is not installed');
    // nine kinds: a search field
    expect(within(list.closest('[role="presentation"], div') as HTMLElement).queryByPlaceholderText('Search…') ?? document.querySelector('input[placeholder="Search…"]')).toBeTruthy();
  });

  it('Notify uses the Console\u2019s texts and is saved under run.with; a job picker and a custom action work the same way', async () => {
    await open('/new', { [`POST ${D}`]: (c: HarnessCall) => stored(c.body.definition), ...afterCreate('tell') });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'tell' } });
    await chooseOption('What it does', 'Notify');
    const what = screen.getByRole('region', { name: 'What it does' });
    expect(within(what).getByLabelText(/^Severity/)).toBeTruthy();
    fireEvent.change(within(what).getByLabelText(/^Title/), { target: { value: 'Hi' } });
    fireEvent.change(within(what).getByLabelText(/^Message/), { target: { value: 'There' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].body.definition.run).toEqual({ type: 'action.notify', with: { title: 'Hi', message: 'There' } });
  });

  it('a step whose setting has the format job picks the server\u2019s job, and its id is saved', async () => {
    await open('/new', {
      [`POST ${D}`]: (c: HarnessCall) => stored(c.body.definition),
      [J]: { items: [{ id: 'def:prune', name: 'prune', title: 'Prune old runs' }, { id: 'def:backup', name: 'backup' }], total: 2 },
      ...afterCreate('chain'),
    });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'chain' } });
    await chooseOption('What it does', 'Trigger a job');
    await chooseOption(/^Job/, /Prune old runs/);
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].body.definition.run).toEqual({ type: 'jobs.trigger', with: { job: 'def:prune' } });
  });

  it('a saved job whose kind the server no longer offers opens with a notice, not a broken form', async () => {
    await open(`/${encodeURIComponent('def:old')}/edit`, {
      [`${D}/old`]: stored({ name: 'old', run: { type: 'gone.thing', with: { x: 1 } } }),
    });
    expect(await screen.findByText(/runs “gone\.thing”, which this server does not offer/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'What it does' }).querySelector('input')).toBeNull();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'x' } });
    expect(save().disabled).toBe(true);
  });
});

describe('what the flows registry adds to the server\u2019s kinds', () => {
  it('takes the group and the required permissions of a step from the registry, and adds the permissions when the kind is chosen', async () => {
    await open('/new', {
      [`${D}/schema`]: { type: 'object', kinds: [KINDS[0], kind('jobs.trigger', 'Trigger a job', { job: { type: 'string', title: 'Job' } })] },
      '/api/v1/qcli/flows/steps': [{ type: 'jobs.trigger', title: 'Trigger a job', group: 'Jobs', ports: ['out'], configSchema: {}, available: true, requiredPermissions: ['jobs:manage'] }],
      '/api/v1/qcli/flows': { items: [{ name: 'f' }], total: 1 },
      [`POST ${D}`]: (c: HarnessCall) => stored(c.body.definition),
      ...afterCreate('chain2'),
    });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'chain2' } });
    const trigger = screen.getByRole('combobox', { name: 'What it does' });
    fireEvent.click(trigger);
    expect(Array.from(document.getElementById(trigger.getAttribute('aria-controls')!)!.querySelectorAll('div.sticky')).map(h => h.textContent)).toEqual(['Built in', 'Jobs']);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    await chooseOption('What it does', 'Trigger a job');
    fireEvent.change(await screen.findByLabelText(/^Job/), { target: { value: 'def:x' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].body.definition.permissions).toEqual(['jobs:manage']);
  });
});

describe('parameters', () => {
  it('a Parameters section; the Variables menu of the job\u2019s texts lists params, job.name and job.id; saved as params', async () => {
    await open('/new', { [`POST ${D}`]: (c: HarnessCall) => stored(c.body.definition) });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'greet' } });
    await chooseOption('What it does', 'HTTP request');
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));
    fireEvent.change(screen.getByLabelText('Name', { selector: '[id$="-0-name"]' }), { target: { value: 'who' } });
    const what = screen.getByRole('region', { name: 'What it does' });
    fireEvent.click(within(what).getAllByRole('button', { name: /Variables/ })[0]);
    expect(await screen.findByRole('menuitem', { name: /params\.who/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /job\.name/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /job\.id/ }));
    expect((within(what).getByLabelText(/^URL/) as HTMLInputElement).value).toBe('{{ job.id }}');
    fireEvent.change(within(what).getByLabelText(/^URL/), { target: { value: 'https://x.test/{{ params.who }}' } });
    await waitFor(() => expect(save().disabled).toBe(true)); // http needs http:request
  });

  it('a required parameter needs a default when the job starts by itself', async () => {
    await open('/new', { [`POST ${D}`]: (c: HarnessCall) => stored(c.body.definition), ...afterCreate('nightly') });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'nightly' } });
    // The editor's own on/off values are switches
    expect(screen.getByRole('switch', { name: 'Enabled' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Notify when a run fails' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add commands' }));
    fireEvent.change(screen.getByLabelText('commands 1'), { target: { value: 'echo {{ params.who }}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter' }));
    fireEvent.change(screen.getByLabelText('Name', { selector: '[id$="-0-name"]' }), { target: { value: 'who' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }));
    await waitFor(() => expect(save().disabled).toBe(false)); // by hand: fine
    await chooseOption('When it runs', 'Every so often');
    fireEvent.change(screen.getByLabelText('Every'), { target: { value: '30s' } });
    expect(await screen.findByText('A job that starts by itself needs a default for every required parameter')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Default', { selector: '[id$="-0-default"]' }), { target: { value: 'world' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].body.definition.params).toEqual([{ name: 'who', type: 'string', required: true, default: 'world' }]);
  });

  it('Test run asks for the parameters and sends them', async () => {
    const def = { name: 'greet', run: { type: 'command', commands: ['echo {{ params.who }}'] }, params: [{ name: 'who', title: 'Who', type: 'string', required: true }, { name: 'times', type: 'number', default: 2 }] };
    await open(`/${encodeURIComponent('def:greet')}/edit`, {
      [`${D}/greet`]: stored(def),
      [`POST ${D}/greet/test`]: { status: 'completed', duration: 5, logs: [] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Test run' }));
    const run = (await screen.findByRole('button', { name: 'Run now' })) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Who/), { target: { value: 'Ann' } });
    await waitFor(() => expect(run.disabled).toBe(false));
    await act(async () => fireEvent.click(run));
    await waitFor(() => expect(server!.calls.filter(c => c.path === `${D}/greet/test`)).toHaveLength(1));
    expect(server!.calls.find(c => c.path === `${D}/greet/test`)!.body).toEqual({ params: { who: 'Ann', times: 2 } });
  });
});

describe('starting a job that has parameters', () => {
  const job = (extra: Record<string, unknown>) => ({
    id: 'greet', name: 'greet', description: '', group: '', status: 'active', schedule: null, interval: null, enabled: true, lastRunAt: null,
    nextRunAt: null, lastRunDuration: null, overlapPolicy: 'skip', timeout: null, maxRetries: 0, ...extra,
  });
  const params = [{ name: 'who', title: 'Who', type: 'string', required: true }];

  it('the Trigger button opens the form and sends { params }; a job without parameters still starts at once', async () => {
    await open('/greet', {
      [`${J}/greet`]: job({ params }),
      [`${J}/greet/history`]: { items: [], total: 0, limit: 20, offset: 0 },
      [`POST ${J}/greet/trigger`]: {},
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Trigger' }));
    const go = (await screen.findByRole('button', { name: 'Start' })) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(server!.calls.some(c => c.path === `${J}/greet/trigger`)).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Who/), { target: { value: 'Ann' } });
    await waitFor(() => expect(go.disabled).toBe(false));
    await act(async () => fireEvent.click(go));
    await waitFor(() => expect(server!.calls.filter(c => c.path === `${J}/greet/trigger`)).toHaveLength(1));
    expect(server!.calls.find(c => c.path === `${J}/greet/trigger`)!.body).toEqual({ params: { who: 'Ann' } });
  });

  it('without parameters Trigger starts at once, with no body', async () => {
    await open('/plain', {
      [`${J}/plain`]: job({ id: 'plain', name: 'plain' }),
      [`${J}/plain/history`]: { items: [], total: 0, limit: 20, offset: 0 },
      [`POST ${J}/plain/trigger`]: {},
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Trigger' }));
    await waitFor(() => expect(server!.calls.filter(c => c.path === `${J}/plain/trigger`)).toHaveLength(1));
    expect(server!.calls.find(c => c.path === `${J}/plain/trigger`)!.body).toBeUndefined();
    void json;
  });
});

describe('choices from the server', () => {
  const WITH_CHOICES = [
    ...KINDS.slice(0, 2),
    kind('databases.query', 'Query a database', { connection: { type: 'string', title: 'Connection', choices: { provider: 'connections', params: { kind: 'sql' } } }, sql: { type: 'string', title: 'SQL' } }, { group: 'Databases', secrets: true }),
    kind('tasks.create', 'Create a task', { project: { type: 'string', title: 'Project', choices: { provider: 'tasks.projects' } }, status: { type: 'string', title: 'Status', choices: { provider: 'tasks.statuses', paramsFrom: { project: 'project' } } } }, { group: 'Tasks' }),
  ];
  const choices = (path: string, items: { value: string; label?: string }[]) => ({ [`/api/v1/qcli/choices/${path}`]: { items, total: items.length } });

  it('a step form shows a select for a setting with choices (the jobs editor has no loaders of its own), fed with the provider and its params', async () => {
    await open('/new', {
      [`${D}/schema`]: { type: 'object', kinds: WITH_CHOICES },
      ...choices('connections', [{ value: 'main', label: 'Main (postgres)' }]),
      ...choices('tasks.projects', [{ value: 'RB', label: 'RateBell' }]),
      ...choices('tasks.statuses', [{ value: 'Todo' }]),
    });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'q' } });
    await chooseOption('What it does', 'Query a database');
    expect(await screen.findByRole('combobox', { name: /^Connection/ })).toBeTruthy();
    expect(server!.calls.some(c => c.path === '/api/v1/qcli/choices/connections' && c.query.get('kind') === 'sql')).toBe(true);
    await chooseOption(/^Connection/, 'Main (postgres)');
    await chooseOption('What it does', 'Create a task');
    await chooseOption(/^Project/, 'RateBell');
    await waitFor(() => expect(server!.calls.some(c => c.path === '/api/v1/qcli/choices/tasks.statuses' && c.query.get('project') === 'RB')).toBe(true));
  });

  it('a kind whose catalog entry allows secrets lists the saved secrets in the variables menu', async () => {
    await open('/new', { [`${D}/schema`]: { type: 'object', kinds: WITH_CHOICES }, ...choices('secrets', [{ value: 'db_password' }]), ...choices('connections', []) });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'q' } });
    await chooseOption('What it does', 'Query a database');
    const what = screen.getByRole('region', { name: 'What it does' });
    await waitFor(() => expect(server!.calls.some(c => c.path === '/api/v1/qcli/choices/secrets')).toBe(true));
    fireEvent.click(within(what).getAllByRole('button', { name: /Variables/ }).at(-1)!);
    fireEvent.click(await screen.findByRole('menuitem', { name: /db_password/ }));
    expect((within(what).getByLabelText(/^SQL/) as HTMLInputElement).value).toBe('{{ secrets.db_password }}');
  });

  it('without choices in the schemas and without either route a setting stays a text field', async () => {
    await open('/new', { [`${D}/schema`]: { type: 'object', kinds: KINDS.slice(0, 2) } });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'q' } });
    await chooseOption('What it does', 'HTTP request');
    expect((await screen.findByLabelText(/^URL/)).tagName).toBe('INPUT');
  });

  it('"on an event" is an event-type select (event-types provider), and typed text is accepted', async () => {
    await open('/new', { '/api/v1/qcli/flows': { items: [{ name: 'f' }], total: 1 }, ...choices('event-types', [{ value: 'store:order.created' }, { value: 'job:*' }]) });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'q' } });
    await chooseOption('When it runs', 'On an event');
    await chooseOption('Event', 'store:order.created');
    expect(await screen.findByRole('combobox', { name: 'Event' })).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: 'Event' }));
    await act(async () => {});
    fireEvent.change(screen.getByRole('combobox', { name: /Search/ }), { target: { value: 'custom:thing.done' } });
    fireEvent.click(screen.getByRole('option', { name: /Add/ }));
    await act(async () => {});
    expect(screen.getByRole('combobox', { name: 'Event' }).textContent).toContain('custom:thing.done');
  });
});
