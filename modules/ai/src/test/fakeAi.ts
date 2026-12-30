import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { Approval, ConversationInfo, StoredMessage } from '../api';

const encoder = new TextEncoder();

/** A scripted assistant server for the tests: the routes of the API, a live event stream the test pushes into, and what to answer instead. */
export class FakeAi {
  status: Record<string, unknown> = {
    configured: true, canAdmin: false, assistant: { capabilities: { tools: true } }, shell: false, budget: { usedToday: 100, dailyLimit: 1000 },
  };
  conversations: ConversationInfo[] = [];
  messages: Record<string, StoredMessage[]> = {};
  approvals: Record<string, Approval[]> = {};
  usage: unknown = { items: [], total: 0 };
  usageAll: unknown = { items: [], total: 0, byDay: [] };
  /** Answers by `METHOD path-prefix` instead of the default one (a Response, or a function of the path). */
  overrides = new Map<string, (path: string, init?: RequestInit) => Response | undefined>();
  /** The `after` of every event stream that was opened. */
  opened: string[] = [];
  seq = 0;
  private controllers = new Set<ReadableStreamDefaultController<Uint8Array>>();

  /** Pushes a stream event to every open stream. */
  emit(type: string, data: unknown, seq = ++this.seq): void {
    this.seq = Math.max(this.seq, seq);
    const text = `event: ${type}\nid: ${seq}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const controller of this.controllers) controller.enqueue(encoder.encode(text));
  }

  conversation(over: Partial<ConversationInfo> = {}): ConversationInfo {
    const info: ConversationInfo = { id: 'c1', title: 'Invoice reminders', status: 'idle', lastSeq: 0, createdAt: '2026-12-30T09:00:00Z', updatedAt: '2026-12-30T09:30:00Z', ...over };
    this.conversations = [info, ...this.conversations.filter(c => c.id !== info.id)];
    return info;
  }

  server: FakeServer = async (path, init) => {
    const [url, query = ''] = path.split('?');
    const method = init?.method ?? 'GET';
    const rest = url.replace('/api/v1/qd/ai', '');
    for (const [key, answer] of this.overrides) {
      const [m, prefix] = key.split(' ');
      if (m === method && rest.startsWith(prefix)) {
        const response = answer(path, init);
        if (response) return response;
      }
    }
    if (rest === '/status') return json(this.status);
    if (rest === '/usage') return json(this.usage);
    if (rest === '/usage/all') return json(this.usageAll);
    if (rest === '/conversations' && method === 'POST') {
      const created = this.conversation({ id: 'c1', title: '' });
      return json(created, 201);
    }
    if (rest === '/conversations') {
      const q = new URLSearchParams(query);
      const text = (q.get('q') ?? '').toLowerCase();
      const all = this.conversations.filter(c => c.title.toLowerCase().includes(text));
      const size = Number(q.get('size') ?? 50);
      const page = Number(q.get('page') ?? 1);
      return json({ items: all.slice((page - 1) * size, page * size), total: all.length });
    }
    const match = /^\/conversations\/([^/]+)(?:\/(.*))?$/.exec(rest);
    if (!match) return json({ error: 'not_found' }, 404);
    const [, id, tail] = match;
    const conversation = this.conversations.find(c => c.id === id);
    if (!conversation) return json({ error: 'not_found', message: 'Conversation not found.' }, 404);
    if (!tail && method === 'GET') return json({ ...conversation, approvals: this.approvals[id] ?? [] });
    if (!tail && method === 'DELETE') {
      this.conversations = this.conversations.filter(c => c.id !== id);
      return new Response(null, { status: 204 });
    }
    if (tail === 'messages' && method === 'GET') {
      // As the server pages: a size from 1 to 100
      const size = Number(new URLSearchParams(query).get('size') ?? 50);
      if (!Number.isInteger(size) || size < 1 || size > 100) return json({ error: 'bad_request', message: 'size must be a whole number from 1 to 100' }, 400);
      const items = this.messages[id] ?? [];
      return json({ items, total: items.length });
    }
    if (tail === 'messages' && method === 'POST') return json({ turnId: 't1', seq: this.seq + 1 }, 202);
    if (tail === 'events') {
      this.opened.push(new URLSearchParams(query).get('after') ?? '');
      const signal = init?.signal;
      const stream = new ReadableStream<Uint8Array>({
        start: controller => {
          this.controllers.add(controller);
          signal?.addEventListener('abort', () => {
            this.controllers.delete(controller);
            try {
              controller.close();
            } catch {
              // already closed
            }
          });
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (tail?.startsWith('approvals/') || tail === 'stop' || tail === 'continue') return json({}, 202);
    return json({ error: 'not_found' }, 404);
  };
}

export const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
