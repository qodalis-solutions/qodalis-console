import { describe, expect, it } from 'vitest';
import type { StreamEvent } from '@qodalis/console-kit';
import { addUser, emptyView, fromMessages, reduce, type ConversationView, type ViewItem } from './conversation';
import type { StoredMessage } from './api';
import vectors from './test/vectors.json';

interface Case {
  name: string;
  actions: Array<{ send?: string; approve?: string; deny?: string; expectError?: unknown }>;
  events: Array<{ type: string; data?: Record<string, unknown> }>;
  messages: Array<{ role: 'user' | 'assistant' | 'tool'; parts?: Array<Record<string, unknown>>; result?: { callId: string; text: string; isError: boolean } }>;
}
const cases = (vectors as unknown as { turns: { cases: Case[] } }).turns.cases;
const find = (name: string) => cases.find(c => c.name.startsWith(name))!;

/** The stored stream of a case: seq from 1, and the `messageId` the server puts on text (a new one for every model call). */
function stream(c: Case): StreamEvent[] {
  let message = 0;
  let afterTool = false;
  // The vectors leave generated ids out: an approval gets one here, and a decision names the oldest one still open
  const open: string[] = [];
  return c.events.map((event, i) => {
    if (event.type === 'approval') {
      open.push(`a${i}`);
      return { seq: i + 1, type: event.type, data: { id: `a${i}`, ...event.data } };
    }
    if (event.type === 'approval-decided') return { seq: i + 1, type: event.type, data: { approvalId: open.shift(), ...event.data } };
    if (event.type === 'turn') afterTool = false;
    if (event.type === 'tool-result') afterTool = true;
    if (event.type === 'text' || event.type === 'reasoning') {
      if (afterTool) {
        message++;
        afterTool = false;
      }
      return { seq: i + 1, type: event.type, data: { messageId: `m${message}`, ...event.data } };
    }
    if (event.type === 'done') message++;
    return { seq: i + 1, type: event.type, data: event.data ?? {} };
  });
}

/** A view built from the events of a case, the person's messages put in front of each `turn` as the panel does. */
function replay(c: Case): ConversationView {
  const sends = c.actions.flatMap(a => (a.send !== undefined ? [a.send] : []));
  let view = emptyView();
  let n = 0;
  for (const event of stream(c)) {
    if (event.type === 'turn' && sends[n] !== undefined) view = addUser(view, sends[n++]);
    view = reduce(view, event);
  }
  return view;
}

function stored(c: Case): StoredMessage[] {
  return c.messages.map((m, index) => ({
    id: `s${index}`, conversationId: 'c', index, role: m.role, parts: (m.parts ?? []) as StoredMessage['parts'], ...(m.result ? { result: { ...m.result, truncated: false } } : {}), createdAt: '2026-12-30T10:00:00Z',
  }));
}

/** What both ways of building a view must agree on (ids, titles and classes are not stored with a message). */
function essence(items: ViewItem[]) {
  return items.map(item =>
    item.kind === 'user' ? { kind: 'user', text: item.text }
      : item.kind === 'assistant' ? { kind: 'assistant', text: item.text }
        : { kind: 'tool', callId: item.callId, name: item.name, args: item.args, state: item.state, result: item.result ? { text: item.result.text, isError: item.result.isError } : undefined },
  );
}

