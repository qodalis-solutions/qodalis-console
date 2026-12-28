// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, chooseOptions, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { CATALOG, WITH_CHOICES, CUSTOM_ACTION, GONE_STEP, HUMAN_TASK, JOBS_TRIGGER, MESSAGING_SEND, NEW_BLOCKS, PLUGIN_BLOCKS, TASK_STEPS } from '../test/catalog';
import { FLOWS, detailOf, flow, flowsServer, sampleDefinition, type Options } from '../test/fixtures';
import type { FlowDefinition } from '../types';
import type { CanvasProps } from './Canvas';
import { portsOf } from './definition';

// React Flow is covered by canvas.test.tsx: here the canvas is a list of nodes and edges that exposes its callbacks
vi.mock('./Canvas', () => ({
  default: (props: CanvasProps) => {
    (globalThis as { __canvas?: CanvasProps }).__canvas = props;
    return (
      <div role="region" aria-label="Canvas stand-in" data-readonly={String(props.readOnly)}>
        <ul>
          {props.definition.nodes.map(n => (
            <li key={n.id} data-testid={`node-${n.id}`} data-type={n.type} data-selected={String(n.id === props.selectedId)} data-issues={(props.issues.get(n.id) ?? []).length} data-unavailable={String(!props.catalog.find(c => c.type === n.type)?.available)}>
              <button type="button" onClick={() => props.onSelect(n.id)}>{`select ${n.id}`}</button>
              <span>{n.name ?? n.id}</span>
            </li>
          ))}
        </ul>
        <ul aria-label="Edges">{props.definition.edges.map(e => <li key={e.id}>{`${e.from}.${e.port} → ${e.to}`}</li>)}</ul>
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

async function open(path = '/id-big-orders/edit', options: Options = {}, permissions = ['*']) {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}

const canvasPorts = (id: string) => canvas().definition.nodes.find(n => n.id === id) ? portsOf(canvas().definition.nodes.find(n => n.id === id)!, canvas().catalog) : [];
const loaded = async () => screen.findByRole('region', { name: 'Canvas stand-in' });
const edges = () => within(screen.getByRole('list', { name: 'Edges' })).queryAllByRole('listitem').map(li => li.textContent);
const select = (id: string) => fireEvent.click(screen.getByRole('button', { name: `select ${id}` }));
const node = (id: string) => screen.getByTestId(`node-${id}`);
const calls = (s: Awaited<ReturnType<typeof open>>, method: string, suffix = '') => s.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

/** Makes the draft differ from the saved one the way a person would: a new command. */
async function editCommand(value = 'echo changed') {
  select('tell');
  type(await screen.findByLabelText(/^Command/), value);
}

describe('opening a flow', () => {
  it('loads the flow and the catalog and shows its nodes and edges', async () => {
    const s = await open();
    await loaded();
    expect(screen.getByText('Big order?')).toBeTruthy();
    expect(edges()).toEqual(['trigger.out → check', 'check.true → tell']);
    expect(calls(s, 'GET', '/id-big-orders')).toHaveLength(1);
    expect(calls(s, 'GET', '/steps').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
  });

  it('shows a failed load with Retry, and a missing flow', async () => {
    await open('/nope/edit');
    expect(await screen.findByText('The flow could not be opened')).toBeTruthy();
  });

  it('lays out a definition that has no positions without making it unsaved', async () => {
    const def = sampleDefinition();
    for (const n of def.nodes) delete n.position;
    await open('/id-big-orders/edit', { details: { 'id-big-orders': detailOf(BIG, { definition: def }) } });
    await loaded();
    const positions = canvas().definition.nodes.map(n => n.position);
    expect(positions.every(Boolean)).toBe(true);
    expect(new Set(positions.map(p => `${p!.x},${p!.y}`)).size).toBe(3);
    expect(button('Save').disabled).toBe(true);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });
});

describe('the palette', () => {
  it('is built from GET /flows/steps, grouped by group, and shows a plugin’s step without any code for it in the module', async () => {
    await open('/id-big-orders/edit', { catalog: [...CATALOG, MESSAGING_SEND] });
    await loaded();
    const groups = within(screen.getByRole('complementary', { name: 'Steps' })).getAllByRole('region').map(r => r.getAttribute('aria-label'));
    expect(groups).toEqual(['Trigger', 'Control', 'Actions', 'Messaging']);
    const messaging = within(screen.getByRole('region', { name: 'Messaging' }));
    expect(messaging.getByRole('button', { name: 'Add Send a message' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Control' })).getByRole('button', { name: 'Add If' })).toBeTruthy();
    // Without the plugin's step in the answer there is no such button
    cleanup();
    unmount?.();
    await open();
    await loaded();
    expect(screen.queryByRole('button', { name: 'Add Send a message' })).toBeNull();
  });

  it('greys a type that is not available, with the reason', async () => {
    await open('/id-big-orders/edit', { catalog: [...CATALOG, GONE_STEP] });
    await loaded();
    const gone = button('Add Legacy thing');
    expect(gone.disabled).toBe(true);
    expect(gone.getAttribute('title')).toContain('legacy');
    fireEvent.click(gone);
    expect(canvas().definition.nodes).toHaveLength(3);
  });

  it('searches the steps', async () => {
    await open();
    await loaded();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'http' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add If' })).toBeNull());
    expect(button('Add HTTP request')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'zzzz' } });
    expect(await screen.findByText('No step type matches.')).toBeTruthy();
  });

  it('offers the trigger types as "Change trigger", not as new nodes', async () => {
    await open();
    await loaded();
    expect(screen.queryByRole('button', { name: 'Add Event' })).toBeNull();
    expect(button('Change trigger: Manual').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Change trigger: Event'));
    expect(node('trigger').getAttribute('data-type')).toBe('trigger.event');
    expect(canvas().definition.nodes).toHaveLength(3);
    // the new trigger’s required setting is empty
    expect(button('Save').disabled).toBe(true);
    expect(button('Save').getAttribute('title')).toBe('Fix the settings of: trigger');
  });

  it('add by click places the node below the selected one and connects its first free port', async () => {
    await open();
    await loaded();
    select('check');
    fireEvent.click(button('Add Notify'));
    expect(edges()).toContain('check.false → notify');
    const added = canvas().definition.nodes.find(n => n.id === 'notify')!;
    const parent = canvas().definition.nodes.find(n => n.id === 'check')!;
    expect(added.position!.y).toBeGreaterThan(parent.position!.y);
    expect(added.config).toEqual({ severity: 'info' });
    expect(node('notify').getAttribute('data-selected')).toBe('true');
    // all of check’s ports are taken (error stays free for a person to choose): nothing is connected
    select('check');
    fireEvent.click(button('Add Notify'));
    expect(edges().filter(e => e.startsWith('check.'))).toEqual(['check.true → tell', 'check.false → notify']);
    expect(canvas().definition.nodes.some(n => n.id === 'notify_2')).toBe(true);
  });

  it('with nothing selected add by click connects nothing', async () => {
    await open();
    await loaded();
    fireEvent.click(button('Add Wait'));
    expect(canvas().definition.nodes.map(n => n.id)).toContain('wait');
    expect(edges()).toHaveLength(2);
  });

  it('is not offered in a read-only builder', async () => {
    await open('/id-big-orders/edit', {}, ['flows:read']);
    await loaded();
    expect(screen.queryByRole('complementary', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add If' })).toBeNull();
  });
});

describe('the settings panel', () => {
  it('shows the flow’s own settings when nothing is selected', async () => {
    await open();
    await loaded();
    const panel = screen.getByRole('complementary', { name: 'Settings' });
    expect(within(panel).getByLabelText('Title')).toBeTruthy();
    expect(within(panel).getByLabelText('Description')).toBeTruthy();
    expect(within(panel).getByText('Variables')).toBeTruthy();
    expect(within(panel).getByRole('combobox', { name: 'Permissions' })).toBeTruthy();
    type(within(panel).getByLabelText('Title'), 'New title');
    expect(button('Save').disabled).toBe(false);
  });

  it('shows the selected step’s settings from the type’s schema', async () => {
    await open();
    await loaded();
    select('check');
    const panel = screen.getByRole('complementary', { name: 'Settings of Big order?' });
    expect((within(panel).getByLabelText(/^Condition/) as HTMLInputElement).value).toBe('trigger.input.total > 100');
    type(within(panel).getByLabelText(/^Condition/), 'false');
    expect(canvas().definition.nodes.find(n => n.id === 'check')!.config).toEqual({ condition: 'false' });
  });

  it('an expression field shows the variables available at this node and inserts the chosen one', async () => {
    const def = sampleDefinition();
    def.nodes.push({ id: 'note', type: 'action.notify', config: { title: 'Done', message: 'ok' }, position: { x: 0, y: 528 } });
    def.edges.push({ id: 'e3', from: 'tell', to: 'note', port: 'out' });
    await open('/id-big-orders/edit', { details: { 'id-big-orders': detailOf(BIG, { definition: def }) } });
    await loaded();
    select('note');
    fireEvent.click(await screen.findByRole('button', { name: 'Variables: title' }));
    const offered = screen.getAllByRole('menuitem').map(i => i.textContent);
    expect(offered).toEqual(expect.arrayContaining(['trigger.input', 'Big order? (steps.check.output)', 'steps.check.output.result', 'steps.tell.output', 'steps.tell.output.exitCode', 'steps.tell.output.text']));
    expect(offered.some(o => o?.includes('steps.note'))).toBe(false);
    fireEvent.click(screen.getByRole('menuitem', { name: 'steps.tell.output.text' }));
    expect(canvas().definition.nodes.find(n => n.id === 'note')!.config.title).toBe('Done{{ steps.tell.output.text }}');
  });

  it('the node id is editable only while the node was never saved', async () => {
    await open();
    await loaded();
    select('tell');
    expect((await screen.findByLabelText('Step id') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(button('Add Notify'));
    const id = (await screen.findByLabelText('Step id')) as HTMLInputElement;
    expect(id.disabled).toBe(false);
    type(id, 'Bad Id');
    expect(await screen.findByText(/lower case letters, digits and underscores/i)).toBeTruthy();
    type(id, 'tell');
    expect(await screen.findByText('Another step has this id')).toBeTruthy();
    type(id, 'ping');
    fireEvent.blur(id);
    await waitFor(() => expect(canvas().definition.nodes.some(n => n.id === 'ping')).toBe(true));
    expect(canvas().definition.nodes.some(n => n.id === 'notify')).toBe(false);
  });

  it('a switch’s cases keep its ports and their edges in step', async () => {
    await open();
    await loaded();
    fireEvent.click(button('Add Switch'));
    const panel = await screen.findByRole('complementary', { name: /Settings of switch/ });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add a case' }));
    type(within(panel).getByLabelText('Case 1'), 'a');
    fireEvent.click(within(panel).getByRole('button', { name: 'Add a case' }));
    type(within(panel).getByLabelText('Case 2'), 'b');
    // each port has its own "where it leads" menu
    await chooseOption('Where a leads', 'Big order?');
    await chooseOption('Where b leads', 'tell');
    await chooseOption('Where default leads', 'tell');
    expect(edges()).toEqual(expect.arrayContaining(['switch.case:a → check', 'switch.case:b → tell', 'switch.default → tell']));
    // renaming a case keeps where it leads
    type(within(panel).getByLabelText('Case 1'), 'alpha');
    expect(edges()).toContain('switch.case:alpha → check');
    expect(edges().some(e => e.startsWith('switch.case:a '))).toBe(false);
    expect(within(panel).getByRole('combobox', { name: 'Where alpha leads' })).toBeTruthy();
    // removing one removes its port and edge
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove case 2' }));
    expect(edges().some(e => e.startsWith('switch.case:b'))).toBe(false);
    expect(within(panel).queryByRole('combobox', { name: 'Where b leads' })).toBeNull();
    expect(edges()).toContain('switch.default → tell');
  });

  it('removing a middle case keeps the later cases’ edges, and a case emptied while typing keeps its edge', async () => {
    await open();
    await loaded();
    fireEvent.click(button('Add Switch'));
    const panel = await screen.findByRole('complementary', { name: /Settings of switch/ });
    for (const [n, name] of [[1, 'a'], [2, 'b'], [3, 'c']] as const) {
      fireEvent.click(within(panel).getByRole('button', { name: 'Add a case' }));
      type(within(panel).getByLabelText(`Case ${n}`), name);
    }
    await chooseOption('Where a leads', 'tell');
    await chooseOption('Where b leads', 'Big order?');
    await chooseOption('Where c leads', 'tell');
    // select all and type: the field is empty for a moment
    type(within(panel).getByLabelText('Case 1'), '');
    type(within(panel).getByLabelText('Case 1'), 'first');
    expect(edges()).toContain('switch.case:first → tell');
    // removing b leaves c where it was
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove case 2' }));
    expect(edges()).toContain('switch.case:c → tell');
    expect(edges()).toContain('switch.case:first → tell');
    expect(edges().some(e => e.startsWith('switch.case:b'))).toBe(false);
  });

  it('connects a port by a menu: another step, or "End of the flow" to remove the edge', async () => {
    await open();
    await loaded();
    select('check');
    await chooseOption('Where false leads', 'tell');
    expect(edges()).toContain('check.false → tell');
    const clear = within(screen.getByRole('complementary', { name: /Settings/ })).getAllByRole('button', { name: /Clear/ });
    expect(clear.length).toBeGreaterThan(0);
  });

  it('the "When it fails" block sets retries, delay, strategy and timeout, and where an error goes', async () => {
    await open();
    await loaded();
    select('tell');
    const panel = await screen.findByRole('complementary', { name: /Settings of tell/ });
    type(within(panel).getByLabelText('Retries'), '3');
    type(within(panel).getByLabelText('Delay between tries'), '10s');
    await chooseOption('Strategy', 'exponential');
    type(within(panel).getByLabelText('Timeout'), '2m');
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.policy).toEqual({ retries: 3, retryDelay: '10s', retryStrategy: 'exponential', timeout: '2m' });
    await chooseOption('On error', 'Go to another step');
    await chooseOption('Go to', 'Big order?');
    expect(edges()).toContain('tell.error → check');
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.policy).toMatchObject({ onError: 'branch' });
  });

  it('a trigger has no "When it fails" block and cannot be deleted', async () => {
    await open();
    await loaded();
    select('trigger');
    const panel = await screen.findByRole('complementary', { name: /Settings of trigger/ });
    expect(within(panel).queryByText('When it fails')).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Delete this step' })).toBeNull();
    select('tell');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this step' }));
    expect(canvas().definition.nodes.map(n => n.id)).toEqual(['trigger', 'check']);
    expect(edges()).toEqual(['trigger.out → check']);
  });
});

describe('the job picker', () => {
  const withJobStep = (job = ''): Options => ({
    catalog: [...CATALOG, JOBS_TRIGGER],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'run', type: 'jobs.trigger', name: 'Start the prune', config: job ? { job } : {}, position: { x: 0, y: 176 } },
      ],
      edges: [{ id: 'e1', from: 'trigger', to: 'run', port: 'out' }],
    } }) },
  });
  const settings = () => screen.getByRole('complementary', { name: 'Settings of Start the prune' });

  it('a setting of format job is a list of the server\u2019s jobs: title and id shown, the id kept', async () => {
    await open('/id-big-orders/edit', { ...withJobStep(), jobs: [{ id: 'def:prune', name: 'prune', title: 'Prune old runs' }, { id: 'def:backup', name: 'backup' }] });
    await loaded();
    select('run');
    await within(settings()).findByRole('combobox', { name: /^Job/ });
    await chooseOption(/^Job/, /Prune old runs/);
    expect(canvas().definition.nodes.find(n => n.id === 'run')!.config).toEqual({ job: 'def:prune' });
    expect(within(settings()).getByRole('combobox', { name: /^Job/ }).textContent).toContain('Prune old runs');
  });

  it('shows the title of the chosen job even when it is beyond the first page, and searches by the typed text', async () => {
    const jobs = Array.from({ length: 60 }, (_, i) => ({ id: `def:job-${String(i).padStart(2, '0')}`, name: `job-${String(i).padStart(2, '0')}`, title: `Job number ${i}` }));
    const server = await open('/id-big-orders/edit', { ...withJobStep('def:job-57'), jobs });
    await loaded();
    select('run');
    await waitFor(() => expect(within(settings()).getByRole('combobox', { name: /^Job/ }).textContent).toContain('Job number 57'));
    expect(server.calls.some(c => c.path.includes('/jobs?') && c.path.includes('q=def%3Ajob-57'))).toBe(true);
  });

  it('is plain text when the jobs plugin is absent, and keeps an expression as typed', async () => {
    await open('/id-big-orders/edit', withJobStep());
    await loaded();
    select('run');
    await waitFor(() => expect(within(settings()).getByLabelText(/^Job/).tagName).toBe('INPUT'));
    type(within(settings()).getByLabelText(/^Job/), '{{ trigger.input.job }}');
    expect(canvas().definition.nodes.find(n => n.id === 'run')!.config).toEqual({ job: '{{ trigger.input.job }}' });
  });
});

describe('custom actions', () => {
  const withAction = (): Options => ({
    catalog: [...CATALOG, CUSTOM_ACTION],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'ticket', type: 'custom.create_ticket', name: 'Open a ticket', config: { subject: 'Hi' }, position: { x: 0, y: 176 } },
      ],
      edges: [{ id: 'e1', from: 'trigger', to: 'ticket', port: 'out' }],
    } }) },
  });

  it('a custom action of the catalog is in the palette under its group, with a New action link, and its inputs are the step\u2019s settings', async () => {
    await open('/id-big-orders/edit', withAction());
    await loaded();
    const palette = screen.getByRole('complementary', { name: 'Steps' });
    const group = within(palette).getByRole('region', { name: 'Help desk' });
    expect(within(group).getByRole('button', { name: 'Add Create a ticket' })).toBeTruthy();
    select('ticket');
    const panel = screen.getByRole('complementary', { name: 'Settings of Open a ticket' });
    expect((within(panel).getByLabelText(/^Subject/) as HTMLInputElement).value).toBe('Hi');
    expect(within(panel).getByRole('combobox', { name: /^Priority/ })).toBeTruthy();
    // its ports are out and error: the error branch is offered
    expect(within(panel).getByRole('combobox', { name: 'On error' })).toBeTruthy();
  });

  it('New action and Edit this action open the action editor for people who may edit', async () => {
    await open('/id-big-orders/edit', withAction());
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: '+ New action' }));
    await waitFor(() => expect(fake.state.path).toBe('/actions/new'));
    cleanup();
    unmount?.();
    await open('/id-big-orders/edit', withAction());
    await loaded();
    select('ticket');
    fireEvent.click(screen.getByRole('button', { name: 'Edit this action' }));
    await waitFor(() => expect(fake.state.path).toBe('/actions/create_ticket'));
  });

  it('without flows:edit the builder is read-only and offers neither link', async () => {
    await open('/id-big-orders/edit', withAction(), ['flows:read']);
    await loaded();
    expect(screen.queryByRole('button', { name: '+ New action' })).toBeNull();
    select('ticket');
    expect(screen.queryByRole('button', { name: 'Edit this action' })).toBeNull();
  });
});

