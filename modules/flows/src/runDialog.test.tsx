// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import { defineExtension } from '@qodalis/console-kit';
import { FLOWS, detailOf, flow, flowsServer, sampleDefinition, versionOf, type Options } from './test/fixtures';
import RunDialog, { eventOf, inputSchemaOf, offersDraft } from './RunDialog';
import type { FlowDefinition, FlowListItem } from './types';

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => localStorage.clear());

const manualWith = (inputSchema: unknown): FlowDefinition => {
  const def = sampleDefinition();
  def.nodes[0] = { ...def.nodes[0], config: { inputSchema } };
  return def;
};
const eventDef = (event = 'store:order.created'): FlowDefinition => {
  const def = sampleDefinition();
  def.nodes[0] = { id: 'trigger', type: 'trigger.event', config: { event }, position: { x: 0, y: 0 } };
  return def;
};

async function mount(item: FlowListItem, options: Options & { definition?: FlowDefinition; draft?: FlowDefinition; canEdit?: boolean; draftOnly?: boolean } = {}) {
  const { definition, draft, canEdit = true, draftOnly, ...server } = options;
  const s = flowsServer({
    flows: [item],
    ...(definition ? { versions: { [item.id]: [versionOf(item.publishedVersion ?? 1, { definition })] } } : {}),
    ...(draft ? { details: { [item.id]: detailOf(item, { definition: draft }) } } : {}),
    ...server,
  });
  const fake = fakeConsole('flows', { server: s.server, permissions: ['*'] });
  const started: string[] = [];
  const closed = vi.fn();
  unmount = await mountExtension(defineExtension(() => <RunDialog flow={item} canEdit={canEdit} draftOnly={draftOnly} onClose={closed} onStarted={id => started.push(id)} />), fake.context);
  return { s, started, closed };
}
const runs = (s: ReturnType<typeof flowsServer>) => s.calls.filter(c => c.method === 'POST' && c.path.endsWith('/run'));
const dialog = async () => screen.findByRole('dialog');
const runButton = async () => within(await dialog()).getByRole('button', { name: 'Run' }) as HTMLButtonElement;
const published = flow('big-orders', { publishedVersion: 1, hasDraftChanges: false });

describe('RunDialog with parameters', () => {
  const withParams = (params: unknown): FlowDefinition => {
    const def = sampleDefinition();
    def.nodes[0] = { ...def.nodes[0], config: { params } };
    return def;
  };
  const PARAMS = [
    { name: 'who', title: 'Who', type: 'string', required: true },
    { name: 'times', title: 'Times', type: 'number', default: 2 },
    { name: 'level', type: 'select', options: ['low', 'high'], default: 'low' },
  ];

  it('draws the form from the manual trigger\u2019s params, applies the defaults and sends the input', async () => {
    expect(inputSchemaOf(withParams(PARAMS))?.properties).toHaveProperty('who');
    const { s, started } = await mount(published, { definition: withParams(PARAMS) });
    const who = (await screen.findByLabelText(/^Who/)) as HTMLInputElement;
    expect((await runButton()).disabled).toBe(true);
    fireEvent.change(who, { target: { value: 'Ann' } });
    await waitFor(async () => expect((await runButton()).disabled).toBe(false));
    fireEvent.click(await runButton());
    await waitFor(() => expect(started).toEqual(['run-77']));
    expect(runs(s)[0].body).toEqual({ input: { who: 'Ann', times: 2, level: 'low' } });
  });
});

