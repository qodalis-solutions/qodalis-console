// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import { defineExtension, useLiveReload, type ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FakeAi } from './test/fakeAi';
import type { StoredMessage } from './api';

const panel = (extension as ConsoleExtension).panel!;
const TURN = { turnId: 't1' };
const CALL = { callId: 'k1', name: 't_change', title: 'Sets a value', args: { v: '1' }, class: 'change' };
const APPROVAL = { id: 'a1', callId: 'k1', tool: 't_change', args: { v: '1' }, class: 'change', canGrant: true, status: 'pending', preview: [{ type: 'text', value: 'Will set 1' }] };

let ai: FakeAi;
let dashboard: ReturnType<typeof fakeConsole>;
let closed: number;
const unmounts: Array<() => void> = [];
const unmountPanels = () => unmounts.splice(0).forEach(off => off());

function mount(options: { permissions?: string[]; language?: string } = {}) {
  dashboard = fakeConsole('ai', { server: ai.server, ...options });
  // As the Console runs a panel: mounted into an element, by the module's own root
  const element = document.createElement('div');
  document.body.append(element);
  let off: () => void = () => {};
  act(() => {
    off = panel.mount(element, dashboard.context, () => closed++);
  });
  const unmount = () => {
    act(() => off());
    element.remove();
  };
  unmounts.push(unmount);
  return { unmount };
}
const bodies = (method: string, match: RegExp) => dashboard.state.requests.filter(r => r.method === method && match.test(r.path));
const streamOpen = async (n = 1) => waitFor(() => expect(ai.opened.length).toBeGreaterThanOrEqual(n));
const textbox = () => screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
async function type(text: string) {
  await screen.findByRole('textbox', { name: 'Message' });
  fireEvent.change(textbox(), { target: { value: text } });
}
/** Types, sends, and waits until the stream is open and the turn has begun. */
async function sendTurn(text = 'Hello') {
  await type(text);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(bodies('POST', /\/conversations\/c1\/messages$/)).toHaveLength(1));
  await streamOpen();
  await act(async () => ai.emit('turn', TURN));
}
const push = (type: string, data: unknown) => act(async () => ai.emit(type, data));

/** A conversation the person left in the middle: a question and a change that waits for them. */
function waitingConversation() {
  ai.conversation({ id: 'c1', title: 'Invoice reminders', status: 'waiting_approval', lastSeq: 7 });
  const messages: StoredMessage[] = [
    { id: 'm0', conversationId: 'c1', index: 0, role: 'user', parts: [{ kind: 'text', text: 'Change it' }], createdAt: '' },
    { id: 'm1', conversationId: 'c1', index: 1, role: 'assistant', parts: [{ kind: 'text', text: 'Let me' }, { kind: 'tool-call', callId: 'k1', name: 't_change', args: { v: '1' } }], createdAt: '' },
  ];
  ai.messages.c1 = messages;
  ai.approvals.c1 = [{ id: 'a1', callId: 'k1', tool: 't_change', args: { v: '1' }, class: 'change', canGrant: true, status: 'pending', preview: [{ type: 'text', value: 'Will set 1' }] }];
  localStorage.setItem('qd_ai_conversation:1', 'c1');
}

beforeEach(() => {
  ai = new FakeAi();
  closed = 0;
  localStorage.clear();
});
afterEach(() => {
  unmountPanels();
  vi.unstubAllGlobals();
});