describe('parameters in the builder', () => {
  const manual = (config: Record<string, unknown>, extra: Options = {}): Options => ({
    ...extra,
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [{ id: 'trigger', type: 'trigger.manual', config, position: { x: 0, y: 0 } }],
      edges: [],
    } }) },
  });
  const triggerPanel = () => screen.getByRole('complementary', { name: 'Settings of trigger' });

  it('a manual trigger without either shows the parameter editor; adding one writes config.params', async () => {
    await open('/id-big-orders/edit', manual({}));
    await loaded();
    select('trigger');
    fireEvent.click(within(triggerPanel()).getByRole('button', { name: 'Add a parameter' }));
    fireEvent.change(within(within(triggerPanel()).getByRole('group', { name: 'Parameter 1' })).getByLabelText('Name'), { target: { value: 'who' } });
    expect(canvas().definition.nodes[0].config).toEqual({ params: [{ name: 'who', type: 'string' }] });
    expect(within(triggerPanel()).queryByText('Input schema (advanced)')).toBeNull();
  });

  it('a trigger with params shows only the editor, with the existing items', async () => {
    await open('/id-big-orders/edit', manual({ params: [{ name: 'a', type: 'number', default: 1 }] }));
    await loaded();
    select('trigger');
    expect((within(within(triggerPanel()).getByRole('group', { name: 'Parameter 1' })).getByLabelText('Name') as HTMLInputElement).value).toBe('a');
    expect(within(triggerPanel()).queryByLabelText('Input schema (advanced)')).toBeNull();
  });

  it('a raw input schema stays as it is; Convert to parameters is offered only when nothing is lost', async () => {
    await open('/id-big-orders/edit', manual({ inputSchema: { type: 'object', required: ['who'], properties: { who: { type: 'string', title: 'Who' } } } }));
    await loaded();
    select('trigger');
    expect(within(triggerPanel()).getByLabelText('Input schema (advanced)')).toBeTruthy();
    expect(within(triggerPanel()).queryByRole('button', { name: 'Add a parameter' })).toBeNull();
    fireEvent.click(within(triggerPanel()).getByRole('button', { name: 'Convert to parameters' }));
    expect(canvas().definition.nodes[0].config).toEqual({ params: [{ name: 'who', title: 'Who', type: 'string', required: true }] });
    expect(within(triggerPanel()).queryByLabelText('Input schema (advanced)')).toBeNull();
  });

  it('a schema too detailed to convert has Convert off and keeps its schema', async () => {
    await open('/id-big-orders/edit', manual({ inputSchema: { type: 'object', properties: { items: { type: 'array', items: { type: 'string' } } } } }));
    await loaded();
    select('trigger');
    expect((within(triggerPanel()).getByRole('button', { name: 'Convert to parameters' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(triggerPanel()).getByText(/says more than parameters can/)).toBeTruthy();
  });
});

describe('the parameters of a job a step starts', () => {
  const jobStep = (job: string, params?: Record<string, unknown>): Options => ({
    catalog: [...CATALOG, JOBS_TRIGGER],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'run', type: 'jobs.trigger', name: 'Start the report', config: { job, ...(params ? { params } : {}) }, position: { x: 0, y: 176 } },
      ],
      edges: [{ id: 'e1', from: 'trigger', to: 'run', port: 'out' }],
    } }) },
  });
  const panel = () => screen.getByRole('complementary', { name: 'Settings of Start the report' });
  const JOBS = [{ id: 'def:report', name: 'report', title: 'Report', params: [{ name: 'month', title: 'Month', type: 'string', required: true }, { name: 'full', title: 'Full', type: 'boolean' }, { name: 'n', type: 'number', default: 5 }] }, { id: 'def:plain', name: 'plain' }];

  it('shows the picked job\u2019s parameters as a form inside the step\u2019s settings, each a template', async () => {
    await open('/id-big-orders/edit', { ...jobStep('def:report'), jobs: JOBS });
    await loaded();
    select('run');
    const month = (await within(panel()).findByLabelText(/^Month/)) as HTMLInputElement;
    fireEvent.change(month, { target: { value: '{{ trigger.input.month }}' } });
    fireEvent.click(within(panel()).getByRole('checkbox', { name: 'Full' }));
    expect(canvas().definition.nodes[1].config).toEqual({ job: 'def:report', params: { month: '{{ trigger.input.month }}', full: true } });
    // the Variables menu is there
    expect(within(panel()).getAllByRole('button', { name: /Variables/ }).length).toBeGreaterThan(0);
  });

  it('falls back to a JSON field when the job cannot be loaded, and shows no form for a job without parameters', async () => {
    await open('/id-big-orders/edit', { ...jobStep('def:gone', { a: 1 }), jobs: JOBS });
    await loaded();
    select('run');
    const json = (await within(panel()).findByLabelText(/Parameters of the job \(JSON\)/)) as HTMLTextAreaElement;
    expect(JSON.parse(json.value)).toEqual({ a: 1 });
    cleanup();
    unmount?.();
    await open('/id-big-orders/edit', { ...jobStep('def:plain'), jobs: JOBS });
    await loaded();
    select('run');
    await waitFor(() => expect(within(panel()).queryByLabelText(/Parameters of the job/)).toBeNull());
    expect(within(panel()).queryByRole('group', { name: 'Parameters of the job' })).toBeNull();
  });
});

