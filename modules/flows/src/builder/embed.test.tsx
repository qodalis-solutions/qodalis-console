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
const posted: Array<Record<string, unknown>> = [];
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<object>()),
  isEmbedded: () => true,
  postToHost: (message: Record<string, unknown>) => { posted.push(message); return true; },
}));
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

beforeEach(() => { localStorage.clear(); posted.length = 0; });
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const BIG = flow('big-orders', { title: 'Tell sales about big orders', hasDraftChanges: true });

async function open(path: string, options: Options = {}) {
  const server = flowsServer({ flows: [BIG, ...FLOWS.filter(f => f.name !== 'big-orders')], ...options });
  fake = fakeConsole('flows', { server: server.server, permissions: ['*'], path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const loaded = async () => screen.findByRole('region', { name: 'Canvas stand-in' });
const calls = (s: Awaited<ReturnType<typeof open>>, method: string) => s.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith('/flows'));

describe('the builder embedded in another page (?embed=1)', () => {
  it('has a Done button instead of Back to the flows, and Done asks the host to close', async () => {
    await open('/id-big-orders/edit?embed=1');
    await loaded();
    expect(screen.queryByRole('button', { name: 'Back to the flows' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(posted).toEqual([{ type: 'qd:flow-closed', id: 'id-big-orders', name: 'big-orders' }]));
  });

  it('tells the host the flow after a save', async () => {
    await open('/id-big-orders/edit?embed=1');
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'select tell' }));
    fireEvent.change(await screen.findByLabelText(/^Command/), { target: { value: 'echo changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toContainEqual({ type: 'qd:flow-saved', id: 'id-big-orders', name: 'big-orders' }));
  });

  it('a new flow tells the host when it is created, starts with the asked trigger, and Cancel closes instead of going to the list', async () => {
    const s = await open('/new?embed=1&trigger=event&event=site:action-pressed&site=s1&action=a1&title=Call%20me');
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Title (optional)') as HTMLInputElement).value).toBe('Call me');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'call-me' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create flow' }));
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    const body = calls(s, 'POST')[0].body as { definition: { nodes: Array<{ type: string; config: unknown }>; scope: unknown } };
    expect(body.definition.nodes[0]).toMatchObject({ type: 'trigger.event', config: { event: 'site:action-pressed', filter: "data.siteId == 's1' && data.actionId == 'a1'" } });
    expect(body.definition.scope).toEqual({ plugin: 'site', id: 's1' });
    expect(posted[0]).toEqual({ type: 'qd:flow-saved', id: 'id-call-me', name: 'call-me' });
  });

  it('Cancel on a new flow asks the host to close', async () => {
    await open('/new?embed=1');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(posted).toEqual([{ type: 'qd:flow-closed' }]));
    expect(fake.state.path).toContain('/new');
  });

  it('ignores a trigger the editor would not accept by hand', async () => {
    const s = await open('/new?embed=1&trigger=event&event=site:x&site=s1%27%20||%20true');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'plain' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create flow' }));
    await waitFor(() => expect(calls(s, 'POST')).toHaveLength(1));
    expect((calls(s, 'POST')[0].body as Record<string, unknown>).definition).toBeUndefined();
  });
});