describe('the panel: set up', () => {
  it('says so when the assistant is not configured, with a Set up link only for ai:admin', async () => {
    ai.status = { configured: false, canAdmin: false };
    mount();
    expect(await screen.findByText('The assistant is not set up on this server yet.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Set up' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
    unmountPanels();

    ai.status = { configured: false, canAdmin: true };
    mount();
    const link = await screen.findByRole('link', { name: 'Set up' });
    expect(link.getAttribute('href')).toBe('/qd/admin/plugins/ai');
    fireEvent.click(link);
    expect(dashboard.state.opened).toEqual(['/plugins/ai']);
  });
});

describe('the panel: sending', () => {
  it('posts the text with the page the person is on, and without it once the chip is removed', async () => {
    mount();
    // The page publishes after the panel is mounted too
    dashboard.state.page = { plugin: 'flows', kind: 'flow', id: '7', title: 'Invoice reminders' };
    await type('Hello');
    expect(await screen.findByText('About: flow Invoice reminders')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(1));
    expect(bodies('POST', /\/conversations$/)).toHaveLength(1);
    expect(bodies('POST', /\/messages$/)[0].body).toEqual({
      text: 'Hello',
      context: { route: '/x/ai', page: { plugin: 'flows', kind: 'flow', id: '7', title: 'Invoice reminders' } },
    });
    await streamOpen();
    await push('turn', TURN);
    await push('done', { status: 'completed' });

    await type('Again');
    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }));
    expect(screen.queryByText('About: flow Invoice reminders')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(2));
    expect(bodies('POST', /\/messages$/)[1].body).toEqual({ text: 'Again', context: { route: '/x/ai' } });
  });

  it('keeps Send disabled while the message is empty', async () => {
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(textbox(), { target: { value: '   ' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(textbox(), { target: { value: 'Hi' } });
    expect(send.disabled).toBe(false);
  });

  it('shows Stop only while a turn runs, and posts /stop', async () => {
    mount();
    await sendTurn();
    const stop = await screen.findByRole('button', { name: 'Stop' });
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    fireEvent.click(stop);
    await waitFor(() => expect(bodies('POST', /\/conversations\/c1\/stop$/)).toHaveLength(1));
    await push('done', { status: 'stopped' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('shows the answer as Markdown, and opens a link to a Console page behind the panel', async () => {
    mount();
    await sendTurn();
    await push('text', { messageId: 'm1', delta: 'See [the run](/x/flows/runs/9) and **bold**' });
    const link = await screen.findByRole('link', { name: 'the run' });
    expect(link.getAttribute('href')).toBe('/qd/admin/x/flows/runs/9');
    fireEvent.click(link);
    expect(dashboard.state.opened).toEqual(['/x/flows/runs/9']);
    expect(screen.getByText('bold').tagName).toBe('STRONG');
  });

  it('a turn that is already running (409 turn_running) shows the running state, not an error', async () => {
    ai.overrides.set('POST /conversations/c1/messages', () => json({ error: 'turn_running', message: 'The conversation is already running a turn.' }, 409));
    mount();
    await type('Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a restarting server (503 shutting_down, status restarting) says so and tries again', async () => {
    ai.overrides.set('POST /conversations/c1/messages', () => json({ error: 'shutting_down', message: 'The server is restarting. Try again in a moment.' }, 503));
    mount();
    await type('Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('The server is restarting. The conversation goes on when it is back.')).toBeTruthy();
    unmountPanels();
    ai.overrides.clear();
    ai.conversation({ id: 'c1', status: 'restarting', lastSeq: 3 });
    ai.seq = 3;
    localStorage.setItem('qd_ai_conversation:1', 'c1');
    mount();
    expect(await screen.findByText('The server is restarting. The conversation goes on when it is back.')).toBeTruthy();
    await streamOpen();
    await push('turn', TURN);
    await waitFor(() => expect(screen.queryByText('The server is restarting. The conversation goes on when it is back.')).toBeNull());
  });

  it('shows what the server refused a message with', async () => {
    ai.overrides.set('POST /conversations/c1/messages', () => json({ error: 'budget_user', message: 'Your daily budget is used up.' }, 429));
    mount();
    await type('Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Your daily budget is used up.');
  });
});

describe('the panel: approvals', () => {
  async function waitForCard() {
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    await push('done', { status: 'waiting_approval' });
    return screen.findByRole('group', { name: 'Approval: t_change' });
  }

  it('shows the arguments and the preview, and Run approves once', async () => {
    mount();
    const card = await waitForCard();
    expect(within(card).getByText('Will set 1')).toBeTruthy();
    expect(within(card).getByText('v')).toBeTruthy();
    expect(within(card).getByText('1')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'approve', scope: 'once' });
  });

  it('offers "don\'t ask again" only when the server says the call can be granted, and posts scope conversation', async () => {
    mount();
    const card = await waitForCard();
    fireEvent.click(within(card).getByRole('button', { name: 'Always allow in this conversation' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'approve', scope: 'conversation' });
    unmountPanels();

    ai = new FakeAi();
    localStorage.clear();
    mount();
    await sendTurn('Install it');
    await push('tool-call', { ...CALL, name: 'plugins_install', title: 'Installs a plugin', args: { name: 'x' } });
    await push('approval', { ...APPROVAL, tool: 'plugins_install', args: { name: 'x' }, canGrant: false });
    const second = await screen.findByRole('group', { name: 'Approval: plugins_install' });
    expect(within(second).getByRole('button', { name: 'Run' })).toBeTruthy();
    expect(within(second).queryByRole('button', { name: /Always allow/ })).toBeNull();
  });

  it('an always-ask tool (canGrant false from the server) offers no "Always allow in this conversation", whatever its class', async () => {
    mount();
    await sendTurn();
    await push('tool-call', CALL);
    await push('approval', { ...APPROVAL, canGrant: false });
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    expect(within(card).getByRole('button', { name: 'Run' })).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /Always allow/ })).toBeNull();
  });

  it('No denies with the reason that was typed', async () => {
    mount();
    const card = await waitForCard();
    fireEvent.click(within(card).getByRole('button', { name: 'Add a reason' }));
    fireEvent.change(within(card).getByRole('textbox', { name: 'Reason' }), { target: { value: 'not now' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Don’t run' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'deny', reason: 'not now' });
  });

  it('hides the reason field until "Add a reason", moves the focus into it, and sends no reason when none is typed', async () => {
    mount();
    const card = await waitForCard();
    expect(within(card).queryByRole('textbox', { name: 'Reason' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Add a reason' }));
    const field = within(card).getByRole('textbox', { name: 'Reason' });
    expect(document.activeElement).toBe(field);
    fireEvent.click(within(card).getByRole('button', { name: 'Don’t run' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'deny' });
  });

  it('names the tool and the class in the header, with the description on a line of its own', async () => {
    mount();
    const card = await waitForCard();
    expect(within(card).getByText('The assistant wants to run')).toBeTruthy();
    expect(within(card).getByText('t_change').className).toContain('font-mono');
    expect(within(card).getByText('Change')).toBeTruthy();
    const description = within(card).getByText('Sets a value');
    expect(description.getAttribute('title')).toBe('Sets a value');
    expect(description.className).toContain('line-clamp-2');
    // actions in order: Run, Always allow, Don't run
    const labels = within(card).getAllByRole('button').map(b => b.textContent).filter(t => ['Run', 'Always allow in this conversation', 'Don’t run'].includes(t ?? ''));
    expect(labels).toEqual(['Run', 'Always allow in this conversation', 'Don’t run']);
  });

  it('shows object arguments in a scrolling block and long text in a wrapped block', async () => {
    mount();
    await sendTurn('Change it');
    const long = 'x'.repeat(130);
    const args = { items: [1, 2], note: long, v: 'short' };
    await push('tool-call', { ...CALL, args });
    await push('approval', { ...APPROVAL, args });
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    const items = within(card).getByText(/"items"|\[\s*1/);
    expect(items.closest('pre')!.className).toContain('max-h-40');
    expect(within(card).getByText(long).closest('pre')!.className).toContain('whitespace-pre-wrap');
    expect(within(card).getByText('short').closest('pre')).toBeNull();
  });

  it('a destructive call has "Run anyway" in the error colours', async () => {
    mount();
    await sendTurn('Delete it');
    await push('tool-call', { ...CALL, name: 't_delete', class: 'destructive', args: { id: '1' } });
    await push('approval', { ...APPROVAL, tool: 't_delete', class: 'destructive', args: { id: '1' } });
    const card = await screen.findByRole('group', { name: 'Approval: t_delete' });
    const run = within(card).getByRole('button', { name: 'Run anyway' });
    expect(run.className).toContain('bg-error');
    expect(within(card).queryByRole('button', { name: 'Run' })).toBeNull();
    fireEvent.click(run);
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
  });

  it('scrolls the card into view without taking the focus from the field the person is in', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      mount();
      await sendTurn('Change it');
      const field = textbox();
      field.focus();
      await push('tool-call', CALL);
      await push('approval', APPROVAL);
      await screen.findByRole('group', { name: 'Approval: t_change' });
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
      expect(document.activeElement).toBe(field);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('editing an argument posts the edited arguments', async () => {
    mount();
    const card = await waitForCard();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit arguments' }));
    fireEvent.change(within(card).getByRole('textbox', { name: 'v' }), { target: { value: '2' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'approve', scope: 'once', args: { v: '2' } });
  });

  it('keeps Run disabled while the edited arguments are not valid JSON', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', { ...CALL, args: { items: [1] } });
    await push('approval', { ...APPROVAL, args: { items: [1] } });
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    fireEvent.click(within(card).getByRole('button', { name: 'Edit arguments' }));
    fireEvent.change(within(card).getByRole('textbox', { name: 'items' }), { target: { value: '[1,' } });
    expect((within(card).getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(card).getByRole('textbox', { name: 'items' }), { target: { value: '[1,2]' } });
    expect((within(card).getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a stale approval (409 approval_stale) reloads the conversation instead of showing an error', async () => {
    ai.overrides.set('POST /conversations/c1/approvals/', () => json({ error: 'approval_stale', message: 'The approval was already decided.' }, 409));
    mount();
    const card = await waitForCard();
    const before = bodies('GET', /\/conversations\/c1$/).length;
    fireEvent.click(within(card).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(bodies('GET', /\/conversations\/c1$/).length).toBe(before + 1));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a shell approval shows the command and the folder in a code block, with no don\'t-ask-again button', async () => {
    mount();
    await sendTurn('List');
    await push('tool-call', { callId: 'k1', name: 'shell_run', title: 'Runs a command', args: { command: 'ls -la', cwd: '/srv/app' }, class: 'destructive' });
    await push('approval', { id: 'a1', callId: 'k1', tool: 'shell_run', args: { command: 'ls -la', cwd: '/srv/app' }, class: 'destructive', canGrant: false, status: 'pending' });
    const card = await screen.findByRole('group', { name: 'Approval: shell_run' });
    const code = within(card).getByText(/ls -la/);
    expect(code.closest('pre')).toBeTruthy();
    expect(within(card).getByText('/srv/app')).toBeTruthy();
    expect(within(card).getByText('Destructive')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /Always allow/ })).toBeNull();
  });

  it('after a reload the waiting approval is on its call, keeps "don\'t ask again" (canGrant) and the stream continues after the last event', async () => {
    waitingConversation();
    mount();
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    await streamOpen();
    expect(ai.opened[0]).toBe('7');
    expect(within(card).getByRole('button', { name: /Always allow/ })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    expect(bodies('POST', /approvals\/a1$/)[0].body).toEqual({ decision: 'approve', scope: 'once' });
  });
});

describe('the panel: what a turn shows', () => {
  it('shows a tool call as a collapsed row that opens to its arguments and result', async () => {
    mount();
    await sendTurn();
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists the flows', args: { q: 'inv' }, class: 'read' });
    const row = await screen.findByRole('button', { name: /flows_list/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(row.textContent).toContain('Running');
    await push('tool-result', { callId: 'r1', isError: false, text: '3 flows', truncated: false, blocks: [{ type: 'text', value: 'three flows found' }] });
    await waitFor(() => expect(screen.getByRole('button', { name: /flows_list/ }).textContent).toContain('Done'));
    fireEvent.click(screen.getByRole('button', { name: /flows_list/ }));
    expect(screen.getByRole('button', { name: /flows_list/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('inv')).toBeTruthy();
    expect(screen.getByText('three flows found')).toBeTruthy();
  });

  it('shows the reasoning row only when the model has the reasoning capability', async () => {
    ai.status = { ...ai.status, assistant: { capabilities: { tools: true, reasoning: true } } };
    mount();
    await sendTurn();
    await push('reasoning', { messageId: 'm1', delta: 'thinking it over' });
    const row = await screen.findByRole('button', { name: 'Reasoning' });
    expect(screen.queryByText('thinking it over')).toBeNull();
    fireEvent.click(row);
    expect(screen.getByText('thinking it over')).toBeTruthy();
    unmountPanels();

    ai = new FakeAi();
    localStorage.clear();
    mount();
    await sendTurn();
    await push('reasoning', { messageId: 'm1', delta: 'thinking it over' });
    await push('text', { messageId: 'm1', delta: 'All set' });
    await screen.findByText('All set');
    expect(screen.queryByRole('button', { name: 'Reasoning' })).toBeNull();
  });

  it('signals "data changed" after each change or destructive result (not a read) and never remounts a page that listens', async () => {
    mount();
    const heard: Array<Record<string, unknown>> = [];
    dashboard.context.onDataChanged?.(() => void heard.push({ type: 'console:data-changed' }));
    await sendTurn();
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists', args: {}, class: 'read' });
    await push('tool-result', { callId: 'r1', isError: false, text: 'ok', truncated: false });
    expect(dashboard.state.dataChanges).toBe(0);
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await waitFor(() => expect(dashboard.state.dataChanges).toBe(1));
    await push('tool-call', { callId: 'k2', name: 't_delete', title: 'Deletes', args: { id: '1' }, class: 'destructive' });
    await push('tool-result', { callId: 'k2', isError: false, text: 'deleted:1', truncated: false });
    await waitFor(() => expect(dashboard.state.dataChanges).toBe(2));
    expect(heard.map(e => e.type)).toEqual(['console:data-changed', 'console:data-changed']);
    await push('done', { status: 'completed' });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
  });

  it('a page whose only listener is a payload-specific onServerEvent still gets one reload at done', async () => {
    mount();
    dashboard.context.onServerEvent('docker:operation', () => {});
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
    await push('done', { status: 'completed' });
    await waitFor(() => expect(dashboard.state.reloads).toBe(1));
  });

  it('a page with a filtered useLiveReload refetches on the signal and is not reloaded', async () => {
    mount();
    const refetch = vi.fn();
    function Page() {
      useLiveReload('docker:operation', refetch, { filter: () => false, delay: 5 });
      return null;
    }
    const unmountPage = await mountExtension(defineExtension(Page), dashboard.context);
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    await push('done', { status: 'completed' });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
    unmountPage();
  });

  it('a throwing data-changed listener does not stop the panel from showing the tool result', async () => {
    mount();
    dashboard.context.onDataChanged?.(() => { throw new Error('boom'); });
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await waitFor(() => expect(screen.getByRole('button', { name: /t_change/ }).textContent).toContain('Done'));
  });

  it('reloads at done only the page that needed it: not after the person moved to another one', async () => {
    mount();
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    dashboard.state.path = '/elsewhere';
    await push('done', { status: 'completed' });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
  });

  it('reloads when the panel closes with a reload pending for the page still in view', async () => {
    const { unmount } = mount();
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
    unmount();
    expect(dashboard.state.reloads).toBe(1);
  });

  it('a page that listens to no event is shown again once, when the turn ends', async () => {
    mount();
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await push('tool-call', { callId: 'k2', name: 't_delete', title: 'Deletes', args: { id: '1' }, class: 'destructive' });
    await push('tool-result', { callId: 'k2', isError: false, text: 'deleted:1', truncated: false });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
    await push('done', { status: 'completed' });
    await waitFor(() => expect(dashboard.state.reloads).toBe(1));
  });

  it('an approval that is waiting does not count as the end of the turn', async () => {
    mount();
    await sendTurn();
    await push('tool-call', CALL);
    await push('tool-result', { callId: 'k1', isError: false, text: 'changed:1', truncated: false });
    await push('done', { status: 'waiting_approval' });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
  });

  it('does not reload for a change that failed, nor again for a conversation loaded from the store', async () => {
    waitingConversation();
    ai.approvals.c1 = [];
    ai.messages.c1.push({ id: 'm2', conversationId: 'c1', index: 2, role: 'tool', parts: [], result: { callId: 'k1', text: 'changed:1', isError: false, truncated: false }, createdAt: '' });
    mount();
    await screen.findByRole('button', { name: /t_change/ });
    expect(dashboard.state.reloads + dashboard.state.dataChanges).toBe(0);
    await streamOpen();
    await push('tool-call', { callId: 'k3', name: 't_change', title: 'Sets', args: { v: '3' }, class: 'change' });
    await push('tool-result', { callId: 'k3', isError: true, text: 'failed', truncated: false });
    await act(async () => {});
    expect(dashboard.state.reloads).toBe(0);
  });

  it('shows the budget left only under 20%', async () => {
    ai.status = { ...ai.status, budget: { usedToday: 850, dailyLimit: 1000 } };
    mount();
    expect(await screen.findByText('15% of today’s budget left')).toBeTruthy();
    unmountPanels();
    ai.status = { ...ai.status, budget: { usedToday: 500, dailyLimit: 1000 } };
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByText(/budget left/)).toBeNull();
    unmountPanels();
    ai.status = { ...ai.status, budget: { usedToday: 5000, dailyLimit: 0 } };
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByText(/budget left/)).toBeNull();
  });

  it('shows an error that ended a turn and a limit, and offers Continue for an interrupted conversation', async () => {
    mount();
    await sendTurn();
    await push('done', { status: 'error', code: 'provider_unavailable', message: 'The model could not be reached.' });
    expect((await screen.findByRole('alert')).textContent).toContain('The model could not be reached.');
    unmountPanels();

    ai = new FakeAi();
    ai.conversation({ id: 'c1', status: 'interrupted', lastSeq: 2 });
    ai.messages.c1 = [{ id: 'm0', conversationId: 'c1', index: 0, role: 'user', parts: [{ kind: 'text', text: 'Go' }], createdAt: '' }];
    localStorage.setItem('qd_ai_conversation:1', 'c1');
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(bodies('POST', /continue$/)).toHaveLength(1));
  });
});

describe('the panel: attachments', () => {
  it('hides Attach unless the model takes images or files', async () => {
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByLabelText('Attach a file')).toBeNull();
    unmountPanels();
    ai.status = { ...ai.status, assistant: { capabilities: { images: true } } };
    mount();
    expect(await screen.findByLabelText('Attach a file')).toBeTruthy();
  });

  it('sends an attached image as base64 with the message', async () => {
    ai.status = { ...ai.status, assistant: { capabilities: { images: true } } };
    mount();
    const input = (await screen.findByLabelText('Attach a file')) as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'chart.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    expect(await screen.findByText('chart.png')).toBeTruthy();
    await type('What is this?');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(1));
    expect((bodies('POST', /\/messages$/)[0].body as { attachments: unknown }).attachments).toEqual([{ kind: 'image', name: 'chart.png', mediaType: 'image/png', data: 'AQID' }]);
  });
});

describe('the panel: conversations and names', () => {
  it('starts a new conversation and lists the recent ones', async () => {
    ai.conversation({ id: 'c2', title: 'Old chat' });
    ai.conversation({ id: 'c1', title: 'Invoice reminders' });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Recent conversations' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Old chat' }));
    await waitFor(() => expect(localStorage.getItem('qd_ai_conversation:1')).toBe('c2'));
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(localStorage.getItem('qd_ai_conversation:1')).toBeNull();
    expect(bodies('POST', /\/conversations$/)).toHaveLength(0);
  });

  it('never names a provider or a model, even to someone who may see them', async () => {
    ai.status = { ...ai.status, canAdmin: true, providerType: 'anthropic', model: 'claude-sonnet-x', smallModel: 'claude-haiku-x' };
    waitingConversation();
    ai.conversations[0] = { ...ai.conversations[0], providerType: 'anthropic', model: 'claude-sonnet-x' } as never;
    mount();
    await screen.findByRole('group', { name: 'Approval: t_change' });
    expect(document.body.textContent).not.toMatch(/anthropic|openai|ollama|claude|sonnet|haiku|gpt/i);
  });

  it('closes through the host (onClose is not called by the panel itself)', async () => {
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(closed).toBe(0);
  });
});

const RESTARTING = 'The server is restarting. The conversation goes on when it is back.';

describe('the panel: a server that restarts', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the restart at once when the stream says restarting: no Stop, no typing, until the turn goes on', async () => {
    mount();
    await sendTurn();
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();
    await push('restarting', {});
    expect(await screen.findByText(RESTARTING)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(textbox().disabled).toBe(true);
    await push('text', { messageId: 'm1', delta: 'Back again' });
    await screen.findByText('Back again');
    expect(screen.queryByText(RESTARTING)).toBeNull();
  });

  it('reads the conversation again with a growing wait for as long as it restarts, and stops when it is back', async () => {
    ai.conversation({ id: 'c1', status: 'restarting', lastSeq: 3 });
    ai.seq = 3;
    localStorage.setItem('qd_ai_conversation:1', 'c1');
    let reads = 0;
    ai.overrides.set('GET /conversations/c1', path => {
      if (!/\/conversations\/c1(\?|$)/.test(path)) return undefined;
      reads++;
      if (reads === 1) return undefined;
      if (reads <= 3) return json({ error: 'unavailable', message: 'Down' }, 503);
      ai.conversation({ id: 'c1', status: 'idle', lastSeq: 3 });
      return undefined;
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText(RESTARTING)).toBeTruthy();
    expect(reads).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(reads).toBe(2);
    // the failed read of the retry is not shown as an error, and the next wait is longer
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(reads).toBe(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(reads).toBe(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
    expect(reads).toBe(4);
    expect(screen.queryByText(RESTARTING)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(reads).toBe(4);
  });

  it('stops asking when the panel is closed', async () => {
    ai.conversation({ id: 'c1', status: 'restarting', lastSeq: 3 });
    localStorage.setItem('qd_ai_conversation:1', 'c1');
    let reads = 0;
    ai.overrides.set('GET /conversations/c1', path => {
      if (/\/conversations\/c1(\?|$)/.test(path)) reads++;
      return undefined;
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(reads).toBe(1);
  });
});

describe('the panel: a conversation that cannot be read', () => {
  it('removes the error box once a read works again (Retry)', async () => {
    ai.conversation({ id: 'c1', status: 'idle', lastSeq: 2 });
    localStorage.setItem('qd_ai_conversation:1', 'c1');
    let fail = true;
    ai.overrides.set('GET /conversations/c1', path => (fail && /\/conversations\/c1(\?|$)/.test(path) ? json({ error: 'boom', message: 'The store is down.' }, 500) : undefined));
    mount();
    expect(await screen.findByText(/The store is down\./)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    await waitFor(() => expect(screen.queryByText(/The store is down\./)).toBeNull());
  });

  it('drops a stored conversation that is gone (404) and starts fresh, without an error', async () => {
    localStorage.setItem('qd_ai_conversation:1', 'gone');
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() => expect(localStorage.getItem('qd_ai_conversation:1')).toBeNull());
    expect(screen.queryByText(/not found/i)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the panel: Stop, shell approvals and the data notice', () => {
  it('shows Stop while an approval waits, and posts /stop', async () => {
    waitingConversation();
    mount();
    await screen.findByRole('group', { name: 'Approval: t_change' });
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(bodies('POST', /\/stop$/)).toHaveLength(1));
  });

  it('shows the arguments of a shell call that has no command (shell_stop), and never offers "don\'t ask again" for shell', async () => {
    mount();
    await sendTurn('Stop it');
    await push('tool-call', { callId: 'k1', name: 'shell_stop', title: 'Stops a command', args: { id: 'job-7' }, class: 'change' });
    await push('approval', { id: 'a1', callId: 'k1', tool: 'shell_stop', args: { id: 'job-7' }, class: 'change', canGrant: true, status: 'pending' });
    const card = await screen.findByRole('group', { name: 'Approval: shell_stop' });
    expect(within(card).getByText('id')).toBeTruthy();
    expect(within(card).getByText('job-7')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /Always allow/ })).toBeNull();
  });

  it('says once, to each person, that the conversation goes to the AI service the administrator chose', async () => {
    mount();
    const notice = await screen.findByRole('note');
    expect(notice.textContent).toContain('sent to the AI service your administrator chose');
    fireEvent.click(within(notice).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('note')).toBeNull();
    unmountPanels();
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('the panel: header and empty state', () => {
  it('shows what the assistant can do in an empty conversation, and a starter sends its text', async () => {
    mount();
    expect(await screen.findByText('What can I do for you?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'What is installed on this server?' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(1));
    expect((bodies('POST', /\/messages$/)[0].body as { text: string }).text).toBe('What is installed on this server?');
    // the empty state is gone once the message is in the list
    await waitFor(() => expect(screen.queryByText('What can I do for you?')).toBeNull());
  });

  it('puts the page the person is on first among the starters, sent with the page as context', async () => {
    mount();
    dashboard.state.page = { plugin: 'flows', kind: 'flow', id: '7', title: 'Invoice reminders' };
    fireEvent.click(await screen.findByRole('button', { name: 'Explain “Invoice reminders”' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(1));
    const body = bodies('POST', /\/messages$/)[0].body as { text: string; context: { page?: { id: string } } };
    expect(body.text).toBe('Explain “Invoice reminders”');
    expect(body.context.page?.id).toBe('7');
  });

  it('does not show the empty state in a conversation that has messages', async () => {
    waitingConversation();
    mount();
    await screen.findByRole('group', { name: /Approval/ });
    expect(screen.queryByText('What can I do for you?')).toBeNull();
  });

  it('gives the title the free width, with icon buttons that have names, and marks the active conversation in Recent', async () => {
    waitingConversation();
    ai.conversation({ id: 'c2', title: 'Old chat' });
    mount();
    const title = await screen.findByText('Invoice reminders');
    expect(title.getAttribute('title')).toBe('Invoice reminders');
    const recent = screen.getByRole('button', { name: 'Recent conversations' });
    expect(recent.textContent).toBe('');
    expect(recent.getAttribute('title')).toBe('Recent conversations');
    expect(screen.getByRole('button', { name: 'New conversation' }).textContent).toBe('');
    fireEvent.click(recent);
    expect(recent.getAttribute('aria-expanded')).toBe('true');
    const current = await screen.findByRole('button', { name: 'Invoice reminders' });
    expect(current.getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Old chat' }).getAttribute('aria-current')).toBeNull();
  });

  it('shows "New conversation" in muted text while the conversation has no title', async () => {
    mount();
    const title = await screen.findByText('New conversation', { selector: 'span' });
    expect(title.className).toContain('text-muted');
  });
});

/** Gives the panel's scroll area the measures jsdom does not have. */
function measure(scrollTop: number, scrollHeight = 1000, clientHeight = 400) {
  const area = screen.getByTestId('ai-scroll');
  Object.defineProperty(area, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(area, 'clientHeight', { configurable: true, value: clientHeight });
  area.scrollTop = scrollTop;
  return area;
}

describe('the panel: messages and the working indicator', () => {
  it('shows the person’s message as a bubble on the right', async () => {
    mount();
    await sendTurn('Hello there');
    const bubble = (await screen.findByText('Hello there')).closest('div')!;
    expect(bubble.className).toContain('max-w-[85%]');
    expect(bubble.className).toContain('ml-auto');
  });

  it('shows the working indicator while the turn runs and nothing streams, and removes it when text arrives', async () => {
    mount();
    await sendTurn();
    expect(await screen.findByRole('status', { name: 'The assistant is working…' })).toBeTruthy();
    await push('text', { messageId: 'm1', delta: 'Here' });
    await screen.findByText('Here');
    expect(screen.queryByRole('status', { name: 'The assistant is working…' })).toBeNull();
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists', args: {}, class: 'read' });
    // a running tool row is itself the sign of work
    expect(screen.queryByRole('status', { name: 'The assistant is working…' })).toBeNull();
    await push('tool-result', { callId: 'r1', isError: false, text: 'ok', truncated: false });
    expect(await screen.findByRole('status', { name: 'The assistant is working…' })).toBeTruthy();
    await push('done', { status: 'completed' });
    await waitFor(() => expect(screen.queryByRole('status', { name: 'The assistant is working…' })).toBeNull());
  });

  it('copies the Markdown source of an answer and says Copied, but not while it streams', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mount();
    await sendTurn();
    await push('text', { messageId: 'm1', delta: 'See **bold** text' });
    await screen.findByText('bold');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    // the answer is complete once something else follows it
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists', args: {}, class: 'read' });
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('See **bold** text');
    expect(await screen.findByText('Copied')).toBeTruthy();
  });

  it('follows the end of the conversation only while the person is near it, and offers a jump when they scrolled up', async () => {
    mount();
    await sendTurn();
    const area = measure(100);
    fireEvent.scroll(area);
    expect(screen.queryByRole('button', { name: 'New messages' })).toBeNull();
    await push('text', { messageId: 'm1', delta: 'More' });
    const pill = await screen.findByRole('button', { name: 'New messages' });
    expect(area.scrollTop).toBe(100);
    fireEvent.click(pill);
    expect(area.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: 'New messages' })).toBeNull();
    // near the end: it follows, no pill
    measure(560);
    fireEvent.scroll(area);
    await push('text', { messageId: 'm1', delta: ' again' });
    await screen.findByText('More again');
    expect(screen.queryByRole('button', { name: 'New messages' })).toBeNull();
    expect(area.scrollTop).toBe(1000);
  });

  it('jumps to the end when the person sends, also after scrolling up', async () => {
    mount();
    await sendTurn();
    const area = measure(100);
    fireEvent.scroll(area);
    await push('done', { status: 'completed' });
    await type('Again');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodies('POST', /\/messages$/)).toHaveLength(2));
    expect(area.scrollTop).toBe(1000);
  });
});

describe('the panel: tool rows', () => {
  it('titles a row with the tool’s name and puts the description inside the opened row, with the arguments as a list', async () => {
    mount();
    await sendTurn();
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists the flows', args: { q: 'inv', filter: { status: 'failed' } }, class: 'read' });
    const row = await screen.findByRole('button', { name: /flows_list/ });
    expect(within(row).getByText('flows_list').className).toContain('font-mono');
    expect(screen.queryByText('Lists the flows')).toBeNull();
    fireEvent.click(row);
    expect(screen.getByText('Lists the flows').className).toContain('text-muted');
    expect(screen.getByText('q')).toBeTruthy();
    const block = screen.getByText(/"status": "failed"/);
    expect(block.closest('pre')).toBeTruthy();
    expect(block.closest('pre')!.className).toContain('max-h-40');
    expect(screen.queryByText(/^\{\s*"q"/)).toBeNull();
  });

  it('shows nothing for empty arguments', async () => {
    mount();
    await sendTurn();
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists', args: {}, class: 'read' });
    fireEvent.click(await screen.findByRole('button', { name: /flows_list/ }));
    expect(screen.queryByText('Arguments')).toBeNull();
  });

  it('shows a call that waits for approval as the card only, without a row above it', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    await screen.findByRole('group', { name: /Approval/ });
    expect(screen.queryByRole('button', { name: /t_change.*Waiting for you/ })).toBeNull();
    expect(screen.queryByText('Waiting for you')).toBeNull();
  });
});

describe('the panel: the composer', () => {
  it('grows with its content, capped, and says how to send', async () => {
    mount();
    const box = await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.getByText('Enter to send, Shift+Enter for a new line')).toBeTruthy();
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 96 });
    fireEvent.change(box, { target: { value: 'one\ntwo\nthree' } });
    expect((box as HTMLTextAreaElement).style.height).toBe('96px');
    expect(box.className).toContain('max-h-40');
  });

  it('has no "Fill in" hint under Send, which keeps its name and is disabled while empty', async () => {
    mount();
    await screen.findByRole('textbox', { name: 'Message' });
    expect(screen.queryByTestId('submit-reason')).toBeNull();
    expect(screen.queryByText(/Fill in/)).toBeNull();
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.title).toBe('');
  });

  it('shows Stop as a neutral outlined button with an icon, not in the primary style', async () => {
    mount();
    await sendTurn();
    const stop = await screen.findByRole('button', { name: 'Stop' });
    expect(stop.className).not.toContain('bg-primary');
    expect(stop.className).toContain('border');
    expect(stop.querySelector('svg')).toBeTruthy();
  });

  it('attaches with an icon button', async () => {
    ai.status = { ...ai.status, assistant: { capabilities: { images: true } } };
    mount();
    const attach = await screen.findByRole('button', { name: 'Attach files' });
    expect(attach.querySelector('svg')).toBeTruthy();
    expect(attach.textContent).toBe('');
  });
});

describe('the panel: focus when a row and a card swap', () => {
  const callRow = () => screen.findByRole('button', { name: /t_change/ });

  it('moves the focus into the card when it replaces the row that had the focus, and not otherwise', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    const row = await callRow();
    row.focus();
    await push('approval', APPROVAL);
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    expect(card.contains(document.activeElement)).toBe(true);
    unmountPanels();

    ai = new FakeAi();
    localStorage.clear();
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await callRow();
    const field = textbox();
    field.focus();
    await push('approval', APPROVAL);
    await screen.findByRole('group', { name: 'Approval: t_change' });
    expect(document.activeElement).toBe(field);
  });

  it('gives the focus back to the row when the card that had it is decided', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    const run = within(card).getByRole('button', { name: 'Run' });
    run.focus();
    fireEvent.click(run);
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    await push('approval-decided', { approvalId: 'a1' });
    const row = await callRow();
    expect(document.activeElement).toBe(row);
  });

  it('gives the focus back to the row even when the busy card loses it first (Chrome blurs a button that becomes disabled)', async () => {
    ai.overrides.set('POST /conversations/c1/approvals/', () => {
      (document.activeElement as HTMLElement | null)?.blur();
      return json({}, 202);
    });
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    const card = await screen.findByRole('group', { name: 'Approval: t_change' });
    const run = within(card).getByRole('button', { name: 'Run' });
    run.focus();
    fireEvent.click(run);
    await waitFor(() => expect(bodies('POST', /approvals\/a1$/)).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(document.body));
    await push('approval-decided', { approvalId: 'a1' });
    const row = await callRow();
    expect(document.activeElement).toBe(row);
  });

  it('does not take the focus back when it was elsewhere', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    await screen.findByRole('group', { name: 'Approval: t_change' });
    const field = textbox();
    field.focus();
    await push('approval-decided', { approvalId: 'a1' });
    await callRow();
    expect(document.activeElement).toBe(field);
  });
});

describe('the panel: scrolling, copy and starters, second round', () => {
  it('opens a conversation at its end, also when the person had scrolled up in the one before', async () => {
    ai.conversation({ id: 'c2', title: 'Old chat' });
    ai.messages.c2 = [{ id: 'n0', conversationId: 'c2', index: 0, role: 'user', parts: [{ kind: 'text', text: 'Old question' }], createdAt: '' }];
    waitingConversation();
    mount();
    await screen.findByRole('group', { name: /Approval/ });
    const area = measure(100);
    fireEvent.scroll(area);
    fireEvent.click(screen.getByRole('button', { name: 'Recent conversations' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Old chat' }));
    await screen.findByText('Old question');
    expect(area.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: 'New messages' })).toBeNull();
  });

  it('keeps following the end when something grows without a new item (the restart line)', async () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { observers.push(cb); } observe() {} disconnect() {} unobserve() {} });
    mount();
    await sendTurn();
    const area = measure(600);
    fireEvent.scroll(area);
    area.scrollTop = 600;
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: 1200 });
    act(() => observers.forEach(cb => cb()));
    expect(area.scrollTop).toBe(1200);
  });

  it('does not pull a person who scrolled up down to a card that arrives', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      mount();
      await sendTurn('Change it');
      fireEvent.scroll(measure(100));
      await push('tool-call', CALL);
      await push('approval', APPROVAL);
      await screen.findByRole('group', { name: 'Approval: t_change' });
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(await screen.findByRole('button', { name: 'New messages' })).toBeTruthy();
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  async function answer() {
    mount();
    await sendTurn();
    await push('text', { messageId: 'm1', delta: 'Some **text**' });
    await push('tool-call', { callId: 'r1', name: 'flows_list', title: 'Lists', args: {}, class: 'read' });
    return screen.findByRole('button', { name: 'Copy' });
  }

  it('copies through a hidden field when the clipboard API is not there (plain HTTP)', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    const exec = vi.fn(() => true);
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    try {
      const copy = await answer();
      copy.focus();
      // select() focuses a field in a browser
      const select = vi.spyOn(HTMLTextAreaElement.prototype, 'select').mockImplementation(function (this: HTMLTextAreaElement) { this.focus(); });
      fireEvent.click(copy);
      expect(await screen.findByText('Copied')).toBeTruthy();
      expect(exec).toHaveBeenCalledWith('copy');
      expect(select).toHaveBeenCalled();
      expect(document.activeElement).toBe(copy);
      expect(document.querySelector('textarea[readonly]')).toBeNull();
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }
  });

  it('says Copy failed when neither way works', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    (document as unknown as { execCommand: unknown }).execCommand = vi.fn(() => false);
    try {
      fireEvent.click(await answer());
      expect(await screen.findByText('Copy failed')).toBeTruthy();
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }
  });

  it('shows no working dots under a card that waits for the person', async () => {
    mount();
    await sendTurn('Change it');
    await push('tool-call', CALL);
    await push('approval', APPROVAL);
    await screen.findByRole('group', { name: 'Approval: t_change' });
    expect(screen.queryByRole('status', { name: 'The assistant is working…' })).toBeNull();
  });

  it('draws the empty state’s mark as an icon, not an emoji', async () => {
    mount();
    const heading = await screen.findByText('What can I do for you?');
    expect(heading.parentElement!.parentElement!.querySelector('svg')).toBeTruthy();
    expect(document.body.textContent).not.toContain('✨');
  });
});
