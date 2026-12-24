// @vitest-environment jsdom
/** Jobs made at runtime: the editor (form and code view), test run, versions and the origin of each job. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainSchemaCodeEditor, chooseOption } from '@qodalis/console-kit/testing';
import { createHarness, json, type HarnessCall } from '../testHarness';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), SchemaCodeEditor: PlainSchemaCodeEditor }));

const D = '/api/v1/qcli/jobs/definitions';
const FLOWS = '/api/v1/qcli/flows';
let server: ReturnType<typeof createHarness> | undefined;

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  server?.close();
  server = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const error = (status: number, body: Record<string, unknown>) => json(body, status);
const stored = (over: Record<string, unknown> = {}) => ({
  id: 'def:prune', name: 'prune', origin: 'ui', kind: 'command', enabled: true, revision: 3,
  definition: { name: 'prune', title: 'Prune', enabled: true, interval: '1h', permissions: ['commands:execute'], run: { type: 'command', commands: ['flows runs prune --yes'] } },
  ...over,
});
const baseJob = (over: Record<string, unknown>) => ({
  description: '', group: null, status: 'active', schedule: null, interval: 3_600_000, enabled: true, lastRunAt: null, nextRunAt: null,
  lastRunDuration: null, overlapPolicy: 'skip', timeout: null, maxRetries: 0, ...over,
});
const FLOW_LIST = { items: [{ id: 'f1', name: 'big-orders', title: 'Big orders', enabled: true }, { id: 'f2', name: 'old-flow', enabled: false }], total: 2 };

interface Setup { flows?: boolean; permissions?: string[]; routes?: Record<string, unknown> }
function open(path: string, { flows = true, permissions, routes = {} }: Setup = {}) {
  const base: Record<string, unknown> = {
    [`${D}/schema`]: { type: 'object' },
    [`${D}/yaml`]: (c: HarnessCall) => ({ yaml: `name: ${c.body.definition.name}\nrun:\n  type: ${c.body.definition.run.type}\n` }),
    [FLOWS]: flows ? FLOW_LIST : error(404, { error: 'not_found' }),
    [`${FLOWS}/steps`]: flows ? [] : error(404, { error: 'not_found' }),
    ...routes,
  };
  server = createHarness(base, { permissions });
  return server.open(path);
}
const calls = (method: string, suffix: string) => server!.calls.filter(c => c.method === method && c.path === `${D}${suffix}`);
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('jobForm in the editor', () => {
  it('Group and Tags are chosen from what the jobs have (the facets) or added by typing, and saved as the job\u2019s group and tags', async () => {
    const facets = { total: 2, byStatus: { active: 2, running: 0, paused: 0, stopped: 0, failing: 0 }, tags: [{ tag: 'nightly', count: 1 }], groups: [{ group: 'Maintenance', count: 2 }] };
    await open('/new', { routes: { '/api/v1/qcli/jobs/facets': facets, [`POST ${D}`]: (c: HarnessCall) => ({ ...stored({ name: 'tidy', id: 'def:tidy', revision: 1 }), definition: c.body.definition }),
      '/api/v1/qcli/jobs/def%3Atidy': baseJob({ id: 'def:tidy', name: 'tidy', origin: 'ui', kind: 'command' }), '/api/v1/qcli/jobs/def%3Atidy/history': { items: [], total: 0, limit: 20, offset: 0 }, [`${D}/tidy/versions`]: { items: [], total: 0 } } });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'tidy' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add commands' }));
    fireEvent.change(screen.getByLabelText('commands 1'), { target: { value: 'echo hi' } });
    await chooseOption('Group', 'Maintenance');
    await chooseOption('Tags', 'nightly');
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'cleanup' } });
    expect(screen.getByRole('option', { name: /Add “cleanup”/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => {});
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(calls('POST', '')).toHaveLength(1));
    expect(calls('POST', '')[0].body.definition).toMatchObject({ group: 'Maintenance', tags: ['nightly', 'cleanup'] });
  });

  describe('jobs:edit and jobs:manage are separate', () => {
    const job = baseJob({ id: 'def:prune', name: 'prune', origin: 'ui' });
    const routes = { '/api/v1/qcli/jobs': [job], [`${D}/prune`]: stored(), [`${D}/def%3Aprune`]: stored(), '/api/v1/qcli/jobs/def%3Aprune': job, '/api/v1/qcli/jobs/def:prune': job };

    it('edit and manage: New job, Edit, Test run and Save', async () => {
      await open('/', { permissions: ['jobs:read', 'jobs:edit', 'jobs:manage'], routes });
      expect(await screen.findByRole('button', { name: 'New job' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Edit: prune' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Test run: prune' })).toBeTruthy();
    });

    it('manage without edit: no New job, View instead of Edit, Test run stays, the editor opens read-only with a notice', async () => {
      await open('/', { permissions: ['jobs:read', 'jobs:manage'], routes });
      await screen.findAllByText('prune');
      expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Edit: prune' })).toBeNull();
      expect(screen.getByRole('button', { name: 'View definition: prune' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Test run: prune' })).toBeTruthy();
      server!.close();
      cleanup();
      await open('/def%3Aprune/edit', { permissions: ['jobs:read', 'jobs:manage'], routes });
      expect(await screen.findByText(/needs the jobs:edit permission/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Test run' })).toBeTruthy();
    });

    it('edit without manage: can save, sees no Test run', async () => {
      await open('/def%3Aprune/edit', { permissions: ['jobs:read', 'jobs:edit'], routes });
      await screen.findByLabelText('Title');
      expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Test run' })).toBeNull();
      expect(screen.queryByText(/needs the jobs:edit permission/)).toBeNull();
    });

    it('read only: no New job, a definition opens read-only, /new has no access', async () => {
      await open('/def%3Aprune/edit', { permissions: ['jobs:read'], routes });
      expect(await screen.findByText(/needs the jobs:edit permission/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Test run' })).toBeNull();
      server!.close();
      cleanup();
      await open('/new', { permissions: ['jobs:read', 'jobs:manage'], routes });
      expect(await screen.findByText(/jobs:edit/)).toBeTruthy();
      expect(screen.queryByLabelText('Name')).toBeNull();
    });
  });

  it('New job is shown only with jobs:edit', async () => {
    const jobs = { '/api/v1/qcli/jobs': [baseJob({ id: 'a', name: 'A' })] };
    await open('/', { routes: jobs });
    expect(await screen.findByRole('button', { name: 'New job' })).toBeTruthy();
    server!.close();
    cleanup();
    await open('/', { permissions: ['jobs:read'], routes: jobs });
    await screen.findByText('A');
    expect(screen.queryByRole('button', { name: 'New job' })).toBeNull();
  });

  it('the form shows the chosen kind\'s settings from the server\'s schema and Save is disabled while it is invalid', async () => {
    await open('/new', {
      routes: {
        [`${D}/schema`]: { type: 'object', kinds: [
          { type: 'command', title: 'Command', available: true, configSchema: { type: 'object', required: ['commands'], properties: { commands: { type: 'array', items: { type: 'string' }, title: 'Commands' } } } },
          { type: 'http', title: 'HTTP request', available: true, configSchema: { type: 'object', required: ['url'], properties: { url: { type: 'string', title: 'Target URL' } } } },
          { type: 'demo.roll_dice', title: 'Roll the dice', available: true, configSchema: { type: 'object', properties: { sides: { type: 'integer', title: 'How many sides' } } } },
        ] },
      },
    });
    await screen.findByLabelText('Name');
    expect(save().disabled).toBe(true);
    expect(screen.getByText('Commands')).toBeTruthy();
    await chooseOption('What it does', 'HTTP request');
    // a built-in kind's field has the Console's text, a host kind's the server's
    expect(await screen.findByLabelText(/^URL/)).toBeTruthy();
    expect(screen.queryByLabelText(/Target URL/)).toBeNull();
    expect(screen.queryByText('Commands')).toBeNull();
    await chooseOption('What it does', 'Roll the dice');
    expect(await screen.findByLabelText(/How many sides/)).toBeTruthy();
    await chooseOption('What it does', 'HTTP request');

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bad Name' } });
    fireEvent.blur(screen.getByLabelText('Name'));
    expect(await screen.findByText(/lower case letters, digits and hyphens/i)).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('creates a command job from the form and opens it', async () => {
    await open('/new', {
      routes: {
        [`POST ${D}`]: (c: HarnessCall) => ({ ...stored({ name: c.body.definition.name, id: `def:${c.body.definition.name}`, revision: 1 }), definition: c.body.definition }),
        '/api/v1/qcli/jobs/def%3Anightly': baseJob({ id: 'def:nightly', name: 'nightly', origin: 'ui', kind: 'command' }),
        '/api/v1/qcli/jobs/def%3Anightly/history': { items: [], total: 0, limit: 20, offset: 0 },
        [`${D}/nightly/versions`]: { items: [], total: 0 },
      },
    });
    await screen.findByLabelText('Name');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'nightly' } });
    await chooseOption('When it runs', 'Every so often');
    fireEvent.change(screen.getByLabelText('Every'), { target: { value: '30s' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add commands' }));
    fireEvent.change(screen.getByLabelText('commands 1'), { target: { value: 'echo hi' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    await waitFor(() => expect(calls('POST', '')).toHaveLength(1));
    expect(calls('POST', '')[0].body.definition).toMatchObject({ name: 'nightly', interval: '30s', run: { type: 'command', commands: ['echo hi'] } });
  });

  it('the schedule\'s time zone is chosen from a list, not typed', async () => {
    await open('/new');
    await screen.findByLabelText('Name');
    await chooseOption('When it runs', /cron|Schedule/i);
    expect(screen.getByLabelText('Time zone').textContent).toContain('UTC (default)');
    await chooseOption('Time zone', /^Europe\/Bucharest \(UTC\+[23]\)$/);
    expect(screen.getByLabelText('Time zone').textContent).toMatch(/Europe\/Bucharest/);
  });

  it('the flow kind lists the server\'s flows and is hidden without the flows plugin', async () => {
    await open('/new');
    await screen.findByLabelText('Name');
    await chooseOption('What it does', 'Flow');
    await chooseOption('Flow', /Big orders/);
    expect(screen.getByText(/Big orders \(big-orders\)/)).toBeTruthy();
    expect(server!.calls.some(c => c.path === FLOWS && c.query.get('size') === '100')).toBe(true);
    server!.close();
    cleanup();

    await open('/new', { flows: false });
    await screen.findByLabelText('Name');
    const trigger = screen.getByRole('combobox', { name: 'What it does' });
    fireEvent.click(trigger);
    const options = within(document.getElementById(trigger.getAttribute('aria-controls')!)!).getAllByRole('option').map(o => o.textContent);
    expect(options.some(o => /Flow/.test(o ?? ''))).toBe(false);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    fireEvent.click(screen.getByRole('combobox', { name: 'When it runs' }));
    expect(screen.queryByRole('option', { name: 'On an event' })).toBeNull();
  });

  it('permission_escalation is shown as a readable message', async () => {
    await open(`/${encodeURIComponent('def:prune')}/edit`, {
      routes: {
        [`${D}/prune`]: stored(),
        [`PUT ${D}/prune`]: error(403, { error: 'permission_escalation', message: 'the job grants permissions you do not hold: files:write', permissions: ['files:write'] }),
      },
    });
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Prune runs' } });
    await act(async () => fireEvent.click(save()));
    const alert = await screen.findByText(/do not hold every permission this job runs with: files:write/);
    expect(alert).toBeTruthy();
    expect(screen.queryByText('permission_escalation')).toBeNull();
  });

  it('a 409 keeps what the person typed and offers Reload', async () => {
    let current = 3;
    await open(`/${encodeURIComponent('def:prune')}/edit`, {
      routes: {
        [`GET ${D}/prune`]: () => stored({ revision: current }),
        [`PUT ${D}/prune`]: (c: HarnessCall) => (c.body.expectedRevision === current ? { ...stored({ revision: ++current }), definition: c.body.definition } : error(409, { error: 'conflict', message: 'changed', revision: current })),
      },
    });
    current = 4; // somebody else saved meanwhile
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'My title' } });
    await act(async () => fireEvent.click(save()));
    expect(await screen.findByText(/changed on the server since you opened it/)).toBeTruthy();
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('My title');
    expect(screen.getByRole('button', { name: /Reload/ })).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Overwrite with mine' })));
    await waitFor(() => expect(calls('PUT', '/prune')).toHaveLength(2));
    expect(calls('PUT', '/prune')[0].body.expectedRevision).toBe(3);
    expect(calls('PUT', '/prune')[1].body).toMatchObject({ expectedRevision: 4, definition: { title: 'My title' } });
    await waitFor(() => expect(screen.queryByText(/changed on the server/)).toBeNull());
  });

  it('shows the other server errors in words', async () => {
    const put = (body: Record<string, unknown>, status: number) => ({ [`${D}/prune`]: stored(), [`PUT ${D}/prune`]: error(status, body) });
    const cases: [number, Record<string, unknown>, RegExp][] = [
      [400, { error: 'flows_required' }, /needs the flows plugin/],
      [409, { error: 'code_job' }, /defined in code cannot be changed here/],
      [400, { error: 'invalid_input', message: 'Bad cron' }, /Bad cron/],
    ];
    for (const [status, body, text] of cases) {
      await open(`/${encodeURIComponent('def:prune')}/edit`, { routes: put(body, status) });
      fireEvent.change(await screen.findByLabelText('Title'), { target: { value: `t${status}${String(body.error)}` } });
      await act(async () => fireEvent.click(save()));
      expect(await screen.findByText(text)).toBeTruthy();
      server!.close();
      cleanup();
    }
  });

  it('a name already taken is shown on the name field', async () => {
    await open('/new', { routes: { [`POST ${D}`]: error(409, { error: 'name_taken' }) } });
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'prune' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add commands' }));
    fireEvent.change(screen.getByLabelText('commands 1'), { target: { value: 'echo' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    await act(async () => fireEvent.click(save()));
    expect(await screen.findByText('A job named “prune” already exists')).toBeTruthy();
  });
});

describe('code view', () => {
  const openCode = (checks: (c: HarnessCall) => unknown, extra: Record<string, unknown> = {}) =>
    open(`/${encodeURIComponent('def:prune')}/edit?view=code`, {
      routes: {
        [`${D}/prune`]: stored(),
        [`POST ${D}/yaml/check`]: checks,
        [`${D}/yaml`]: () => ({ yaml: 'name: prune\ninterval: 1h\nrun:\n  type: command\n  commands:\n    - flows runs prune --yes\n' }),
        ...extra,
      },
    });

  it('the Code view shows the job\'s YAML, underlines the server\'s problems and applies back to the form', async () => {
    const answer = (c: HarnessCall) => (!/intervall/.test(c.body.yaml)
      ? { jobs: [{ definition: { name: 'prune', title: 'Prune', enabled: true, interval: /2h/.test(c.body.yaml) ? '2h' : '1h', run: { type: 'command', commands: ['x'] } }, line: 1 }], errors: [] }
      : { jobs: [], errors: [{ line: 2, column: 1, code: 'unknown_key', field: 'intervall', message: 'unknown key' }] });
    await openCode(answer);
    const editor = (await screen.findByLabelText('Job as YAML')) as HTMLTextAreaElement;
    expect(editor.value).toContain('name: prune');

    expect(JSON.parse(editor.getAttribute('data-errors')!)).toEqual([]);
    fireEvent.change(editor, { target: { value: 'name: prune\nintervall: 1h\n' } });
    await waitFor(() => expect(JSON.parse(editor.getAttribute('data-errors')!)).toEqual([expect.objectContaining({ line: 2, message: 'Unknown key: intervall' })]), { timeout: 3000 });
    expect(save().disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('1 problem');
    // refused while it has problems
    fireEvent.click(screen.getByRole('button', { name: 'Form' }));
    expect(await screen.findByText(/text has problems/)).toBeTruthy();
    expect(screen.getByLabelText('Job as YAML')).toBeTruthy();

    fireEvent.change(editor, { target: { value: 'name: prune\ninterval: 2h\nrun:\n  type: command\n  commands:\n    - x\n' } });
    await waitFor(() => expect(JSON.parse(editor.getAttribute('data-errors')!)).toEqual([]), { timeout: 3000 });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Form' }));
    expect(((await screen.findByLabelText('Every')) as HTMLInputElement).value).toBe('2h');
  });

  it('refuses a text that names another job and one with several jobs', async () => {
    await openCode((c: HarnessCall) => (/other/.test(c.body.yaml)
      ? { jobs: [{ definition: { name: 'other', enabled: true, interval: '1h', run: { type: 'command', commands: ['x'] } }, line: 1 }], errors: [] }
      : { jobs: [{ definition: { name: 'a', run: { type: 'command', commands: ['x'] } }, line: 1 }, { definition: { name: 'b', run: { type: 'command', commands: ['x'] } }, line: 5 }], errors: [] }));
    const editor = (await screen.findByLabelText('Job as YAML')) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: 'name: other\n' } });
    expect(await screen.findByText(/cannot be renamed/, undefined, { timeout: 3000 })).toBeTruthy();
    fireEvent.change(editor, { target: { value: 'name: a\n---\nname: b\n' } });
    expect(await screen.findByText(/holds more than one job/, undefined, { timeout: 3000 })).toBeTruthy();
  });
});

describe('test run', () => {
  it('Test run shows the run\'s log and result', async () => {
    let finish: (v: unknown) => void = () => {};
    const pending = new Promise(r => { finish = r; });
    await open(`/${encodeURIComponent('def:prune')}/edit`, {
      routes: {
        [`${D}/prune`]: stored(),
        [`POST ${D}/prune/test`]: () => pending.then(v => v),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Test run' }));
    const dialog = await screen.findByRole('dialog');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' })));
    expect(within(dialog).getByRole('status').textContent).toContain('Running');
    expect(calls('POST', '/prune/test')[0].body).toEqual({});
    await act(async () => finish({ status: 'completed', duration: 1500, logs: [{ timestamp: '2026-12-24T10:00:00Z', level: 'info', message: 'pruned 12 runs' }] }));
    expect(await within(dialog).findByText('completed')).toBeTruthy();
    expect(within(dialog).getByText('Took 1.5s')).toBeTruthy();
    expect(within(dialog).getByText(/pruned 12 runs/)).toBeTruthy();
  });

  it('shows a failed start in the dialog', async () => {
    await open(`/${encodeURIComponent('def:prune')}/edit`, { routes: { [`${D}/prune`]: stored(), [`POST ${D}/prune/test`]: error(500, { error: 'boom', message: 'exploded' }) } });
    fireEvent.click(await screen.findByRole('button', { name: 'Test run' }));
    const dialog = await screen.findByRole('dialog');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' })));
    expect(await within(dialog).findByText('The test run failed to start')).toBeTruthy();
  });
});

describe('versions', () => {
  const versions = (c: HarnessCall) => {
    const page = Number(c.query.get('page') ?? 1);
    const size = Number(c.query.get('size') ?? 20);
    const all = Array.from({ length: 25 }, (_, i) => ({ version: 25 - i, savedAt: '2026-12-20T10:00:00Z', savedBy: 'alice' }));
    return { items: all.slice((page - 1) * size, page * size), total: all.length };
  };
  const detailRoutes = (extra: Record<string, unknown> = {}) => ({
    '/api/v1/qcli/jobs/def%3Aprune': baseJob({ id: 'def:prune', name: 'prune', origin: 'ui', kind: 'command', definitionVersion: 25 }),
    '/api/v1/qcli/jobs/def%3Aprune/history': { items: [], total: 0, limit: 20, offset: 0 },
    [`${D}/prune/versions`]: versions,
    ...extra,
  });

  it('versions are paged and Restore asks first', async () => {
    await open('/def%3Aprune', {
      routes: detailRoutes({
        [`POST ${D}/prune/versions/24/restore`]: stored({ revision: 4 }),
      }),
    });
    expect(await screen.findByText('Version 25')).toBeTruthy();
    expect(calls('GET', '/prune/versions')[0].query.get('size')).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('Version 5')).toBeTruthy();
    expect(calls('GET', '/prune/versions').some(c => c.query.get('page') === '2')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /previous/i }));
    await screen.findByText('Version 25');

    fireEvent.click(screen.getByRole('button', { name: 'Restore version 24' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Restore version 24?')).toBeTruthy();
    expect(calls('POST', '/prune/versions/24/restore')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls('POST', '/prune/versions/24/restore')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Restore version 24' }));
    await act(async () => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' })));
    await waitFor(() => expect(calls('POST', '/prune/versions/24/restore')).toHaveLength(1));
  });

  it('a job from code has no versions section', async () => {
    await open('/plain', {
      routes: {
        '/api/v1/qcli/jobs/plain': baseJob({ id: 'plain', name: 'plain' }),
        '/api/v1/qcli/jobs/plain/history': { items: [], total: 0, limit: 20, offset: 0 },
      },
    });
    await screen.findByText('Job Information');
    expect(screen.queryByText('Versions')).toBeNull();
  });
});

describe('origin of a job', () => {
  const list = [
    baseJob({ id: 'def:made', name: 'made', origin: 'ui', kind: 'http' }),
    baseJob({ id: 'def:filed', name: 'filed', origin: 'file', kind: 'command' }),
    baseJob({ id: 'coded', name: 'coded' }),
  ];
  const row = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

  it('a job from a file or from code has no Edit and shows its origin', async () => {
    await open('/', { routes: { '/api/v1/qcli/jobs': list } });
    await screen.findByText('made');
    expect(within(row('made')).getByText('Console')).toBeTruthy();
    expect(within(row('made')).getByText('HTTP request')).toBeTruthy();
    expect(within(row('made')).getByRole('button', { name: 'Edit: made' })).toBeTruthy();
    expect(within(row('made')).getByRole('button', { name: 'Test run: made' })).toBeTruthy();

    expect(within(row('filed')).getByText('File')).toBeTruthy();
    expect(within(row('coded')).getByText('Code')).toBeTruthy();
    for (const name of ['filed', 'coded']) {
      expect(within(row(name)).queryByRole('button', { name: `Edit: ${name}` })).toBeNull();
      expect(within(row(name)).queryByRole('button', { name: new RegExp(`Test run: ${name}`) })).toBeNull();
      expect(within(row(name)).queryByRole('button', { name: 'Delete' })).toBeNull();
    }
  });

  it('Delete asks first, then deletes the runtime job', async () => {
    await open('/', { routes: { '/api/v1/qcli/jobs': list, [`DELETE ${D}/made`]: { ok: true } } });
    await screen.findByText('made');
    fireEvent.click(within(row('made')).getByRole('button', { name: /more/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete made?')).toBeTruthy();
    expect(calls('DELETE', '/made')).toHaveLength(0);
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete the job' })));
    await waitFor(() => expect(calls('DELETE', '/made')).toHaveLength(1));
  });

  it('a file job opens read-only in the editor', async () => {
    await open(`/${encodeURIComponent('def:filed')}/edit`, { routes: { [`${D}/filed`]: stored({ id: 'def:filed', name: 'filed', origin: 'file' }) } });
    expect(await screen.findByText(/comes from a file and cannot be edited here/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('a job in code has no editor', async () => {
    await open('/coded/edit');
    expect(await screen.findByText('This job is defined in code')).toBeTruthy();
  });
});
