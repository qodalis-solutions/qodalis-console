import type { StreamEvent } from '@qodalis/console-kit';
import type { Approval, OutputBlock, StoredMessage } from './api';

/** What the person sees of a conversation, built from its stored messages and then kept up to date by the stream's events. Pure: no fetching here. */
export interface ConversationView {
  items: ViewItem[];
  status: 'idle' | 'running' | 'waiting_approval' | 'interrupted' | 'error';
  /** The `seq` of the last event applied: an event at or below it changes nothing. */
  lastSeq: number;
  title?: string;
  usage?: UsageView;
  error?: { code: string; message: string };
}

export interface UsageView {
  usedToday: number;
  dailyLimit: number;
}

export interface ToolResultView {
  text: string;
  isError: boolean;
  blocks?: OutputBlock[];
  truncated?: boolean;
}

/** An approval waiting for the person (the card of a call). */
export type ApprovalView = Approval;

export type ViewItem =
  | { kind: 'user'; text: string; files?: string[] }
  | { kind: 'assistant'; id: string; text: string; reasoning: string }
  | {
      kind: 'tool';
      callId: string;
      name: string;
      title: string;
      args: unknown;
      cls: string;
      state: 'running' | 'done' | 'error' | 'waiting';
      result?: ToolResultView;
      approval?: ApprovalView;
    };

export type ToolItem = Extract<ViewItem, { kind: 'tool' }>;

export const emptyView = (): ConversationView => ({ items: [], status: 'idle', lastSeq: 0 });