describe('RunDialog', () => {
  it('a flow without an input schema takes JSON, prefilled {}, and Run is off while it is not valid JSON', async () => {
    const { s, started } = await mount(published);
    const text = (await screen.findByLabelText('Input')) as HTMLTextAreaElement;
    expect(text.value).toBe('{}');
    fireEvent.change(text, { target: { value: '{"total": 5' } });
    await waitFor(async () => expect((await runButton()).disabled).toBe(true));
    fireEvent.change(text, { target: { value: '{"total": 500}' } });
    await waitFor(async () => expect((await runButton()).disabled).toBe(false));
    fireEvent.click(await runButton());
    await waitFor(() => expect(started).toEqual(['run-77']));
    expect(runs(s)[0].body).toEqual({ input: { total: 500 } });
  });

  it('builds a form from the manual trigger’s inputSchema and keeps Run off while it is invalid', async () => {
    const schema = { type: 'object', required: ['region'], properties: { region: { type: 'string', title: 'Region' }, count: { type: 'number', title: 'Count' } } };
    const { s, started } = await mount(published, { definition: manualWith(schema) });
    const region = (await screen.findByLabelText(/Region/)) as HTMLInputElement;
    expect(screen.queryByLabelText('Input')).toBeNull();
    expect((await runButton()).disabled).toBe(true);
    fireEvent.change(region, { target: { value: 'eu' } });
    fireEvent.change(screen.getByLabelText(/Count/), { target: { value: '3' } });
    await waitFor(async () => expect((await runButton()).disabled).toBe(false));
    fireEvent.click(await runButton());
    await waitFor(() => expect(started).toHaveLength(1));
    expect(runs(s)[0].body).toEqual({ input: { region: 'eu', count: 3 } });
  });

  it('for an event-triggered flow says the input stands in for the event data, and offers the catalog’s sample', async () => {
    const { s } = await mount(published, { definition: eventDef(), events: [{ type: 'store:order.created', sample: { id: 7, total: 120 } }, { type: 'store:order.created.late', sample: { no: true } }] });
    expect(await screen.findByText(/starts on the event store:order.created/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Use the sample' }));
    expect((screen.getByLabelText('Input') as HTMLTextAreaElement).value).toBe(JSON.stringify({ id: 7, total: 120 }, null, 2));
    fireEvent.click(await runButton());
    await waitFor(() => expect(runs(s)).toHaveLength(1));
    expect(runs(s)[0].body).toEqual({ input: { id: 7, total: 120 } });
  });

  it('has no sample button when the event has no sample', async () => {
    await mount(published, { definition: eventDef(), events: [{ type: 'store:order.created' }] });
    await screen.findByText(/starts on the event/);
    expect(screen.queryByRole('button', { name: 'Use the sample' })).toBeNull();
  });

  it('"Run the draft" is offered with flows:edit when the draft differs from the published version', async () => {
    const changed = flow('big-orders', { publishedVersion: 1, hasDraftChanges: true });
    const { s } = await mount(changed);
    const box = (await screen.findByLabelText('Run the draft instead of the published version')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    fireEvent.click(box);
    fireEvent.click(await runButton());
    await waitFor(() => expect(runs(s)).toHaveLength(1));
    expect(runs(s)[0].body).toEqual({ input: {}, version: 'draft' });
  });

  it('no draft checkbox when the draft is what is published, or without flows:edit', async () => {
    await mount(published);
    await screen.findByLabelText('Input');
    expect(screen.queryByLabelText('Run the draft instead of the published version')).toBeNull();
    cleanup(); unmount?.();
    await mount(flow('big-orders', { publishedVersion: 1, hasDraftChanges: true }), { canEdit: false });
    await screen.findByLabelText('Input');
    expect(screen.queryByLabelText('Run the draft instead of the published version')).toBeNull();
  });

  it('the schema follows the choice: a draft with an input schema, a published version without', async () => {
    const changed = flow('big-orders', { publishedVersion: 1, hasDraftChanges: true });
    await mount(changed, { draft: manualWith({ type: 'object', properties: { region: { type: 'string', title: 'Region' } } }) });
    await screen.findByLabelText('Input');
    fireEvent.click(await screen.findByLabelText('Run the draft instead of the published version'));
    expect(await screen.findByLabelText(/Region/)).toBeTruthy();
    expect(screen.queryByLabelText('Input')).toBeNull();
  });

  it('shows invalid_input under the field of the form', async () => {
    const schema = { type: 'object', properties: { region: { type: 'string', title: 'Region' } } };
    await mount(published, { definition: manualWith(schema), onRun: () => json({ error: 'invalid_input', message: 'region must be eu or us', field: 'region' }, 400) });
    fireEvent.change(await screen.findByLabelText(/Region/), { target: { value: 'asia' } });
    fireEvent.click(await runButton());
    expect(await screen.findByText('region must be eu or us')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows invalid_input under the JSON text', async () => {
    await mount(published, { onRun: () => json({ error: 'invalid_input', message: 'input must be an object', field: 'input' }, 400) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('input must be an object')).toBeTruthy();
  });

  it('says not_published and flow_busy in words', async () => {
    await mount(published, { onRun: () => json({ error: 'not_published', message: 'x' }, 400) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('The flow is not published yet: publish it, or run the draft.')).toBeTruthy();
    cleanup(); unmount?.();
    await mount(published, { onRun: () => json({ error: 'flow_busy', message: 'x' }, 409) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('The flow is busy with another run: try again in a moment.')).toBeTruthy();
  });

  it('says permission_escalation (running a draft) and not_runner in words', async () => {
    await mount(published, { onRun: () => json({ error: 'permission_escalation', message: 'commands:execute' }, 403) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('You do not hold every permission this flow grants, so you cannot run it: commands:execute')).toBeTruthy();
    cleanup(); unmount?.();
    await mount(published, { onRun: () => json({ error: 'not_runner', message: 'x' }, 403) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('You are not among the people who may start this flow.')).toBeTruthy();
  });

  it('shows any other failure as its message', async () => {
    await mount(published, { onRun: () => json({ error: 'boom', message: 'The engine is down' }, 500) });
    fireEvent.click(await runButton());
    expect(await screen.findByText('The engine is down')).toBeTruthy();
  });

  it('draftOnly (the builder’s Run draft) runs the draft with the definition it is given and shows no checkbox', async () => {
    const { s, started } = await mount(published, { draftOnly: true, draft: manualWith({ type: 'object', properties: { region: { type: 'string', title: 'Region' } } }) });
    fireEvent.change(await screen.findByLabelText(/Region/), { target: { value: 'eu' } });
    expect(screen.queryByLabelText('Run the draft instead of the published version')).toBeNull();
    fireEvent.click(await runButton());
    await waitFor(() => expect(started).toHaveLength(1));
    expect(runs(s)[0].body).toEqual({ input: { region: 'eu' }, version: 'draft' });
  });

  it('a failed load of the flow is an error with Retry and Cancel', async () => {
    const ghost = flow('ghost', { publishedVersion: 1 });
    const s = flowsServer({ flows: FLOWS });
    const fake = fakeConsole('flows', { server: s.server, permissions: ['*'] });
    const closed = vi.fn();
    unmount = await mountExtension(defineExtension(() => <RunDialog flow={ghost} canEdit onClose={closed} onStarted={() => {}} />), fake.context);
    expect(await screen.findByText('The flow could not be loaded')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(closed).toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('inputSchemaOf: only a manual trigger’s schema with properties', () => {
    const schema = { type: 'object', properties: { a: { type: 'string' } } };
    expect(inputSchemaOf(manualWith(schema))).toMatchObject({ type: 'object', properties: { a: { type: 'string' } } });
    expect(inputSchemaOf(manualWith({ type: 'object', properties: {} }))).toBeNull();
    expect(inputSchemaOf(sampleDefinition())).toBeNull();
    expect(inputSchemaOf(eventDef())).toBeNull();
    expect(inputSchemaOf(undefined)).toBeNull();
  });

  it('eventOf: the event of an event trigger', () => {
    expect(eventOf(eventDef('a:b'))).toBe('a:b');
    expect(eventOf(sampleDefinition())).toBeNull();
  });

  it('offersDraft: needs flows:edit and a draft that is not what is published', () => {
    expect(offersDraft({ id: 'a', name: 'a', publishedVersion: 1, hasDraftChanges: true }, true)).toBe(true);
    expect(offersDraft({ id: 'a', name: 'a', publishedVersion: 1, hasDraftChanges: false }, true)).toBe(false);
    expect(offersDraft({ id: 'a', name: 'a', publishedVersion: 0 }, true)).toBe(true);
    expect(offersDraft({ id: 'a', name: 'a', publishedVersion: 0 }, false)).toBe(false);
  });
});
