// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainSchemaCodeEditor, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from '../index';
import { FLOWS, detailOf, flow, flowsServer, sampleDefinition, yamlOf, type Options } from '../test/fixtures';
import type { CanvasProps } from './Canvas';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), SchemaCodeEditor: PlainSchemaCodeEditor }));
vi.mock('./Canvas', () => ({
  default: (props: CanvasProps) => {
    (globalThis as { __canvas?: CanvasProps }).__canvas = props;
    return <div role="region" aria-label="Canvas stand-in">{props.definition.nodes.map(n => <span key={n.id} data-testid={`node-${n.id}`}>{n.id}</span>)}</div>;
  },
}));
const canvas = () => (globalThis as unknown as { __canvas: CanvasProps }).__canvas;

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;
const BIG = flow('big-orders', { title: 'Tell sales about big orders' });
const SAVED_YAML = yamlOf('big-orders', 'Tell sales about big orders', sampleDefinition());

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

async function open(options: Options = {}, permissions = ['*'], path = '/id-big-orders/edit?view=code') {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const editor = async () => (await screen.findByLabelText('Flow as YAML')) as HTMLTextAreaElement;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const calls = (s: Awaited<ReturnType<typeof open>>, method: string, suffix: string) => s.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const statusLine = () => screen.getAllByRole('status').map(s => s.textContent).join('|');
const view = (name: 'Visual' | 'Code') => button(name);

/** Opens the Code view, waits for its first check, and returns the editor. */
async function ready(options: Options = {}, permissions = ['*']) {
  const s = await open(options, permissions);
  const el = await editor();
  await wait(1);
  return { s, el };
}

describe('the Code view', () => {
  it('shows the server’s YAML of the current draft, with the schema for completion', async () => {
    const { s, el } = await ready();
    expect(el.value).toBe(SAVED_YAML);
    expect(el.dataset.language).toBe('yaml');
    expect(calls(s, 'POST', '/yaml')[0].body).toMatchObject({ name: 'big-orders', title: 'Tell sales about big orders', definition: { schema: 1 } });
    await waitFor(() => expect(el.dataset.hasSchema).toBe('true'));
    expect(view('Code').getAttribute('aria-pressed')).toBe('true');
    expect(statusLine()).toContain('No problems');
  });

  it('asks for the YAML of the local draft, not of the saved one', async () => {
    const s = await open({}, ['*'], '/id-big-orders/edit');
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    fireEvent.click(screen.getByRole('button', { name: 'Add Wait' }));
    fireEvent.click(view('Code'));
    await editor();
    const body = calls(s, 'POST', '/yaml')[0].body as { definition: { nodes: unknown[] } };
    expect(body.definition.nodes).toHaveLength(4);
  });

  it('checks 400 ms after typing, underlines the problem and lists it; clicking it moves the cursor', async () => {
    const { s, el } = await ready();
    expect(calls(s, 'POST', '/yaml/check')).toHaveLength(1);
    type(el, 'name: big-orders\nBAD\n');
    await wait(300);
    expect(calls(s, 'POST', '/yaml/check')).toHaveLength(1);
    expect(statusLine()).toContain('Checking…');
    await wait(100);
    expect(calls(s, 'POST', '/yaml/check')).toHaveLength(2);
    expect(JSON.parse(el.dataset.errors!)).toEqual([{ line: 2, column: 3, code: 'yaml_syntax', message: 'The YAML is not well formed' }]);
    const list = screen.getByRole('list', { name: 'Problems' });
    expect(within(list).getByText('2:3')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: /The YAML is not well formed/ }));
    expect(el.dataset.reveal).toBe('2:3:1');
    fireEvent.click(within(list).getByRole('button', { name: /The YAML is not well formed/ }));
    expect(el.dataset.reveal).toBe('2:3:2');
    expect(statusLine()).toContain('1 problems');
  });

  it('a newer check cancels the older one and a stale answer is ignored', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    let release: (r: Response) => void = () => {};
    const { el } = await ready({
      onCheck: (yaml, signal) => {
        if (!yaml.includes('SLOW')) return undefined;
        signals.push(signal);
        return new Promise<Response>(resolve => { release = resolve; });
      },
    });
    type(el, 'name: big-orders\nSLOW\n');
    await wait(400);
    type(el, 'name: big-orders\ncommand: echo two\n');
    await wait(400);
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => release(json({ flows: [], errors: [{ line: 1, column: 1, code: 'yaml_syntax', message: 'late' }] })));
    await wait(1);
    expect(JSON.parse(el.dataset.errors!)).toEqual([]);
    expect(statusLine()).toContain('No problems');
  });

  it('a text without name and title keeps the flow’s own (sent in front of it, applied unchanged)', async () => {
    const { s, el } = await ready();
    type(el, 'command: echo changed\n');
    await wait(400);
    expect(calls(s, 'POST', '/yaml/check')[1].body).toEqual({ yaml: 'name: "big-orders"\ntitle: "Tell sales about big orders"\ncommand: echo changed\n' });
    expect(JSON.parse(el.dataset.errors!)).toEqual([]);
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    expect(screen.getByText('Tell sales about big orders')).toBeTruthy();
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.config).toEqual({ command: 'echo changed' });
  });

  it('applying to Visual is one undoable history entry', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\ntitle: A new title\ncommand: echo changed\n');
    await wait(400);
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    expect(fake.state.path).not.toContain('view=code');
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.config).toEqual({ command: 'echo changed' });
    expect(screen.getByText('A new title')).toBeTruthy();
    fireEvent.click(button('Undo'));
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.config).toEqual({ command: 'echo hi' });
    expect(screen.getByText('Tell sales about big orders')).toBeTruthy();
    expect(button('Undo').disabled).toBe(true);
    expect(button('Redo').disabled).toBe(false);
    expect(button('Save').disabled).toBe(true);
  });

  it('going back to Visual with the text unchanged adds no history entry', async () => {
    await ready();
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    expect(button('Undo').disabled).toBe(true);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('is refused, with the problems shown, while the text has errors', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\nBAD\n');
    await wait(400);
    fireEvent.click(view('Visual'));
    expect((await screen.findByRole('alert')).textContent).toContain('fix them first');
    expect(screen.queryByRole('region', { name: 'Canvas stand-in' })).toBeNull();
    expect(view('Code').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('list', { name: 'Problems' })).toBeTruthy();
  });

  it('is refused while the text is still being checked', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\ncommand: echo quick\n');
    await wait(100);
    fireEvent.click(view('Visual'));
    expect((await screen.findByRole('alert')).textContent).toContain('still being checked');
    expect(screen.queryByRole('region', { name: 'Canvas stand-in' })).toBeNull();
    // and goes through once the check is done
    await wait(400);
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    expect(canvas().definition.nodes.find(n => n.id === 'tell')!.config).toEqual({ command: 'echo quick' });
  });

  it('is refused with two documents: one flow per editor', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\n---\nname: other\n');
    await wait(400);
    expect(statusLine()).toContain('more than one flow');
    fireEvent.click(view('Visual'));
    expect((await screen.findByRole('alert')).textContent).toContain('more than one flow');
    expect(screen.queryByRole('region', { name: 'Canvas stand-in' })).toBeNull();
    expect(button('Save').disabled).toBe(true);
  });

  it('is refused for a text that renames the flow', async () => {
    const { el } = await ready();
    type(el, 'name: other\ncommand: echo hi\n');
    await wait(400);
    const list = screen.getByRole('list', { name: 'Problems' });
    expect(within(list).getByText(/names the flow “other”/)).toBeTruthy();
    fireEvent.click(view('Visual'));
    expect((await screen.findByRole('alert')).textContent).toContain('cannot be renamed');
  });

  it('applies the positions of the layout and lays out the ones it lacks without moving the others', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\nLAYOUT\n');
    await wait(400);
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    expect(canvas().definition.nodes.map(n => n.position)).toEqual([{ x: 40, y: 0 }, { x: 41, y: 40 }, { x: 42, y: 80 }]);
    fireEvent.click(view('Code'));
    const again = await editor();
    await wait(1);
    type(again, 'name: big-orders\nNOLAYOUT\n');
    await wait(400);
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    const nodes = canvas().definition.nodes;
    expect(nodes[0].position).toEqual({ x: 0, y: 0 });
    expect(nodes[1].position).toEqual({ x: 0, y: 176 });
    expect(nodes[2].position).toBeTruthy();
    expect(nodes[2].position!.y).toBeGreaterThan(176);
  });

  it('Save works from the Code view: it applies the text, sends the parsed definition with expectedRevision', async () => {
    const { s, el } = await ready();
    expect(button('Save').disabled).toBe(true);
    type(el, 'name: big-orders\ncommand: echo from code\n');
    await wait(400);
    expect(button('Save').disabled).toBe(false);
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(s, 'PUT', '/id-big-orders')).toHaveLength(1));
    const put = calls(s, 'PUT', '/id-big-orders')[0];
    expect(put.body).toMatchObject({ expectedRevision: 3 });
    expect((put.body!.definition.nodes as { id: string; config: unknown }[]).find(n => n.id === 'tell')!.config).toEqual({ command: 'echo from code' });
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'Saved')).toBe(true));
    await waitFor(() => expect(button('Save').disabled).toBe(true));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('Save is disabled while the text has errors or is being checked', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\nBAD\n');
    expect(button('Save').disabled).toBe(true);
    await wait(400);
    expect(button('Save').disabled).toBe(true);
    type(el, 'name: big-orders\ncommand: ok\n');
    await wait(400);
    expect(button('Save').disabled).toBe(false);
  });

  it('a conflict from Save in the Code view keeps the text and offers Reload and Overwrite as in the Visual view', async () => {
    const { el } = await ready({ onPut: () => json({ error: 'conflict', message: 'x', draftRevision: 9 }, 409) });
    type(el, 'name: big-orders\ncommand: mine\n');
    await wait(400);
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/changed on the server since you opened it/)).toBeTruthy();
    expect(el.value).toContain('command: mine');
    expect(button('Overwrite with mine')).toBeTruthy();
  });

  it('text changes count as unsaved: leaving asks for confirmation', async () => {
    const { el } = await ready();
    type(el, 'name: big-orders\ncommand: x\n');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(button('Back to the flows'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Leave without saving?');
  });

  it('is read-only for a code flow: the editor cannot be changed and nothing is checked', async () => {
    const FILE = flow('from-file', { origin: 'code', originSource: 'files', originTitle: 'Files', originDetail: 'flows/from-file.flow.yaml' });
    const s = await open({ flows: [FILE] }, ['*'], '/id-from-file/edit?view=code');
    const el = await editor();
    await wait(CHECK_DELAY);
    expect(el.readOnly).toBe(true);
    expect(calls(s, 'POST', '/yaml/check')).toHaveLength(0);
    expect(screen.queryByRole('list', { name: 'Problems' })).toBeNull();
    expect(JSON.parse(el.dataset.errors!)).toEqual([]);
    expect(button('Save').disabled).toBe(true);
    expect(el.dataset.hasSchema).toBe('false');
    expect(calls(s, 'GET', '/schema')).toHaveLength(0);
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
  });

  it('is read-only without flows:edit', async () => {
    const s = await open({}, ['flows:read']);
    const el = await editor();
    await wait(CHECK_DELAY);
    expect(el.readOnly).toBe(true);
    expect(calls(s, 'POST', '/yaml/check')).toHaveLength(0);
  });

  it('requests the completion schema once, and again after server:plugins-changed', async () => {
    const { s } = await ready();
    await waitFor(() => expect(calls(s, 'GET', '/schema')).toHaveLength(1));
    fireEvent.click(view('Visual'));
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    fireEvent.click(view('Code'));
    await editor();
    await wait(1);
    expect(calls(s, 'GET', '/schema')).toHaveLength(1);
    fake.emit({ type: 'server:plugins-changed' });
    await waitFor(() => expect(calls(s, 'GET', '/schema')).toHaveLength(2));
  });

  it('a failed YAML request shows the error with Retry', async () => {
    let fail = true;
    const server = flowsServer({ flows: [BIG] });
    const inner = server.server;
    fake = fakeConsole('flows', { server: (p, i) => (fail && p.endsWith('/yaml') ? json({ error: 'boom', message: 'No writer' }, 500) : inner(p, i)), permissions: ['*'], path: '/id-big-orders/edit?view=code' });
    unmount = await mountExtension(module, fake.context);
    expect(await screen.findByText('The YAML could not be produced')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect((await editor()).value).toBe(SAVED_YAML);
  });

  it('Export downloads the YAML of the draft', async () => {
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    const s = await open({}, ['*'], '/id-big-orders/edit');
    await screen.findByRole('region', { name: 'Canvas stand-in' });
    fireEvent.click(button('Export'));
    await waitFor(() => expect(clicked).toEqual(['big-orders.flow.yaml']));
    expect(calls(s, 'POST', '/yaml')).toHaveLength(1);
  });

  it('with a detail whose issues came from the server the Code view still opens', async () => {
    await open({ details: { 'id-big-orders': detailOf(BIG, { issues: [{ nodeId: 'tell', code: 'missing_field', message: 'x', severity: 'error' } as never] }) } });
    expect((await editor()).value).toBe(SAVED_YAML);
  });
});

const CHECK_DELAY = 400;