/** The person's message, shown at once when it is sent (the server stores it and does not stream it). */
export function addUser(view: ConversationView, text: string, files?: string[]): ConversationView {
  return { ...view, items: [...view.items, { kind: 'user', text, ...(files?.length ? { files } : {}) }] };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Maps one item of the list, keeping the others (and the list itself when nothing matched). */
function mapTool(items: ViewItem[], callId: string, change: (item: ToolItem) => ToolItem): ViewItem[] {
  let found = false;
  const next = items.map(item => {
    if (item.kind !== 'tool' || item.callId !== callId) return item;
    found = true;
    return change(item);
  });
  return found ? next : items;
}

function appendText(items: ViewItem[], id: string, field: 'text' | 'reasoning', delta: string): ViewItem[] {
  const at = items.findIndex(item => item.kind === 'assistant' && item.id === id);
  if (at < 0) return [...items, { kind: 'assistant', id, text: '', reasoning: '', [field]: delta }];
  return items.map((item, i) => (i === at && item.kind === 'assistant' ? { ...item, [field]: item[field] + delta } : item));
}

const hasWaiting = (items: ViewItem[]) => items.some(item => item.kind === 'tool' && item.state === 'waiting');

/** Applies one stream event. An event with `seq <= lastSeq` was already applied (a reconnect repeats some) and changes nothing. */
export function reduce(view: ConversationView, event: StreamEvent): ConversationView {
  if (event.seq <= view.lastSeq) return view;
  const data = record(event.data);
  const next: ConversationView = { ...view, lastSeq: event.seq };
  switch (event.type) {
    case 'turn':
      return { ...next, status: 'running', error: undefined };
    case 'text':
      return { ...next, items: appendText(view.items, str(data.messageId), 'text', str(data.delta)) };
    case 'reasoning':
      return { ...next, items: appendText(view.items, str(data.messageId), 'reasoning', str(data.delta)) };
    case 'tool-call': {
      const callId = str(data.callId);
      if (view.items.some(item => item.kind === 'tool' && item.callId === callId)) return next;
      const name = str(data.name);
      const item: ToolItem = { kind: 'tool', callId, name, title: str(data.title) || name, args: data.args ?? {}, cls: str(data.class) || 'read', state: 'running' };
      return { ...next, items: [...view.items, item] };
    }
    case 'tool-result': {
      const result: ToolResultView = {
        text: str(data.text),
        isError: data.isError === true,
        ...(Array.isArray(data.blocks) ? { blocks: data.blocks as OutputBlock[] } : {}),
        ...(data.truncated === true ? { truncated: true } : {}),
      };
      const items = mapTool(view.items, str(data.callId), item => ({ ...item, state: result.isError ? 'error' : 'done', result, approval: undefined }));
      return { ...next, items };
    }
    case 'approval': {
      const approval = data as unknown as Approval;
      const items = mapTool(view.items, approval.callId, item => ({ ...item, state: 'waiting', cls: str(approval.class) || item.cls, approval }));
      return { ...next, items, status: 'waiting_approval' };
    }
    case 'approval-decided': {
      // The decided card is gone; the call runs (approved) or ends with its refusal (denied) in the next event
      const items = view.items.map(item => (item.kind === 'tool' && item.state === 'waiting' && item.approval?.id === str(data.approvalId) ? { ...item, state: 'running' as const, approval: undefined } : item));
      return { ...next, items, status: hasWaiting(items) ? 'waiting_approval' : 'running' };
    }
    case 'usage':
      return typeof data.usedToday === 'number' && typeof data.dailyLimit === 'number' ? { ...next, usage: { usedToday: data.usedToday, dailyLimit: data.dailyLimit } } : next;
    case 'title':
      return { ...next, title: str(data.title) };
    case 'done': {
      const status = str(data.status);
      if (status === 'waiting_approval') return { ...next, status: 'waiting_approval' };
      if (status === 'error') return { ...next, status: 'error', error: { code: str(data.code) || 'error', message: str(data.message) } };
      // `limit` (steps, budget) and `stopped` end the turn; a limit says why
      return { ...next, status: 'idle', error: status === 'limit' ? { code: str(data.code) || 'limit', message: str(data.message) } : undefined };
    }
    default:
      return next;
  }
}

/** The view of the stored messages; `pending` are the approvals still waiting (they put their call to `waiting`). */
export function fromMessages(messages: StoredMessage[], pending: Approval[]): ConversationView {
  const items: ViewItem[] = [];
  const results = new Map<string, NonNullable<StoredMessage['result']>>();
  for (const message of messages) if (message.role === 'tool' && message.result) results.set(message.result.callId, message.result);
  const waiting = new Map(pending.map(approval => [approval.callId, approval]));
  for (const message of messages) {
    if (message.role === 'user') {
      const text = message.parts.filter(p => p.kind === 'text').map(p => (p as { text: string }).text).join('\n');
      const files = message.parts.flatMap(p => (p.kind === 'image' ? ['image'] : p.kind === 'file' ? [p.name] : []));
      items.push({ kind: 'user', text, ...(files.length ? { files } : {}) });
    } else if (message.role === 'assistant') {
      const text = message.parts.filter(p => p.kind === 'text').map(p => (p as { text: string }).text).join('');
      const reasoning = message.parts.filter(p => p.kind === 'reasoning').map(p => (p as { text: string }).text).join('');
      if (text || reasoning) items.push({ kind: 'assistant', id: message.id, text, reasoning });
      for (const part of message.parts) {
        if (part.kind !== 'tool-call') continue;
        const result = results.get(part.callId);
        const approval = waiting.get(part.callId);
        items.push({
          kind: 'tool',
          callId: part.callId,
          name: part.name,
          title: part.name,
          args: part.args,
          cls: approval ? String(approval.class) : 'read',
          state: result ? (result.isError ? 'error' : 'done') : approval ? 'waiting' : 'running',
          ...(result ? { result: { text: result.text, isError: result.isError, ...(result.blocks ? { blocks: result.blocks } : {}), ...(result.truncated ? { truncated: true } : {}) } } : {}),
          ...(!result && approval ? { approval } : {}),
        });
      }
    }
  }
  return { items, status: hasWaiting(items) ? 'waiting_approval' : 'idle', lastSeq: 0 };
}