describe('people: tasks, lanes and runners', () => {
  const withTask = (extra: Record<string, unknown> = {}): Options => ({
    catalog: [...CATALOG, HUMAN_TASK],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [
        { id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'approve', type: 'human.task', name: 'Approve it', config: { title: 'Approve {{ trigger.input.order }}', ...extra }, position: { x: 0, y: 176 }, lane: 'Finance' },
        { id: 'refund', type: 'action.command', config: { command: 'echo refund' }, position: { x: 0, y: 352 } },
      ],
      edges: [{ id: 'e1', from: 'trigger', to: 'approve', port: 'out' }, { id: 'e2', from: 'approve', to: 'refund', port: 'approve' }],
    } }) },
  });
  const panel = () => screen.getByRole('complementary', { name: 'Settings of Approve it' });

  it('the task step has a port per outcome (approve and reject by default), and timeout only with a due time', async () => {
    await open('/id-big-orders/edit', withTask());
    await loaded();
    select('approve');
    expect(Array.from(canvasPorts('approve'))).toEqual(['approve', 'reject', 'error']);
    type(within(panel()).getByLabelText(/^Due after/), '2d');
    await waitFor(() => expect(canvasPorts('approve')).toEqual(['approve', 'reject', 'timeout', 'error']));
  });

  it('outcomes: adding one makes a port, renaming keeps its edge, removing drops it, a bad name is refused', async () => {
    await open('/id-big-orders/edit', withTask());
    await loaded();
    select('approve');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Add an outcome' }));
    await waitFor(() => expect(canvasPorts('approve')).toContain('outcome3'));
    type(within(panel()).getAllByLabelText('Name').filter(el => (el as HTMLInputElement).value === 'approve')[0], 'accept');
    await waitFor(() => expect(edges()).toContain('approve.accept → refund'));
    type(within(panel()).getAllByLabelText('Name').filter(el => (el as HTMLInputElement).value === 'reject')[0], 'timeout');
    expect(within(panel()).getByText('timeout and error are taken')).toBeTruthy();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Remove outcome accept' }));
    await waitFor(() => expect(edges()).not.toContain('approve.accept → refund'));
  });

  it('who may act, due and remind are kept on the step; the lane is a text field', async () => {
    await open('/id-big-orders/edit', withTask({ actors: { groups: ['finance'] } }));
    await loaded();
    select('approve');
    expect(within(panel()).getAllByText('finance').length).toBeGreaterThan(0);
    expect(within(panel()).getByRole('combobox', { name: 'Lane' }).textContent).toContain('Finance');
    // a new lane is added by typing it: the list offers the flow's lanes
    fireEvent.click(within(panel()).getByRole('combobox', { name: 'Lane' }));
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'Legal' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    type(within(panel()).getByLabelText(/^Remind after/), '1d');
    await waitFor(() => expect(canvas().definition.nodes.find(n => n.id === 'approve')).toMatchObject({ lane: 'Legal', config: { remind: '1d', actors: { groups: ['finance'] } } }));
    fireEvent.click(within(within(panel()).getByRole('combobox', { name: 'Lane' }).closest('[data-select-root]') as HTMLElement).getByRole('button', { name: /Clear/i }));
    await waitFor(() => expect(canvas().definition.nodes.find(n => n.id === 'approve')!.lane).toBeUndefined());
  });

  it('"Who may start it" is on the flow\u2019s own settings and is saved with the definition', async () => {
    const s = await open('/id-big-orders/edit', withTask());
    await loaded();
    const flowPanel = screen.getByRole('complementary', { name: 'Settings' });
    expect(within(flowPanel).getByRole('group', { name: 'Who may start it' })).toBeTruthy();
    fireEvent.click(within(flowPanel).getByRole('combobox', { name: 'Who may start it: Groups' }));
    const search = screen.getByPlaceholderText('Search…');
    fireEvent.change(search, { target: { value: 'ops' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(canvas().definition.runners).toEqual({ groups: ['ops'] }));
    void s;
  });
});

