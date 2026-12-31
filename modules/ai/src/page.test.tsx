// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FakeAi } from './test/fakeAi';
import type { ConversationInfo } from './api';

let ai: FakeAi;
let dashboard: ReturnType<typeof fakeConsole>;
let unmount: (() => void) | undefined;

async function renderPage(options: { path?: string; permissions?: string[] } = {}) {
  dashboard = fakeConsole('ai', { server: ai.server, ...options });
  unmount = await mountExtension(extension as ConsoleExtension, dashboard.context);
}
const listCalls = () => dashboard.state.requests.filter(r => r.method === 'GET' && /\/ai\/conversations\?/.test(r.path)).map(r => new URLSearchParams(r.path.split('?')[1]));
const many = (n: number): ConversationInfo[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, title: `Chat ${i + 1}`, status: 'idle', lastSeq: 0, createdAt: '2026-12-30T09:00:00Z', updatedAt: '2026-12-30T09:30:00Z' }));

beforeEach(() => {
  ai = new FakeAi();
  localStorage.clear();
});
const reset = () => {
  unmount?.();
  unmount = undefined;
  cleanup();
};
afterEach(reset);

describe('History', () => {
  it('lists the conversations, newest first as the server gives them', async () => {
    ai.conversations = many(3);
    await renderPage();
    expect(await screen.findByText('Chat 1')).toBeTruthy();
    expect(screen.getByText('Chat 3')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true');
  });

  it('is titled Assistant activity', async () => {
    await renderPage();
    expect(await screen.findByRole('heading', { name: 'Assistant activity' })).toBeTruthy();
  });

  it('shows the state of a conversation as a badge in the colour of its meaning', async () => {
    const at = (id: string, status: ConversationInfo['status']): ConversationInfo => ({ id, title: `Chat ${id}`, status, lastSeq: 0, createdAt: '2026-12-30T09:00:00Z', updatedAt: '2026-12-30T09:30:00Z' });
    ai.conversations = [at('a', 'waiting_approval'), at('b', 'running'), at('c', 'interrupted'), at('d', 'restarting'), at('e', 'idle')];
    await renderPage();
    await screen.findByText('Chat a');
    const colour = (label: string) => screen.getByText(label).className;
    expect(colour('Waiting for approval')).toContain('text-warning');
    expect(colour('Running')).toContain('text-info');
    expect(colour('Interrupted')).toContain('text-error');
    expect(colour('Restarting')).toContain('text-warning');
    expect(colour('Idle')).toContain('text-muted');
  });

  it('is paged with the page and the size in the URL', async () => {
    ai.conversations = many(120);
    await renderPage();
    await screen.findByText('Chat 1');
    expect(listCalls()[0].get('page')).toBe('1');
    fireEvent.click(await screen.findByRole('button', { name: /next/i }));
    await waitFor(() => expect(dashboard.state.path).toBe('/?page=2'));
    await waitFor(() => expect(listCalls().some(q => q.get('page') === '2')).toBe(true));
  });

  it('starts on the page of the URL and goes back when the rows shrank under it', async () => {
    ai.conversations = many(45);
    await renderPage({ path: '/?page=9' });
    // 45 rows on pages of 20: the last page is the third
    await waitFor(() => expect(dashboard.state.path).toBe('/?page=3'));
  });

  it('searches the titles', async () => {
    ai.conversations = many(12);
    await renderPage();
    await screen.findByText('Chat 1');
    const box = screen.getByRole('searchbox', { name: 'Search titles' });
    fireEvent.change(box, { target: { value: 'Chat 11' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(dashboard.state.path).toBe('/?q=Chat+11'));
    expect(await screen.findByText('Chat 11')).toBeTruthy();
    expect(screen.queryByText('Chat 2')).toBeNull();
    expect(listCalls().at(-1)!.get('q')).toBe('Chat 11');
  });

  it('deletes a conversation after a confirmation', async () => {
    ai.conversations = many(2);
    await renderPage();
    await screen.findByText('Chat 1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Chat 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete conversation' });
    expect(within(dialog).getByText(/Chat 1/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Chat 1')).toBeNull());
    expect(dashboard.state.requests.some(r => r.method === 'DELETE' && r.path.endsWith('/conversations/c1'))).toBe(true);
    expect(screen.getByText('Chat 2')).toBeTruthy();
  });

  it('says why a running conversation was not deleted (409)', async () => {
    ai.conversations = many(1);
    ai.overrides.set('DELETE /conversations/c1', () => json({ error: 'turn_running', message: 'The conversation is running a turn. Stop it first.' }, 409));
    await renderPage();
    await screen.findByText('Chat 1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Chat 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete conversation' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByText('The conversation is running a turn. Stop it first.')).toBeTruthy();
    expect(screen.getByText('Chat 1')).toBeTruthy();
  });

  it('opens a conversation to read it, and hands it to the panel', async () => {
    ai.conversations = many(1);
    ai.messages.c1 = [
      { id: 'm0', conversationId: 'c1', index: 0, role: 'user', parts: [{ kind: 'text', text: 'What failed last night?' }], createdAt: '' },
      { id: 'm1', conversationId: 'c1', index: 1, role: 'assistant', parts: [{ kind: 'text', text: 'The nightly job.' }], createdAt: '' },
    ];
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Chat 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chat 1' });
    expect(await within(dialog).findByText('The nightly job.')).toBeTruthy();
    // A transcript: nobody decides or types here
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue in the assistant panel' }));
    expect(localStorage.getItem('qd_ai_conversation:1')).toBe('c1');
  });

  it('keeps a call that waits for approval as a row in a transcript, with no card and no working dots', async () => {
    ai.conversations = many(1);
    ai.conversations[0] = { ...ai.conversations[0], status: 'running' };
    ai.messages.c1 = [{ id: 'm1', conversationId: 'c1', index: 0, role: 'assistant', parts: [{ kind: 'tool-call', callId: 'k1', name: 't_change', args: { v: '1' } }], createdAt: '' }];
    ai.approvals.c1 = [{ id: 'a1', callId: 'k1', tool: 't_change', args: { v: '1' }, class: 'change', canGrant: true, status: 'pending' }];
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Chat 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chat 1' });
    expect(await within(dialog).findByRole('button', { name: /t_change/ })).toBeTruthy();
    expect(within(dialog).queryByRole('group')).toBeNull();
    expect(within(dialog).queryByRole('status')).toBeNull();
  });

  it('shows an empty list and a failed load as such', async () => {
    await renderPage();
    expect(await screen.findByText('No conversations yet. Ask the assistant something from any page.')).toBeTruthy();
    reset();
    ai.overrides.set('GET /conversations', () => json({ error: 'boom', message: 'The store is down.' }, 500));
    await renderPage();
    expect((await screen.findByText(/The store is down\./)).textContent).toContain('The store is down.');
  });

  it('links the assistant’s settings for ai:admin only', async () => {
    await renderPage();
    await screen.findByText(/No conversations yet/);
    expect(screen.queryByRole('link', { name: 'Assistant settings' })).toBeNull();
    reset();
    ai.status = { ...ai.status, canAdmin: true };
    await renderPage();
    const link = await screen.findByRole('link', { name: 'Assistant settings' });
    expect(link.getAttribute('href')).toBe('/qd/admin/plugins/ai');
  });
});

describe('Usage', () => {
  const day = (d: string, n: number) => ({ day: d, input: n, output: n * 2, cacheRead: 0, cacheWrite: 0, billable: n * 3 });

  it('shows the person’s own days, without any model column', async () => {
    ai.usage = { items: [day('2026-12-30', 100), day('2026-12-29', 50)], total: 2 };
    await renderPage({ path: '/?tab=usage', permissions: ['ai:use'] });
    expect(await screen.findByText('2026-12-30')).toBeTruthy();
    expect(screen.getByText('2026-12-29')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Model' })).toBeNull();
    expect(screen.queryByText('Everyone')).toBeNull();
    expect(dashboard.state.requests.some(r => r.path.includes('/usage/all'))).toBe(false);
  });

  it('shows a model column only when the server sent models (ai:admin)', async () => {
    ai.usage = { items: [{ ...day('2026-12-30', 100), model: 'm-1' }], total: 1 };
    await renderPage({ path: '/?tab=usage', permissions: ['ai:use'] });
    expect(await screen.findByRole('columnheader', { name: 'Model' })).toBeTruthy();
  });

  it('pages the days with the pager in the URL', async () => {
    ai.usage = { items: [day('2026-12-30', 1)], total: 120 };
    await renderPage({ path: '/?tab=usage', permissions: ['ai:use'] });
    fireEvent.click(await screen.findByRole('button', { name: /next/i }));
    await waitFor(() => expect(dashboard.state.path).toBe('/?tab=usage&upage=2'));
    await waitFor(() => expect(dashboard.state.requests.some(r => /\/usage\?.*page=2/.test(r.path))).toBe(true));
  });

  it('with ai:audit shows everyone, per person, paged', async () => {
    ai.usage = { items: [], total: 0 };
    ai.usageAll = { items: [{ userId: 'u1', userName: 'ann', input: 10, output: 20, cacheRead: 0, cacheWrite: 0, billable: 30 }], total: 1, byDay: [day('2026-12-30', 10)] };
    await renderPage({ path: '/?tab=usage', permissions: ['ai:use', 'ai:audit'] });
    expect(await screen.findByText('Everyone')).toBeTruthy();
    expect(await screen.findByText('ann')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Model' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
  });

  it('shows the person\'s id when the server sent no name, and a cost column only when some row has a cost', async () => {
    ai.usage = { items: [], total: 0 };
    const row = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0, billable: 30 };
    ai.usageAll = { items: [{ userId: 'u1', userName: 'ann', ...row, cost: 1.25 }, { userId: 'u2', ...row, cost: null }], total: 2, byDay: [{ ...day('2026-12-30', 10), cost: 0.5 }] };
    await renderPage({ path: '/?tab=usage', permissions: ['ai:use', 'ai:audit'] });
    expect(await screen.findByText('ann')).toBeTruthy();
    expect(screen.getByText('u2')).toBeTruthy();
    expect(screen.getAllByRole('columnheader', { name: 'Cost' }).length).toBeGreaterThan(0);
    expect(screen.getByText('1.25')).toBeTruthy();
  });
});

describe('the module', () => {
  it('registers a panel with the Assistant label and Mod+J, and a palette', () => {
    const e = extension as ConsoleExtension;
    expect(e.panel?.label).toBe('Assistant');
    expect(e.panel?.shortcut).toBe('mod+j');
    expect(e.panel?.labels?.de).toBe('Assistent');
    expect(e.panel?.labels?.ro).toBe('Asistent');
    expect(typeof e.palette).toBe('function');
  });

  it('offers the palette entries: ask, history and usage', async () => {
    const { context } = fakeConsole('ai', { server: ai.server });
    const entries = await (extension as ConsoleExtension).palette!(context, '');
    expect(entries.map(entry => entry.path)).toEqual(['/', '/?tab=usage']);
    expect(entries.map(e => e.label)).toEqual(['Assistant activity: History', 'Assistant activity: Usage']);
  });

  it('says the server plugin is missing when its API is', async () => {
    ai.overrides.set('GET /status', () => new Response('<!DOCTYPE html><html><body><pre>Cannot GET /api/v1/qd/ai/status</pre></body></html>', { status: 404, headers: { 'Content-Type': 'text/html' } }));
    await renderPage();
    expect(await screen.findByTestId('missing-server-plugin')).toBeTruthy();
  });
});
