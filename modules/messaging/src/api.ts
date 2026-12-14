import { fetchAllPages, type ExtensionApi } from '@qodalis/console-kit';

/**
 * The messaging plugin's admin API (`/api/v1/qcli/messaging`, contract: web-cli
 * docs/superpowers/specs/2026-12-14-messaging-plugin-design.md, section "API"). Times are ISO 8601 UTC or null; JSON is
 * camelCase. The spec lists the routes; the shapes below are what the page reads of them.
 */
export const API = '/api/v1/qcli/messaging';

export const enc = encodeURIComponent;

export const CHANNELS = ['email', 'sms', 'push', 'chat'] as const;
export type Channel = (typeof CHANNELS)[number];
export const MESSAGE_STATUSES = ['queued', 'sending', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed', 'rate_limited', 'cancelled'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const SUPPRESSION_REASONS = ['bounce', 'complaint', 'invalid', 'manual', 'unsubscribe'] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export interface MessageEvent {
  status: MessageStatus;
  at: string;
  detail: string | null;
}

export interface MessageSummary {
  id: string;
  channel: Channel;
  /** Masked (`j***@example.com`) without `messaging:manage`. */
  to: string[];
  subject: string | null;
  template: string | null;
  category: 'transactional' | 'marketing';
  tags: string[];
  priority: 'normal' | 'high';
  status: MessageStatus;
  provider: string | null;
  attempts: number;
  error: string | null;
  sendAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Rendered {
  subject: string | null;
  text: string | null;
  html: string | null;
}

/** A message with its timeline; the bodies are absent without `messaging:manage`. */
export interface Message extends MessageSummary {
  text?: string | null;
  html?: string | null;
  data?: Record<string, unknown> | null;
  language?: string | null;
  userId?: string | null;
  providerMessageId?: string | null;
  nextAttemptAt?: string | null;
  events: MessageEvent[];
  /** The content as sent (the template rendered); falls back to `subject`/`text`/`html`. */
  rendered?: Rendered | null;
}

export interface MessageQuery {
  status?: string;
  channel?: string;
  /** Recipient address. */
  to?: string;
  template?: string;
  tag?: string;
  /** ISO times: messages created from `since` until `until`. */
  since?: string;
  until?: string;
  page?: number;
  size?: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
}

export interface Stats {
  byStatus: Partial<Record<MessageStatus, number>>;
  byProvider: { provider: string; sent: number; delivered: number; failed: number; bounced: number }[];
}

export interface Template {
  key: string;
  language: string;
  channel: Channel;
  subject: string | null;
  text: string | null;
  html: string | null;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
  isDefault: boolean;
}

export interface TemplateSource {
  subject: string;
  text: string;
  html: string;
}

export interface PreviewData {
  key?: string;
  /** Unsaved content to render instead of a stored template. */
  source?: TemplateSource;
  channel: Channel;
  language: string;
  data: unknown;
}

export interface Provider {
  id: string;
  type: string;
  channels: Channel[];
  /** Secrets arrive masked (`••••` and the last 4). */
  settings: Record<string, unknown>;
  /** Lower first: the first of a channel is the primary, the rest fail over in order. */
  priority: number;
  enabled: boolean;
  /** Added in code: shown, tested, not edited. */
  readOnly?: boolean;
  /** Set when the stored settings cannot be used, e.g. a secret that cannot be decrypted: enter it again. */
  error?: string | null;
}

export interface ProviderInput {
  id?: string;
  type: string;
  channels: Channel[];
  settings: Record<string, unknown>;
  priority: number;
  enabled: boolean;
}

export interface Suppression {
  channel: Channel;
  address: string;
  reason: SuppressionReason;
  createdAt: string | null;
  detail: string | null;
}

export interface CaptureItem {
  id: string;
  channel: Channel;
  to: string[];
  subject: string | null;
  text: string | null;
  html: string | null;
  createdAt: string | null;
}

const qs = (params: URLSearchParams) => (params.size ? `?${params}` : '');

export interface PageQuery {
  page?: number;
  size?: number;
}
const pageQs = (q: PageQuery = {}) => {
  const params = new URLSearchParams();
  if (q.page) params.set('page', String(q.page));
  if (q.size) params.set('size', String(q.size));
  return qs(params);
};

export function messageQueryString(query: MessageQuery): string {
  const params = new URLSearchParams();
  for (const key of ['status', 'channel', 'to', 'template', 'tag', 'since', 'until'] as const) {
    const value = query[key]?.trim();
    if (value) params.set(key, value);
  }
  if (query.page) params.set('page', String(query.page));
  if (query.size) params.set('size', String(query.size));
  return params.toString();
}

export const getMessages = (api: ExtensionApi, query: MessageQuery) => {
  const q = messageQueryString(query);
  return api.get<Paged<MessageSummary>>(`${API}/messages${q ? `?${q}` : ''}`);
};
export const getMessage = (api: ExtensionApi, id: string) => api.get<Message>(`${API}/messages/${enc(id)}`);
export const retryMessage = (api: ExtensionApi, id: string) => api.post<Message>(`${API}/messages/${enc(id)}/retry`);
export const cancelMessage = (api: ExtensionApi, id: string) => api.post<Message>(`${API}/messages/${enc(id)}/cancel`);
export const getStats = (api: ExtensionApi, since?: string) => api.get<Stats>(`${API}/stats${since ? `?since=${enc(since)}` : ''}`);

const templatePath = (t: Pick<Template, 'key' | 'channel' | 'language'>) => `${API}/templates/${enc(t.key)}/${enc(t.channel)}/${enc(t.language)}`;
export const getTemplates = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<Template>>(`${API}/templates${pageQs(query)}`);
export const getTemplate = (api: ExtensionApi, t: Pick<Template, 'key' | 'channel' | 'language'>) => api.get<Template>(templatePath(t));
export const saveTemplate = (api: ExtensionApi, t: Pick<Template, 'key' | 'channel' | 'language'>, body: TemplateSource) => api.put<Template>(templatePath(t), body);
export const resetTemplate = (api: ExtensionApi, t: Pick<Template, 'key' | 'channel' | 'language'>) => api.del<void>(templatePath(t));
export const previewTemplate = (api: ExtensionApi, body: PreviewData) => api.post<Rendered>(`${API}/templates/preview`, body);
export const testTemplate = (api: ExtensionApi, body: { key: string; channel: Channel; language: string; data: unknown; to: string }) =>
  api.post<{ id: string; ids?: string[] }>(`${API}/templates/test`, body);

export const getProviders = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<Provider>>(`${API}/providers${pageQs(query)}`);
/** Every provider: the failover order is across the whole list, so the page needs all of them. */
export const getAllProviders = (api: ExtensionApi) => fetchAllPages(q => getProviders(api, q));
export const createProvider = (api: ExtensionApi, body: ProviderInput) => api.post<Provider>(`${API}/providers`, body);
export const updateProvider = (api: ExtensionApi, id: string, body: Partial<ProviderInput>) => api.put<Provider>(`${API}/providers/${enc(id)}`, body);
export const deleteProvider = (api: ExtensionApi, id: string) => api.del<void>(`${API}/providers/${enc(id)}`);
export const testProvider = (api: ExtensionApi, id: string) => api.post<{ ok: boolean; error?: string }>(`${API}/providers/${enc(id)}/test`);

export const getSuppressions = (api: ExtensionApi, query: { channel?: string; q?: string } & PageQuery) => {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.size) params.set('size', String(query.size));
  if (query.channel) params.set('channel', query.channel);
  if (query.q?.trim()) params.set('q', query.q.trim());
  return api.get<Paged<Suppression>>(`${API}/suppressions${qs(params)}`);
};
export const addSuppression = (api: ExtensionApi, body: { channel: Channel; address: string; reason: SuppressionReason; detail?: string }) =>
  api.post<Suppression>(`${API}/suppressions`, body);
export const removeSuppression = (api: ExtensionApi, s: Pick<Suppression, 'channel' | 'address'>) => api.del<void>(`${API}/suppressions/${enc(s.channel)}/${enc(s.address)}`);

export const getCapture = (api: ExtensionApi, query?: PageQuery) => api.get<Paged<CaptureItem>>(`${API}/capture${pageQs(query)}`);
export const clearCapture = (api: ExtensionApi) => api.del<void>(`${API}/capture`);

/** The server event the log, the detail and the statistics follow. */
export const STATUS_EVENT = 'messaging:status';