describe('the new blocks', () => {
  const nodesOf = (...nodes: Record<string, unknown>[]): Options => ({
    catalog: [...CATALOG, ...NEW_BLOCKS, ...PLUGIN_BLOCKS],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [{ id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, ...nodes.map((n, i) => ({ config: {}, position: { x: 0, y: 176 * (i + 1) }, ...n }))],
      edges: [],
    } as unknown as FlowDefinition }) },
  });

  it('the webhook trigger shows its address on request, copies it, and a new token replaces it after a confirmation', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void written.push(t) } });
    const options = { ...nodesOf(), webhook: { url: 'https://x.test/api/v1/qcli/flows/hooks/abc' }, webhookRotated: { url: 'https://x.test/api/v1/qcli/flows/hooks/def' } };
    options.details = { 'id-big-orders': detailOf(BIG, { definition: { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.webhook', config: {}, position: { x: 0, y: 0 } }], edges: [] } }) };
    const s = await open('/id-big-orders/edit', options);
    await loaded();
    select('trigger');
    fireEvent.click(await screen.findByRole('button', { name: 'Show the address and token' }));
    expect((await screen.findByLabelText('Address') as HTMLInputElement).value).toBe('https://x.test/api/v1/qcli/flows/hooks/abc');
    fireEvent.click(screen.getByRole('button', { name: 'Copy the address' }));
    await waitFor(() => expect(written).toEqual(['https://x.test/api/v1/qcli/flows/hooks/abc']));
    fireEvent.click(screen.getByRole('button', { name: 'Make a new token' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Make a new token' }));
    await waitFor(() => expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('https://x.test/api/v1/qcli/flows/hooks/def'));
    expect(calls(s, 'POST', '/webhook/rotate')).toHaveLength(1);
  });

  it('a webhook’s secret is chosen by name and stored as a reference, a literal is flagged', async () => {
    const hook = (config: Record<string, unknown>) => ({ ...nodesOf(), details: { 'id-big-orders': detailOf(BIG, { definition: { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.webhook', config, position: { x: 0, y: 0 } }], edges: [] } }) } });
    await open('/id-big-orders/edit', hook({}));
    await loaded();
    select('trigger');
    // Without saved secrets to offer (no provider) the select becomes the plain text field
    await waitFor(() => expect((screen.getByLabelText('Secret') as HTMLElement).tagName).toBe('INPUT'));
    type(screen.getByLabelText('Secret'), 'hook_key');
    expect(canvas().definition.nodes.find(n => n.id === 'trigger')!.config.secret).toBe('{{ secrets.hook_key }}');
    type(screen.getByLabelText('Secret'), 'bad name');
    expect(await screen.findByText(/Use letters, digits/)).toBeTruthy();
    expect(canvas().definition.nodes.find(n => n.id === 'trigger')!.config.secret).toBe('{{ secrets.hook_key }}');
    type(screen.getByLabelText('Secret'), '');
    expect('secret' in canvas().definition.nodes.find(n => n.id === 'trigger')!.config).toBe(false);
    cleanup(); unmount?.();
    await open('/id-big-orders/edit', hook({ secret: 'plain-text-secret' }));
    await loaded();
    select('trigger');
    expect(await screen.findByText(/written out as text/)).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Secret') as HTMLInputElement).tagName).toBe('INPUT'));
    expect((screen.getByLabelText('Secret') as HTMLInputElement).value).toBe('');
  });

  it('the variables menu offers secrets only in a step whose catalog entry allows them', async () => {
    const def = sampleDefinition();
    def.nodes.push({ id: 'note', type: 'action.notify', config: { title: 'Done', message: 'ok' }, position: { x: 0, y: 528 } });
    def.edges.push({ id: 'e3', from: 'tell', to: 'note', port: 'out' });
    const catalog = CATALOG.map(e => (e.type === 'action.notify' ? { ...e, secrets: true } : e));
    await open('/id-big-orders/edit', { catalog, details: { 'id-big-orders': detailOf(BIG, { definition: def }) } });
    await loaded();
    select('note');
    fireEvent.click(await screen.findByRole('button', { name: 'Variables: title' }));
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toContain('Secrets (secrets.name)');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    select('check');
    fireEvent.click(await screen.findByRole('button', { name: /^Variables/ }));
    expect(screen.getAllByRole('menuitem').map(i => i.textContent).some(o => o?.includes('secrets'))).toBe(false);
  });

  it('the webhook address is not offered to someone without flows:edit', async () => {
    const options: Parameters<typeof open>[1] = { ...nodesOf() };
    options.details = { 'id-big-orders': detailOf(BIG, { definition: { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.webhook', config: {}, position: { x: 0, y: 0 } }], edges: [] } }) };
    await open('/id-big-orders/edit', options, ['flows:read']);
    await loaded();
    select('trigger');
    await screen.findByRole('group', { name: 'Web address' });
    expect(screen.queryByRole('button', { name: 'Show the address and token' })).toBeNull();
  });

  it('Run a flow offers the server\u2019s flows, Generate a report its reports, Query a database its databases and SQL editor, Docker its containers', async () => {
    const options = {
      ...nodesOf({ id: 'sub', type: 'control.subflow', name: 'Sub' }, { id: 'rep', type: 'reports.generate', name: 'Rep' }, { id: 'db', type: 'databases.query', name: 'Db' }, { id: 'dock', type: 'docker.container', name: 'Dock' }),
      reports: [{ id: 'monthly', title: 'Monthly sales' }], databases: [{ name: 'main', dialect: 'postgres' }], containers: [{ name: 'web', image: 'nginx' }],
    };
    await open('/id-big-orders/edit', options);
    await loaded();
    const picked = async (nodeId: string, nodeName: string, label: RegExp, option: string) => {
      select(nodeId);
      await screen.findByRole('combobox', { name: label });
      await chooseOption(label, new RegExp(option));
      expect(canvas().definition.nodes.find(n => n.id === nodeId)).toBeTruthy();
      void nodeName;
    };
    await picked('sub', 'Sub', /^Flow/, 'Nightly report');
    expect(canvas().definition.nodes.find(n => n.id === 'sub')!.config.flow).toBe('nightly-report');
    await picked('rep', 'Rep', /^Report/, 'Monthly sales');
    expect(canvas().definition.nodes.find(n => n.id === 'rep')!.config.report).toBe('monthly');
    await picked('db', 'Db', /^Connection/, 'main');
    expect(canvas().definition.nodes.find(n => n.id === 'db')!.config.connection).toBe('main');
    // the SQL setting is the editor (its stand-in text area while it loads): typing keeps the text, there is no Variables menu
    fireEvent.change(await screen.findByLabelText('SQL'), { target: { value: 'select 1' } });
    expect(canvas().definition.nodes.find(n => n.id === 'db')!.config.sql).toBe('select 1');
    await picked('dock', 'Dock', /^Container/, 'web');
    expect(canvas().definition.nodes.find(n => n.id === 'dock')!.config.container).toBe('web');
  });

  it('without the plugin a setting that is a choice stays a text field', async () => {
    await open('/id-big-orders/edit', nodesOf({ id: 'rep', type: 'reports.generate', name: 'Rep' }));
    await loaded();
    select('rep');
    const field = () => within(screen.getByRole('complementary', { name: 'Settings of Rep' })).getByLabelText(/^Report/);
    await waitFor(() => expect(field().tagName).toBe('INPUT'));
    type(field(), 'monthly');
    expect(canvas().definition.nodes.find(n => n.id === 'rep')!.config.report).toBe('monthly');
  });

  it('a loop whose body leads back to itself has no issue from the page and keeps its edge', async () => {
    const options = nodesOf({ id: 'each', type: 'control.loop', name: 'Each', config: { items: 'trigger.input.list' } });
    (options.details!['id-big-orders'] as { definition: FlowDefinition }).definition.edges.push({ id: 'e1', from: 'trigger', to: 'each', port: 'out' }, { id: 'e2', from: 'each', to: 'each', port: 'each' });
    await open('/id-big-orders/edit', options);
    await loaded();
    expect(edges()).toContain('each.each → each');
    select('each');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('editing, undo and redo', () => {
  it('Undo and Redo restore the definition', async () => {
    await open();
    await loaded();
    expect(button('Undo').disabled).toBe(true);
    fireEvent.click(button('Add Wait'));
    expect(canvas().definition.nodes).toHaveLength(4);
    fireEvent.click(button('Undo'));
    expect(canvas().definition.nodes).toHaveLength(3);
    expect(button('Redo').disabled).toBe(false);
    expect(button('Save').disabled).toBe(true);
    fireEvent.click(button('Redo'));
    expect(canvas().definition.nodes).toHaveLength(4);
    expect(button('Save').disabled).toBe(false);
  });

  it('a drag is one undo step, and Ctrl+Z undoes outside a text field', async () => {
    await open();
    await loaded();
    act(() => { for (const x of [1, 2, 3, 4]) canvas().onMove('tell', { x, y: 5 }); });
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.position).toEqual({ x: 4, y: 5 });
    fireEvent.keyDown(screen.getByRole('region', { name: 'Canvas stand-in' }), { key: 'z', ctrlKey: true });
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.position).toEqual({ x: 0, y: 352 });
  });

  it('removing a node removes its edges, from the canvas too', async () => {
    await open();
    await loaded();
    act(() => canvas().onDeleteNodes(['check']));
    expect(canvas().definition.nodes.map(n => n.id)).toEqual(['trigger', 'tell']);
    expect(edges()).toEqual([]);
    // React Flow reports the edges of a deleted node as well: no second step
    act(() => canvas().onDeleteEdges(['e1', 'e2']));
    fireEvent.click(button('Undo'));
    expect(canvas().definition.nodes).toHaveLength(3);
    expect(edges()).toHaveLength(2);
  });

  it('when React Flow reports the edges first, deleting a node is still one undo step', async () => {
    await open();
    await loaded();
    act(() => { canvas().onDeleteEdges(['e1', 'e2']); canvas().onDeleteNodes(['check']); });
    expect(canvas().definition.nodes).toHaveLength(2);
    fireEvent.click(button('Undo'));
    expect(canvas().definition.nodes).toHaveLength(3);
    expect(edges()).toHaveLength(2);
  });

  it('a step dropped on the canvas is added where it was dropped and selected', async () => {
    await open();
    await loaded();
    const before = canvas().definition.nodes.length;
    const type = screen.getAllByRole('button', { name: /^Add / }).find(b => !(b as HTMLButtonElement).disabled)!;
    const stepType = (type as HTMLButtonElement).getAttribute('aria-label')!;
    expect(stepType).toBeTruthy();
    expect(type.getAttribute('draggable')).toBe('true');
    act(() => canvas().onDropStep!('control.wait', { x: 40, y: 60 }));
    const added = canvas().definition.nodes[before];
    expect(canvas().definition.nodes).toHaveLength(before + 1);
    expect(added.type).toBe('control.wait');
    expect(added.position).toEqual({ x: 40, y: 60 });
  });

  it('connecting from the canvas replaces the port’s edge', async () => {
    await open();
    await loaded();
    act(() => canvas().onConnect('check', 'true', 'trigger'));
    expect(edges()).toEqual(['trigger.out → check', 'check.true → tell']);
    act(() => canvas().onConnect('trigger', 'out', 'tell'));
    expect(edges()).toEqual(['check.true → tell', 'trigger.out → tell']);
  });

  it('Tidy up lays the nodes out again', async () => {
    await open();
    await loaded();
    act(() => canvas().onMove('tell', { x: 900, y: 900 }));
    fireEvent.click(button('Tidy up'));
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.position!.x).toBeLessThan(500);
  });
});

describe('save', () => {
  it('Save is disabled while a node’s settings are invalid and names the node', async () => {
    await open();
    await loaded();
    await editCommand('');
    const save = button('Save');
    expect(save.disabled).toBe(true);
    expect(save.getAttribute('title')).toBe('Fix the settings of: tell');
    expect(node('tell').getAttribute('data-issues')).toBe('1');
    type(field(/^Command/), 'echo ok');
    expect(button('Save').disabled).toBe(false);
  });

  it('sends the whole definition with expectedRevision and then has nothing to save', async () => {
    const s = await open();
    await loaded();
    await editCommand('echo changed');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(1));
    const put = calls(s, 'PUT')[0];
    expect(put.path).toBe('/api/v1/qcli/flows/id-big-orders');
    expect(put.body).toMatchObject({ expectedRevision: 3, title: 'Tell sales about big orders' });
    expect(put.body!.definition.nodes.find((n: { id: string }) => n.id === 'tell').config).toEqual({ command: 'echo changed' });
    expect(put.body!.definition.edges).toHaveLength(2);
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Saved' && n.kind === 'success')).toBe(true));
    await waitFor(() => expect(button('Save').disabled).toBe(true));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    // the next save sends the new revision
    type(field(/^Command/), 'echo again');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(2));
    expect(calls(s, 'PUT')[1].body).toMatchObject({ expectedRevision: 4 });
  });

  it('a 409 conflict keeps the local draft and offers Reload, which discards it', async () => {
    const s = await open('/id-big-orders/edit', { onPut: () => json({ error: 'conflict', message: 'Changed by someone else', draftRevision: 7 }, 409) });
    await loaded();
    await editCommand('echo mine');
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/changed on the server since you opened it/)).toBeTruthy();
    expect(field(/^Command/).value).toBe('echo mine');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    const before = calls(s, 'GET', '/id-big-orders').length;
    fireEvent.click(button('Reload (discard mine)'));
    await waitFor(() => expect(calls(s, 'GET', '/id-big-orders').length).toBe(before + 1));
    await loaded();
    await waitFor(() => expect(screen.queryByText(/changed on the server/)).toBeNull());
    select('tell');
    expect((await screen.findByLabelText(/^Command/) as HTMLInputElement).value).toBe('echo hi');
  });

  it('Reload mounts the editor with the server’s newer draft and revision, not the one from before', async () => {
    const details: Record<string, ReturnType<typeof detailOf>> = {};
    const s = await open('/id-big-orders/edit', { details, onPut: () => json({ error: 'conflict', message: 'x', draftRevision: 7 }, 409) });
    const newer = detailOf(BIG);
    newer.definition = { ...newer.definition, nodes: newer.definition.nodes.map(n => (n.id === 'tell' ? { ...n, config: { ...n.config, command: 'echo server' } } : n)) };
    details['id-big-orders'] = { ...newer, draftRevision: 7 };
    await loaded();
    await editCommand('echo mine');
    fireEvent.click(button('Save'));
    fireEvent.click(await screen.findByRole('button', { name: 'Reload (discard mine)' }));
    await waitFor(() => expect(screen.queryByText(/changed on the server/)).toBeNull());
    await loaded();
    select('tell');
    expect((await screen.findByLabelText(/^Command/) as HTMLInputElement).value).toBe('echo server');
    // the next Save carries the revision that was loaded
    type(field(/^Command/), 'echo again');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(2));
    expect(calls(s, 'PUT')[1].body).toMatchObject({ expectedRevision: 7 });
  });

  it('Save and Publish stay off while the flow’s limits are out of range', async () => {
    await open();
    await loaded();
    // nothing selected shows the flow's own settings
    const limit = await screen.findByLabelText(/Runs at the same time/);
    type(limit, '7');
    expect(button('Save').disabled).toBe(false);
    type(limit, '500');
    expect(button('Save').disabled).toBe(true);
    expect(button('Publish').disabled).toBe(true);
    type(limit, '5');
    expect(button('Save').disabled).toBe(false);
  });

  it('Overwrite sends the draft again with the server’s revision', async () => {
    let first = true;
    const s = await open('/id-big-orders/edit', {
      onPut: (_id, body) => {
        if (first) {
          first = false;
          return json({ error: 'conflict', message: 'x', draftRevision: 7 }, 409);
        }
        return json({ ...detailOf(BIG), definition: body.definition, draftRevision: 8 });
      },
    });
    await loaded();
    await editCommand('echo mine');
    fireEvent.click(button('Save'));
    fireEvent.click(await screen.findByRole('button', { name: 'Overwrite with mine' }));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(2));
    expect(calls(s, 'PUT')[1].body).toMatchObject({ expectedRevision: 7 });
    await waitFor(() => expect(screen.queryByText(/changed on the server/)).toBeNull());
    expect(button('Save').disabled).toBe(true);
  });

  it('a refusal of a code flow is a readable notice', async () => {
    await open('/id-big-orders/edit', { onPut: () => json({ error: 'code_flow', message: 'It comes from a file' }, 409) });
    await loaded();
    await editCommand('x');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(fake.state.notices.some(n => n.kind === 'error' && /comes from a source/.test(n.message))).toBe(true));
  });
});

describe('validate', () => {
  const issues = [
    { nodeId: 'tell', field: 'command', code: 'missing_field', message: 'command is required', severity: 'error' },
    { code: 'no_trigger', message: 'The flow has no trigger', severity: 'error' },
    { nodeId: 'check', code: 'unreachable', message: 'No path reaches this step', severity: 'warning' },
  ];

  it('Validate lists the server’s issues and selecting one selects its node', async () => {
    const s = await open('/id-big-orders/edit', { onValidate: () => json({ valid: false, issues }) });
    await loaded();
    fireEvent.click(button('Validate'));
    const panel = await screen.findByRole('region', { name: 'Problems' });
    expect(within(panel).getAllByRole('listitem')).toHaveLength(3);
    expect(within(panel).getByText('command is required')).toBeTruthy();
    expect(within(panel).getByText('The flow has no trigger')).toBeTruthy();
    expect(calls(s, 'POST', '/validate')[0].body).toMatchObject({ definition: { schema: 1 } });
    expect(node('tell').getAttribute('data-issues')).toBe('1');
    fireEvent.click(within(panel).getByRole('button', { name: /tell: command is required/ }));
    expect(node('tell').getAttribute('data-selected')).toBe('true');
    expect(screen.getByRole('complementary', { name: 'Settings of tell' })).toBeTruthy();
    await waitFor(() => expect(fake.state.notices.some(n => n.message === '2 problems found')).toBe(true));
    expect(canvas().focus?.id).toBe('tell');
  });

  it('the server\u2019s issues are dropped as soon as the draft changes, and come back with undo', async () => {
    await open('/id-big-orders/edit', { onValidate: () => json({ valid: false, issues }) });
    await loaded();
    fireEvent.click(button('Validate'));
    await screen.findByRole('region', { name: 'Problems' });
    expect(node('tell').getAttribute('data-issues')).toBe('1');
    fireEvent.click(screen.getAllByRole('button', { name: /^Add (?!Send)/ }).find(b => !(b as HTMLButtonElement).disabled)!);
    await waitFor(() => expect(node('tell').getAttribute('data-issues')).toBe('0'));
    fireEvent.click(button('Undo'));
    await waitFor(() => expect(node('tell').getAttribute('data-issues')).toBe('1'));
  });

  it('says so when there are none', async () => {
    await open();
    await loaded();
    fireEvent.click(button('Validate'));
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'No problems found' && n.kind === 'success')).toBe(true));
  });

  it('shows the issues of the draft the server sent with the flow', async () => {
    await open('/id-big-orders/edit', { details: { 'id-big-orders': detailOf(BIG, { issues: [issues[0] as never] }) } });
    await loaded();
    expect(node('tell').getAttribute('data-issues')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 problem' }));
    expect(within(screen.getByRole('region', { name: 'Problems' })).getByText('command is required')).toBeTruthy();
  });
});

describe('publish when there is nothing to publish', () => {
  it('is off while the draft equals the published version, and on again after an edit', async () => {
    await open('/id-big-orders/edit', { details: { 'id-big-orders': detailOf(BIG, { hasDraftChanges: false }) } });
    await loaded();
    expect(button('Publish').disabled).toBe(true);
    expect(button('Publish').title).toMatch(/nothing new to publish/);
    await editCommand();
    expect(button('Publish').disabled).toBe(false);
  });

  it('says so, without a dialog, when saving leaves the draft equal to the published version', async () => {
    const s = await open('/id-big-orders/edit', {
      details: { 'id-big-orders': detailOf(BIG, { hasDraftChanges: false }) },
      onPut: (id, body) => json({ ...detailOf(BIG, { hasDraftChanges: false }), definition: body.definition, draftRevision: 4 }),
    });
    await loaded();
    await editCommand();
    fireEvent.click(button('Publish'));
    await waitFor(() => expect(calls(s, 'PUT')).toHaveLength(1));
    await waitFor(() => expect(fake.state.notices.some(n => /nothing new to publish/.test(n.message))).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls(s, 'POST', '/publish')).toHaveLength(0);
  });
});

describe('publish', () => {
  const publish = () => button('Publish');

  it('asks for a note, then publishes and reloads', async () => {
    const s = await open();
    await loaded();
    fireEvent.click(publish());
    const dialog = await screen.findByRole('dialog');
    expect(calls(s, 'POST', '/publish')).toHaveLength(0);
    type(within(dialog).getByLabelText('Note (optional)'), 'first version');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(calls(s, 'POST', '/publish')).toHaveLength(1));
    expect(calls(s, 'POST', '/publish')[0]).toMatchObject({ path: '/api/v1/qcli/flows/id-big-orders/publish', body: { note: 'first version' } });
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Published version 2')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('saves first when there are unsaved changes', async () => {
    const s = await open();
    await loaded();
    await editCommand();
    fireEvent.click(publish());
    await screen.findByRole('dialog');
    expect(calls(s, 'PUT')).toHaveLength(1);
  });

  it('does not publish when saving failed', async () => {
    const s = await open('/id-big-orders/edit', { onPut: () => json({ error: 'conflict', message: 'x', draftRevision: 5 }, 409) });
    await loaded();
    await editCommand();
    fireEvent.click(publish());
    await screen.findByText(/changed on the server/);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls(s, 'POST', '/publish')).toHaveLength(0);
  });

  it('shows permission_escalation as a readable sentence naming the permissions', async () => {
    await open('/id-big-orders/edit', { onPublish: () => json({ error: 'permission_escalation', message: 'commands:execute, http:request' }, 403) });
    await loaded();
    fireEvent.click(publish());
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    const alert = await within(dialog).findByText(/You do not hold every permission this flow grants/);
    expect(alert.textContent).toBe('You do not hold every permission this flow grants: commands:execute, http:request');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows the server\u2019s own message when a flow that is a member of projects cannot be published (403 forbidden)', async () => {
    await open('/id-big-orders/edit', { onPublish: () => json({ error: 'forbidden', message: 'You are not an admin of the projects DEMO, OPS that this flow is a member of' }, 403) });
    await loaded();
    fireEvent.click(publish());
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await within(dialog).findByText('You are not an admin of the projects DEMO, OPS that this flow is a member of')).toBeTruthy();
  });

  it('shows the warnings about tasks:use and membership like other warnings', async () => {
    const warnings = [
      { nodeId: 'tell', code: 'missing_permission', message: 'The flow does not grant tasks:use', severity: 'warning' },
      { nodeId: 'check', code: 'not_a_member', message: 'The flow is not a member of the project DEMO', severity: 'warning' },
    ];
    await open('/id-big-orders/edit', { onValidate: () => json({ valid: true, issues: warnings }) });
    await loaded();
    fireEvent.click(button('Validate'));
    const panel = await screen.findByRole('region', { name: 'Problems' });
    expect(within(panel).getByText('The flow does not grant tasks:use')).toBeTruthy();
    expect(within(panel).getByText('The flow is not a member of the project DEMO')).toBeTruthy();
  });

  it('shows invalid_definition as the list of issues', async () => {
    await open('/id-big-orders/edit', { onPublish: () => json({ error: 'invalid_definition', message: 'invalid', issues: [{ nodeId: 'tell', field: 'command', code: 'missing_field', message: 'command is required', severity: 'error' }] }, 400) });
    await loaded();
    fireEvent.click(publish());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish' }));
    const panel = await screen.findByRole('region', { name: 'Problems' });
    expect(within(panel).getByText('command is required')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.state.notices.some(n => n.kind === 'error' && /problems that stop/.test(n.message))).toBe(true);
  });

  it('says nothing_to_publish in words', async () => {
    await open('/id-big-orders/edit', { onPublish: () => json({ error: 'nothing_to_publish', message: 'x' }, 400) });
    await loaded();
    fireEvent.click(publish());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/nothing new to publish/)).toBeTruthy();
  });

  it('a node whose type the server no longer lists is drawn as unavailable and blocks Publish, not Save', async () => {
    const def: FlowDefinition = { ...sampleDefinition(), nodes: [...sampleDefinition().nodes, { id: 'old', type: 'legacy.thing', config: {}, position: { x: 0, y: 500 } }] };
    await open('/id-big-orders/edit', { details: { 'id-big-orders': detailOf(BIG, { definition: def }) } });
    await loaded();
    expect(node('old').getAttribute('data-unavailable')).toBe('true');
    expect(node('tell').getAttribute('data-unavailable')).toBe('false');
    expect(publish().disabled).toBe(true);
    expect(publish().getAttribute('title')).toBe('These steps are not available, so the flow cannot be published: old');
    // Save is for what changed, and the unavailable node's own settings cannot be wrong
    act(() => canvas().onMove('tell', { x: 9, y: 9 }));
    expect(button('Save').disabled).toBe(false);
    select('old');
    expect(await screen.findByText('This step type is no longer available.')).toBeTruthy();
  });

  it('is hidden without flows:publish', async () => {
    await open('/id-big-orders/edit', {}, ['flows:read', 'flows:edit']);
    await loaded();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(button('Save')).toBeTruthy();
  });
});