describe('reduce: the events of the turns vectors', () => {
  it('concatenates text deltas of one message', () => {
    const view = replay(find('a plain answer'));
    expect(essence(view.items)).toEqual([{ kind: 'user', text: 'Hi' }, { kind: 'assistant', text: 'Hello' }]);
    expect(view.status).toBe('idle');
    expect(view.lastSeq).toBe(5);
  });

  it('starts a new assistant item for another messageId', () => {
    const c = find('a read tool runs without an approval');
    const view = replay(c);
    expect(view.items.map(i => i.kind)).toEqual(['user', 'tool', 'assistant']);
    expect(view.items[1]).toMatchObject({ kind: 'tool', callId: 'c1', name: 't_read', cls: 'read', state: 'done', args: { q: 'x' }, result: { text: 'read:x', isError: false } });
  });

  it('a tool-call is running until its result; an error result makes it error', () => {
    const c = find('an unknown tool gives an error result');
    const events = stream(c);
    const upToCall = events.slice(0, events.findIndex(e => e.type === 'tool-result'));
    const running = upToCall.reduce(reduce, addUser(emptyView(), 'Go'));
    expect(running.items[1]).toMatchObject({ kind: 'tool', state: 'running' });
    expect(running.status).toBe('running');
    expect(replay(c).items[1]).toMatchObject({ kind: 'tool', state: 'error', result: { isError: true } });
  });

  it('an approval makes the call wait with its card; done says the turn waits; approval-decided clears the card', () => {
    const c = find('a change asks, the tool has not run');
    const events = stream(c);
    const at = (type: string) => events.findIndex(e => e.type === type);
    const waiting = events.slice(0, at('approval-decided')).reduce(reduce, addUser(emptyView(), 'Change it'));
    expect(waiting.status).toBe('waiting_approval');
    const tool = waiting.items.find(i => i.kind === 'tool')!;
    expect(tool).toMatchObject({ state: 'waiting', approval: { tool: 't_change', canGrant: true, args: { v: '1' }, preview: [{ type: 'text', value: 'Will set 1' }] } });
    const decided = reduce(waiting, events[at('approval-decided')]);
    expect(decided.status).toBe('running');
    expect(decided.items.find(i => i.kind === 'tool')).toMatchObject({ state: 'running' });
    expect((decided.items.find(i => i.kind === 'tool') as { approval?: unknown }).approval).toBeUndefined();
    const end = replay(c);
    expect(end.status).toBe('idle');
    expect(end.items.find(i => i.kind === 'tool')).toMatchObject({ state: 'done', result: { text: 'changed:1' } });
  });

  it('a denied call ends as an error result, and one of two approvals leaves the other waiting', () => {
    const view = replay(find('deny gives the model an error result'));
    expect(view.items.find(i => i.kind === 'tool')).toMatchObject({ state: 'error', result: { isError: true } });
    const batch = find('a read and a change in one batch');
    const events = stream(batch);
    const waiting = events.slice(0, events.findIndex(e => e.type === 'done')).reduce(reduce, addUser(emptyView(), 'Do both'));
    expect(waiting.items.filter(i => i.kind === 'tool').map(i => (i as { state: string }).state)).toEqual(['done', 'waiting']);
  });

  it('done sets the status: completed, error with its code, and limit', () => {
    const error = replay(find('an auth error is final'));
    expect(error.status).toBe('error');
    expect(error.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    const limit = replay(find('maxSteps stops'));
    expect(limit.status).toBe('idle');
    expect(limit.error?.code).toBe('limit');
  });

  it('ignores an event with seq <= lastSeq', () => {
    const events = stream(find('a plain answer'));
    const view = events.reduce(reduce, addUser(emptyView(), 'Hi'));
    expect(events.reduce(reduce, view)).toEqual(view);
    expect(reduce(view, { seq: 2, type: 'text', data: { messageId: 'm0', delta: 'again' } })).toBe(view);
  });

  it('keeps the usage, the title and the reasoning', () => {
    let view = reduce(emptyView(), { seq: 1, type: 'reasoning', data: { messageId: 'a', delta: 'think' } });
    view = reduce(view, { seq: 2, type: 'reasoning', data: { messageId: 'a', delta: 'ing' } });
    view = reduce(view, { seq: 3, type: 'title', data: { title: 'Invoices' } });
    view = reduce(view, { seq: 4, type: 'usage', data: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, usedToday: 3, dailyLimit: 10 } });
    expect(view.items).toEqual([{ kind: 'assistant', id: 'a', text: '', reasoning: 'thinking' }]);
    expect(view.title).toBe('Invoices');
    expect(view.usage).toEqual({ usedToday: 3, dailyLimit: 10 });
  });
});

/** The vectors match events partly (a key they leave out is not compared): only a case whose events say everything the view shows can be replayed. */
const complete = (c: Case) =>
  c.events.every(e =>
    e.type === 'text' ? typeof e.data?.delta === 'string'
      : e.type === 'tool-call' ? typeof e.data?.name === 'string' && e.data?.args !== undefined
        : e.type === 'tool-result' ? typeof e.data?.text === 'string' && typeof e.data?.isError === 'boolean'
          : true);
const replayable = cases.filter(c => c.messages.length > 0 && complete(c));

describe('fromMessages', () => {
  it('has cases to compare', () => {
    expect(replayable.length).toBeGreaterThanOrEqual(5);
  });

  it.each(replayable.map(c => [c.name, c] as const))('%s: the stored messages give the view the events give', (_name, c) => {
    expect(essence(fromMessages(stored(c), []).items)).toEqual(essence(replay(c).items));
  });

  it('puts a pending approval on its call and the status on waiting_approval', () => {
    const c = find('a change asks, the tool has not run');
    const messages = stored(c).slice(0, 2);
    messages[1] = { ...messages[1] };
    const view = fromMessages(messages, [{ id: 'a1', callId: 'c1', tool: 't_change', args: { v: '1' }, canGrant: true, class: 'change', status: 'pending', preview: [] }]);
    expect(view.status).toBe('waiting_approval');
    expect(view.items[2]).toMatchObject({ kind: 'tool', callId: 'c1', state: 'waiting', cls: 'change', approval: { id: 'a1', canGrant: true } });
  });

  it('a call without a result and without an approval is running', () => {
    const view = fromMessages(stored(find('a change asks, the tool has not run')).slice(0, 2), []);
    expect(view.items[2]).toMatchObject({ kind: 'tool', state: 'running' });
  });

  it('names the attached files of a message', () => {
    const view = fromMessages([{ id: 'a', conversationId: 'c', index: 0, role: 'user', createdAt: '', parts: [{ kind: 'text', text: 'Look' }, { kind: 'image', mediaType: 'image/png', data: 'AA' }, { kind: 'file', name: 'a.pdf', mediaType: 'application/pdf', data: 'AA' }] }], []);
    expect(view.items[0]).toEqual({ kind: 'user', text: 'Look', files: ['image', 'a.pdf'] });
  });
});
