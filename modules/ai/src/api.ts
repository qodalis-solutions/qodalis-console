import { errorText, type ExtensionApi } from '@qodalis/console-kit';

/** The assistant's API (spec `2026-12-30-ai-assistant-design.md`, section 4.6). */
export const API = '/api/v1/qd/ai';
export const enc = encodeURIComponent;

export interface Capabilities {
  tools?: boolean;
  images?: boolean;
  files?: boolean;
  reasoning?: boolean;
  [name: string]: unknown;
}

/** `GET /status`. The provider type and the model id come only for `ai:admin` and are never shown. */
export interface Status {
  configured: boolean;
  canAdmin: boolean;
  assistant?: { capabilities: Capabilities };
  shell?: boolean;
  budget?: { usedToday: number; dailyLimit: number };
}

export type ConversationStatus = 'idle' | 'running' | 'waiting_approval' | 'restarting' | 'interrupted';
export type ToolClass = 'read' | 'change' | 'destructive';

/** An output block (spec 4.2 of the output v2): `{ type, ... }`. */
export interface OutputBlock {
  type: string;
  [field: string]: unknown;
}

/** An approval as the stream sends it (`approval`) and the conversation lists it (`approvals`): the same shape. */
export interface Approval {
  id: string;
  callId: string;
  tool: string;
  args: Record<string, unknown>;
  class: ToolClass | string;
  preview?: OutputBlock[];
  /** Whether "don't ask again" may be offered; without it the card does not offer it. */
  canGrant?: boolean;
  status?: string;
}

/** A conversation as the list and `GET /conversations/{id}` give it (the provider and model only for `ai:admin`: not used). */
export interface ConversationInfo {
  id: string;
  title: string;
  status: ConversationStatus;
  lastSeq: number;
  userId?: string;
  userName?: string;
  createdAt: string;
  updatedAt: string;
  approvals?: Approval[];
}

export type StoredPart =
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string }
  | { kind: 'tool-call'; callId: string; name: string; args: Record<string, unknown> }
  | { kind: 'image'; mediaType: string; data: string }
  | { kind: 'file'; name: string; mediaType: string; data: string };

export interface StoredMessage {
  id: string;
  conversationId: string;
  index: number;
  role: 'user' | 'assistant' | 'tool';
  parts: StoredPart[];
  result?: { callId: string; text: string; blocks?: OutputBlock[]; isError: boolean; truncated: boolean };
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

/** The context sent with a message (spec 6.4). */
export interface MessageContext {
  route: string;
  page?: { plugin: string; kind: string; id: string; title: string };
}

export interface Attachment {
  kind: 'image' | 'file';
  name: string;
  mediaType: string;
  /** Base64. */
  data: string;
}

export interface Totals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  billable: number;
  /** The sum of the stored cost; `null` when no row has one. */
  cost?: number | null;
}
/** A day of the person's usage; `model` only for `ai:admin`. */
export interface UsageDay extends Totals {
  day: string;
  model?: string;
}
export interface UsagePerson extends Totals {
  userId?: string;
  userName?: string;
  [field: string]: unknown;
}
export interface UsageAll extends Page<UsagePerson> {
  byDay: Array<Totals & { day: string }>;
  byModel?: Array<Totals & { model: string }>;
}

export const queryString = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && String(value).trim() !== '') q.set(key, String(value));
  const text = q.toString();
  return text ? `?${text}` : '';
};

/** The code of an API failure (`{ error, message }`), e.g. `approval_stale`. */
export function errorCode(err: unknown): string | undefined {
  const body = (err as { body?: { error?: unknown } } | null)?.body;
  return typeof body?.error === 'string' ? body.error : undefined;
}

export function errorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** The server's own sentence of a failure, else the kit's text. */
export function errorMessage(err: unknown): string {
  const message = (err as { body?: { message?: unknown } } | null)?.body?.message;
  return typeof message === 'string' && message.trim() !== '' ? message : errorText(err);
}

/** The promise, with a failure as an `Error` whose text is the server's own sentence (for `useAsync`, which keeps only the text). */
export const withMessage = <T,>(promise: Promise<T>): Promise<T> =>
  promise.catch(error => {
    throw new Error(errorMessage(error));
  });

export const getStatus = (api: ExtensionApi) => api.get<Status>(`${API}/status`);
export const listConversations = (api: ExtensionApi, query: { page: number; size: number; q?: string }) =>
  api.get<Page<ConversationInfo>>(`${API}/conversations${queryString({ page: query.page, size: query.size, q: query.q })}`);
export const createConversation = (api: ExtensionApi) => api.post<ConversationInfo>(`${API}/conversations`, {});
export const getConversation = (api: ExtensionApi, id: string) => api.get<ConversationInfo>(`${API}/conversations/${enc(id)}`);
export const renameConversation = (api: ExtensionApi, id: string, title: string) => api.patch<ConversationInfo>(`${API}/conversations/${enc(id)}`, { title });
export const deleteConversation = (api: ExtensionApi, id: string) => api.del<unknown>(`${API}/conversations/${enc(id)}`);

/** Every stored message of a conversation, oldest first (the pages of the API put together). */
export async function getMessages(api: ExtensionApi, id: string): Promise<StoredMessage[]> {
  // The most a page holds (the server answers a larger size with 400)
  const size = 100;
  const all: StoredMessage[] = [];
  for (let page = 1; ; page++) {
    const answer = await api.get<Page<StoredMessage>>(`${API}/conversations/${enc(id)}/messages${queryString({ page, size })}`);
    all.push(...answer.items);
    if (all.length >= answer.total || answer.items.length === 0) return all;
  }
}

export const sendMessage = (api: ExtensionApi, id: string, body: { text: string; context?: MessageContext; attachments?: Attachment[] }) =>
  api.post<{ turnId: string; seq: number }>(`${API}/conversations/${enc(id)}/messages`, body);
export const decideApproval = (
  api: ExtensionApi,
  id: string,
  approvalId: string,
  body: { decision: 'approve' | 'deny'; scope?: 'once' | 'conversation'; args?: Record<string, unknown>; reason?: string },
) => api.post<unknown>(`${API}/conversations/${enc(id)}/approvals/${enc(approvalId)}`, body);
export const stopTurn = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/conversations/${enc(id)}/stop`, {});
export const continueTurn = (api: ExtensionApi, id: string) => api.post<unknown>(`${API}/conversations/${enc(id)}/continue`, {});

export const getUsage = (api: ExtensionApi, query: { page: number; size: number }) => api.get<Page<UsageDay>>(`${API}/usage${queryString(query)}`);
export const getUsageAll = (api: ExtensionApi, query: { page: number; size: number }) => api.get<UsageAll>(`${API}/usage/all${queryString(query)}`);