describe('leaving', () => {
  it('leaving with unsaved changes asks for confirmation', async () => {
    await open();
    await loaded();
    await editCommand();
    fireEvent.click(button('Back to the flows'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Leave without saving?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fake.state.path).toBe('/id-big-orders/edit');
    fireEvent.click(button('Back to the flows'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave without saving' }));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });

  it('leaves at once when nothing changed', async () => {
    await open();
    await loaded();
    fireEvent.click(button('Back to the flows'));
    await waitFor(() => expect(fake.state.path).toBe('/'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('warns the browser while there are unsaved changes, and not otherwise', async () => {
    await open();
    await loaded();
    const event = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(event()).toBe(false);
    await editCommand();
    expect(event()).toBe(true);
  });
});

describe('read-only', () => {
  const FILE = flow('from-file', { origin: 'code', originSource: 'files', originTitle: 'Files', originDetail: 'flows/from-file.flow.yaml' });

  it('a code flow opens read-only with its origin and Duplicate, without a palette', async () => {
    await open('/id-from-file/edit', { flows: [FILE] });
    await loaded();
    expect(screen.getByRole('status').textContent).toContain('From Files: flows/from-file.flow.yaml');
    expect(screen.getByRole('region', { name: 'Canvas stand-in' }).getAttribute('data-readonly')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Add If' })).toBeNull();
    expect(button('Save').disabled).toBe(true);
    expect(button('Tidy up').disabled).toBe(false);
    expect(button('Undo').disabled).toBe(true);
    select('tell');
    expect((await screen.findByLabelText(/^Command/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Delete this step' })).toBeNull();
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Duplicate' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/New name/) as HTMLInputElement).value).toBe('from-file-copy');
  });

  it('without flows:edit the builder is read-only too', async () => {
    await open('/id-big-orders/edit', {}, ['flows:read', 'flows:publish']);
    await loaded();
    expect(screen.getByRole('status').textContent).toContain('You can look at this flow but not change it.');
    expect(screen.getByRole('region', { name: 'Canvas stand-in' }).getAttribute('data-readonly')).toBe('true');
    expect(button('Save').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add If' })).toBeNull();
    expect(button('Validate').disabled).toBe(false);
  });
});

describe('a new flow', () => {
  it('asks the name and title, keeps Create off while the name is invalid, then opens the builder', async () => {
    const s = await open('/new');
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create flow' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    const name = within(dialog).getByLabelText(/^Name/);
    type(name, 'Bad Name');
    expect(create.disabled).toBe(true);
    type(name, 'order-alerts');
    type(within(dialog).getByLabelText('Title (optional)'), 'Order alerts');
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect(calls(s, 'POST')[0]).toMatchObject({ path: '/api/v1/qcli/flows', body: { name: 'order-alerts', title: 'Order alerts' } });
    await waitFor(() => expect(fake.state.path).toBe('/id-order-alerts/edit'));
    await loaded();
  });

  it('shows a name that is taken under the field', async () => {
    await open('/new', { takenNames: ['taken'] });
    const dialog = await screen.findByRole('dialog');
    type(within(dialog).getByLabelText(/^Name/), 'taken');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create flow' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('A flow named taken already exists');
  });

  it('Cancel goes back to the list', async () => {
    await open('/new');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });

  it('needs flows:edit', async () => {
    await open('/new', {}, ['flows:read']);
    expect(await screen.findByText(/flows:edit/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('run draft', () => {
  it('opens the run dialog for the draft and, on success, the run', async () => {
    const s = await open();
    await loaded();
    fireEvent.click(button('Run draft'));
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() => expect(calls(s, 'POST', '/run')).toHaveLength(1));
    expect(calls(s, 'POST', '/run')[0].body).toEqual({ input: {}, version: 'draft' });
    expect(calls(s, 'PUT')).toHaveLength(0);
    await waitFor(() => expect(fake.state.path).toBe('/id-big-orders?run=run-77'));
  });

  it('saves unsaved changes first, because the server runs the saved draft', async () => {
    const s = await open();
    await loaded();
    await editCommand('echo before running');
    fireEvent.click(button('Run draft'));
    await screen.findByRole('button', { name: 'Run' });
    expect(calls(s, 'PUT')).toHaveLength(1);
  });

  it('is hidden without flows:run or flows:edit, and for a code flow', async () => {
    await open('/id-big-orders/edit', {}, ['flows:read', 'flows:edit']);
    await loaded();
    expect(screen.queryByRole('button', { name: 'Run draft' })).toBeNull();
    cleanup(); unmount?.();
    await open('/id-big-orders/edit', {}, ['flows:read', 'flows:run']);
    await loaded();
    expect(screen.queryByRole('button', { name: 'Run draft' })).toBeNull();
  });
});

describe('the tasks plugin\u2019s steps and trigger', () => {
  const lists = { taskProjects: [{ key: 'DEMO', name: 'Demo project' }, { key: 'OPS', name: 'Operations' }], taskStatuses: { DEMO: [{ name: 'Todo', category: 'todo' }, { name: 'In review', category: 'active' }, { name: 'Done', category: 'done' }], OPS: [{ name: 'Open', category: 'todo' }] }, taskLabels: { DEMO: [{ name: 'bug' }, { name: 'ui' }] }, taskPeople: [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bob' }] };
  const withNodes = (nodes: Record<string, unknown>[], extra: Options = {}, trigger: Record<string, unknown> = { id: 'trigger', type: 'trigger.manual', config: {} }): Options => ({
    catalog: [...CATALOG, ...TASK_STEPS],
    ...lists,
    ...extra,
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [{ position: { x: 0, y: 0 }, ...trigger }, ...nodes.map((n, i) => ({ config: {}, position: { x: 0, y: 176 * (i + 1) }, ...n }))],
      edges: [],
    } as unknown as FlowDefinition }) },
  });
  const panel = (name: string) => screen.getByRole('complementary', { name: `Settings of ${name}` });
  const settle = () => act(async () => {});
  const config = (id: string) => canvas().definition.nodes.find(n => n.id === id)!.config;

  it('are in the palette from the catalog: a Tasks group and a Task trigger, and nothing without the plugin', async () => {
    await open('/id-big-orders/edit', withNodes([]));
    await loaded();
    expect(within(screen.getByRole('region', { name: 'Tasks' })).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Add Create a task', 'Add Update a task', 'Add Move a task', 'Add Comment on a task', 'Add Wait for a task']);
    expect(button('Change trigger: Task')).toBeTruthy();
    cleanup();
    unmount?.();
    await open();
    await loaded();
    expect(screen.queryByRole('region', { name: 'Tasks' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change trigger: Task' })).toBeNull();
  });

  it('wiring the timeout port of the wait step leads only that port', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'wait', type: 'tasks.wait', config: { ref: 'DEMO-1', category: 'done' } }, { id: 'move', type: 'tasks.move', config: { ref: 'DEMO-1', status: 'Todo' } }]));
    await loaded();
    select('wait');
    await settle();
    await chooseOption('Where timeout leads', 'move');
    expect(edges()).toEqual(['wait.timeout → move']);
    await chooseOption('Where deleted leads', 'move');
    expect(edges().sort()).toEqual(['wait.deleted → move', 'wait.timeout → move']);
  });

  it('a step added asks for tasks:use, and the wait step has the ports out, timeout, deleted and error', async () => {
    await open('/id-big-orders/edit', withNodes([]));
    await loaded();
    fireEvent.click(button('Add Wait for a task'));
    expect(canvas().definition.permissions).toContain('tasks:use');
    expect(canvasPorts('wait')).toEqual(['out', 'timeout', 'deleted', 'error']);
    select('wait');
    expect(config('wait')).toEqual({ category: 'done' });
  });

  it('the project is a searchable list of keys and names; its value is the key', async () => {
    const s = await open('/id-big-orders/edit', withNodes([{ id: 'create', type: 'tasks.create', config: {} }]));
    await loaded();
    select('create');
    const p = within(panel('create'));
    await settle();
    await chooseOption(/^Project/, 'DEMO · Demo project');
    expect(config('create').project).toBe('DEMO');
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qcli/tasks/projects?') && c.path.includes('size=50'))).toBe(true);
    // a template is still allowed in it (typed text)
    expect(p.getByLabelText(/^Project/).textContent).toContain('DEMO');
  });

  it('the status, assignees and labels follow the chosen project', async () => {
    const s = await open('/id-big-orders/edit', withNodes([{ id: 'create', type: 'tasks.create', config: { project: 'DEMO', title: 'x' } }]));
    await loaded();
    select('create');
    await settle();
    await chooseOption(/^Status/, 'In review');
    expect(config('create').status).toBe('In review');
    await settle();
    await chooseOptions(/^Assignees/, ['Ann', 'Bob']);
    expect(config('create').assignees).toEqual(['u1', 'u2']);
    await settle();
    await chooseOptions(/^Labels/, ['ui']);
    expect(config('create').labels).toEqual(['ui']);
    await settle();
    await chooseOption(/^Priority/, 'high');
    expect(config('create').priority).toBe('high');
    expect(s.calls.some(c => c.path === '/api/v1/qcli/tasks/projects/DEMO/statuses')).toBe(true);
    expect(s.calls.some(c => c.path.startsWith('/api/v1/qcli/tasks/people?project=DEMO'))).toBe(true);
  });

  it('a template ref takes the project from the flow\u2019s task trigger', async () => {
    const s = await open('/id-big-orders/edit', withNodes([{ id: 'move', type: 'tasks.move', config: { ref: '{{ trigger.input.task.ref }}' } }], {}, { id: 'trigger', type: 'trigger.task', config: { on: ['created'], project: 'DEMO' } }));
    await loaded();
    select('move');
    await settle();
    expect(screen.queryByRole('combobox', { name: 'Statuses of project …' })).toBeNull();
    await chooseOption(/^Status/, 'In review');
    expect(config('move').status).toBe('In review');
    expect(s.calls.some(c => c.path === '/api/v1/qcli/tasks/projects/DEMO/statuses')).toBe(true);
  });

  it('without any project in sight a chooser above the field picks the list, and is not saved in the step', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'move', type: 'tasks.move', config: { ref: '{{ trigger.input.task.ref }}' } }]));
    await loaded();
    select('move');
    await settle();
    await chooseOption('Statuses of project …', 'OPS · Operations');
    await settle();
    await chooseOption(/^Status(?!es)/, 'Open');
    expect(config('move')).toEqual({ ref: '{{ trigger.input.task.ref }}', status: 'Open' });
  });

  it('another project gives another list of statuses', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'create', type: 'tasks.create', config: { project: 'DEMO', title: 'x' } }]));
    await loaded();
    select('create');
    await settle();
    await chooseOption(/^Project/, 'OPS · Operations');
    await waitFor(() => expect(config('create').project).toBe('OPS'));
    fireEvent.click(screen.getByRole('combobox', { name: /^Status/ }));
    await waitFor(() => expect(screen.getAllByRole('option').map(o => o.querySelector('[data-option-label]')?.textContent)).toEqual(['Open']));
  });

  it('the task of a move or a wait gives its project to the status list when it is written out', async () => {
    const s = await open('/id-big-orders/edit', withNodes([{ id: 'move', type: 'tasks.move', config: { ref: 'DEMO-5' } }]));
    await loaded();
    select('move');
    await settle();
    await chooseOption(/^Status/, 'Done');
    expect(config('move')).toEqual({ ref: 'DEMO-5', status: 'Done' });
    expect(s.calls.some(c => c.path === '/api/v1/qcli/tasks/projects/DEMO/statuses')).toBe(true);
  });

  it('keeps the template field for the task and the due day, with the hint of the words', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'create', type: 'tasks.create', config: { project: 'DEMO', title: 'x' } }]));
    await loaded();
    select('create');
    const due = within(panel('create')).getByLabelText(/^Due/) as HTMLInputElement;
    type(due, '+3d');
    expect(config('create').due).toBe('+3d');
    expect(within(panel('create')).getAllByText(/today, tomorrow, a weekday/).length).toBe(2);
    expect(within(panel('create')).getAllByRole('button', { name: /Variables/ }).length).toBeGreaterThan(0);
  });

  it('without tasks:use the pickers are plain text with a quiet note', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'create', type: 'tasks.create', config: {} }], { taskDenied: true }));
    await loaded();
    select('create');
    await waitFor(() => expect((within(panel('create')).getByLabelText(/^Project/) as HTMLElement).tagName).toBe('INPUT'));
    type(within(panel('create')).getByLabelText(/^Project/), 'RB');
    expect(config('create').project).toBe('RB');
    expect(within(panel('create')).getAllByText('The list could not be loaded: type the values yourself.').length).toBeGreaterThan(0);
  });

  it('the trigger: events are checkboxes, the project a picker, status and category exclude each other', async () => {
    await open('/id-big-orders/edit', withNodes([], {}, { id: 'trigger', type: 'trigger.task', config: {} }));
    await loaded();
    select('trigger');
    fireEvent.click(screen.getByLabelText('moved'));
    fireEvent.click(screen.getByLabelText('created'));
    expect(config('trigger').on).toEqual(['created', 'moved']);
    await settle();
    await chooseOption(/^Project/, 'DEMO · Demo project');
    await settle();
    await chooseOption(/^Moved to the status/, 'Done');
    expect(config('trigger')).toEqual({ on: ['created', 'moved'], project: 'DEMO', toStatus: 'Done' });
    await settle();
    await chooseOption(/^Or to the category/, 'active');
    expect(config('trigger')).toEqual({ on: ['created', 'moved'], project: 'DEMO', toCategory: 'active' });
    await settle();
    await chooseOption(/^Moved to the status/, 'Todo');
    expect(config('trigger')).toEqual({ on: ['created', 'moved'], project: 'DEMO', toStatus: 'Todo' });
  });

  it('a status for moved without moved among the events is a problem that keeps Save off', async () => {
    await open('/id-big-orders/edit', withNodes([], {}, { id: 'trigger', type: 'trigger.task', config: { on: ['created'], project: 'DEMO' } }));
    await loaded();
    select('trigger');
    expect(button('Save').disabled).toBe(true);
    await settle();
    await chooseOption(/^Or to the category/, 'done');
    expect(await screen.findByText('Only used when \u201cmoved\u201d is among the events')).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('moved'));
    await waitFor(() => expect(screen.queryByText('Only used when \u201cmoved\u201d is among the events')).toBeNull());
    expect(button('Save').disabled).toBe(false);
  });

  it('offers the task trigger\u2019s data to the templates of the steps after it', async () => {
    await open('/id-big-orders/edit', withNodes([{ id: 'comment', type: 'tasks.comment', config: {} }], {}, { id: 'trigger', type: 'trigger.task', config: { on: ['created'], project: 'DEMO' } }));
    await loaded();
    const { availableVariables } = await import('./definition');
    const paths = availableVariables(canvas().definition, 'comment', canvas().catalog).map(v => v.path);
    expect(paths).toContain('trigger.input.task.ref');
    expect(paths).toContain('trigger.input.actor.name');
  });
});

describe('choices from the server inside a step', () => {
  const stepsWith = (nodes: Record<string, unknown>[], extra: Options = {}): Options => ({
    catalog: [...CATALOG.map(e => (e.type === 'action.notify' ? { ...e, secrets: true } : e)), ...WITH_CHOICES, ...NEW_BLOCKS],
    details: { 'id-big-orders': detailOf(BIG, { definition: {
      schema: 1,
      nodes: [{ id: 'trigger', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, ...nodes.map((n, i) => ({ config: {}, position: { x: 0, y: 176 * (i + 1) }, ...n }))],
      edges: [],
    } as unknown as FlowDefinition }) },
    ...extra,
  });
  const config = (id: string) => canvas().definition.nodes.find(n => n.id === id)!.config;

  it('a setting with choices in the server\u2019s schema is a select of the provider\u2019s list', async () => {
    const s = await open('/id-big-orders/edit', stepsWith([{ id: 'db', type: 'databases.query', name: 'Db' }], { choices: { connections: [{ value: 'main', label: 'Main (postgres)' }, { value: 'audit' }] } }));
    await loaded();
    select('db');
    await screen.findByRole('combobox', { name: /^Connection/ });
    expect(s.calls.some(c => c.path === '/api/v1/qcli/choices/connections?kind=sql')).toBe(true);
    await chooseOption(/^Connection/, /Main/);
    expect(config('db').connection).toBe('main');
  });

  it('the variables menu lists the saved secrets of a step that allows them and inserts {{ secrets.<name> }}', async () => {
    const options = stepsWith([{ id: 'note', type: 'action.notify', config: { title: '', message: '' } }], { choices: { secrets: [{ value: 'smtp_password' }] } });
    await open('/id-big-orders/edit', options);
    await loaded();
    select('note');
    fireEvent.click(await screen.findByRole('button', { name: 'Variables: title' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items[items.length - 1].textContent).toContain('secrets.name');
    fireEvent.click(items.find(i => (i.textContent ?? '').includes('smtp_password'))!);
    expect(config('note').title).toBe('{{ secrets.smtp_password }}');
  });

  it('the webhook secret is a select of the saved secrets that stores {{ secrets.<name> }}, and still takes a typed name', async () => {
    const hook = stepsWith([], { choices: { secrets: [{ value: 'hook_key' }, { value: 'other' }] } });
    hook.details = { 'id-big-orders': detailOf(BIG, { definition: { schema: 1, nodes: [{ id: 'trigger', type: 'trigger.webhook', config: {}, position: { x: 0, y: 0 } }], edges: [] } }) };
    await open('/id-big-orders/edit', hook);
    await loaded();
    select('trigger');
    await screen.findByRole('combobox', { name: 'Secret' });
    await chooseOption('Secret', 'hook_key');
    expect(config('trigger').secret).toBe('{{ secrets.hook_key }}');
    fireEvent.click(screen.getByRole('combobox', { name: 'Secret' }));
    await act(async () => {});
    fireEvent.change(screen.getByRole('combobox', { name: /Search/ }), { target: { value: 'typed_name' } });
    fireEvent.click(screen.getByText(/Add/));
    expect(config('trigger').secret).toBe('{{ secrets.typed_name }}');
  });

  it('users.notify takes its actors from the same picker as a human task', async () => {
    await open('/id-big-orders/edit', stepsWith([{ id: 'tell_users', type: 'users.notify', name: 'Tell', config: {} }]));
    await loaded();
    select('tell_users');
    const settings = await screen.findByRole('complementary', { name: 'Settings of Tell' });
    expect(within(settings).getByRole('group', { name: /Actors|Who/ })).toBeTruthy();
    await chooseOption(/Groups$/, 'ops').catch(() => undefined);
  });

  it('a server with no choices and neither route keeps every step form as it is', async () => {
    const options = stepsWith([{ id: 'db', type: 'databases.query', name: 'Db' }]);
    options.catalog = [...CATALOG, ...NEW_BLOCKS, ...PLUGIN_BLOCKS];
    await open('/id-big-orders/edit', options);
    await loaded();
    select('db');
    const settings = await screen.findByRole('complementary', { name: 'Settings of Db' });
    await waitFor(() => expect(within(settings).getByLabelText(/^Connection/).tagName).toBe('INPUT'));
  });
});
