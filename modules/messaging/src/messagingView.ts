import type { Channel, MessageStatus, Provider, ProviderInput, Template } from './api';

export interface Abilities {
  read: boolean;
  manage: boolean;
  admin: boolean;
}

export const abilities = (hasPermission: (permission: string) => boolean): Abilities => ({
  read: hasPermission('messaging:read'),
  manage: hasPermission('messaging:manage'),
  admin: hasPermission('messaging:admin'),
});

type Variant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const STATUS_VARIANT: Record<MessageStatus, Variant> = {
  queued: 'neutral', sending: 'info', sent: 'info', delivered: 'success', bounced: 'error', complained: 'error',
  failed: 'error', suppressed: 'warning', rate_limited: 'warning', cancelled: 'neutral',
};

/** Failed messages (the dead letters) can be retried; queued ones can be cancelled. */
export const canRetry = (status: MessageStatus) => status === 'failed';
export const canCancel = (status: MessageStatus) => status === 'queued';

/** Statuses a message may still change from: the page reloads on their events. */
export const isFinal = (status: MessageStatus) => !['queued', 'sending', 'sent'].includes(status);

export type JsonResult = { ok: true; value: unknown } | { ok: false; message: string };

/** The sample data of the preview: empty text is `{}`; anything else must be valid JSON. */
export function parseJson(text: string): JsonResult {
  if (!text.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

const KEYWORDS = new Set(['this', 'else']);

/**
 * Sample data from the variables a template uses (`{{ name }}`, `{{ a.b }}`, `{{#if x}}`, `{{#each items}}`): strings
 * named after the variable, `items` as a list of one. Variables of `this` inside `each` are left out.
 */
export function sampleData(...sources: (string | null | undefined)[]): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const eachNames = new Set<string>();
  const text = sources.filter(Boolean).join('\n');
  for (const m of text.matchAll(/\{\{#each\s+([A-Za-z_][\w.]*)/g)) eachNames.add(m[1]);
  for (const m of text.matchAll(/\{\{\{?\s*(?:#if\s+|#each\s+)?([A-Za-z_][\w.]*)/g)) {
    const path = m[1];
    if (KEYWORDS.has(path) || path.startsWith('this.')) continue;
    const parts = path.split('.');
    let node = data;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        if (!(part in node)) node[part] = eachNames.has(path) ? [{}] : part === 'amount' || part === 'count' ? 12.5 : `Sample ${part}`;
      } else {
        if (typeof node[part] !== 'object' || node[part] === null || Array.isArray(node[part])) node[part] = {};
        node = node[part] as Record<string, unknown>;
      }
    });
  }
  return data;
}

export type TemplateField = 'subject' | 'text' | 'html';

export interface SyntaxProblem {
  message: string;
  /** The template field the error is in, when the server names it. */
  field?: TemplateField;
  line?: number;
  column?: number;
}

/**
 * A template syntax error of a save or preview (400 `{ error, position, line, column, field }`): the line and column
 * (1-based) are used when the server sends them, otherwise the position (a 0-based offset) is turned into a line and
 * column of the named field of `source` (the text when none is named).
 */
export function syntaxProblem(error: unknown, source?: string | Partial<Record<TemplateField, string>>): SyntaxProblem | null {
  const e = error as { status?: number; error?: string; message?: string; body?: { error?: string; position?: unknown; line?: unknown; column?: unknown; field?: unknown } } | null;
  if (!e || e.status !== 400) return null;
  const body = e.body ?? {};
  const message = body.error ?? e.error ?? e.message ?? '';
  const field = body.field === 'subject' || body.field === 'text' || body.field === 'html' ? body.field : undefined;
  const text = typeof source === 'string' ? source : (source?.[field ?? 'text'] ?? '');
  if (typeof body.line === 'number') return { message, field, line: body.line, column: typeof body.column === 'number' ? body.column : 1 };
  if (typeof body.position === 'number') return { message, field, ...lineColumn(text, body.position) };
  return { message, field, line: undefined, column: undefined };
}

/** 1-based line and column of an offset in `text`. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/** The templates as rows sorted by key, channel, language. */
export function sortTemplates(templates: readonly Template[]): Template[] {
  return [...templates].sort((a, b) => a.key.localeCompare(b.key) || a.channel.localeCompare(b.channel) || a.language.localeCompare(b.language));
}

export interface ProviderField {
  key: string;
  secret?: boolean;
  type?: 'text' | 'number' | 'select' | 'textarea' | 'boolean';
  options?: string[];
  required?: boolean;
}

/** The settings each provider type takes; the server stores secrets and returns them masked. */
export const PROVIDER_TYPES: Record<string, { channels: Channel[]; fields: ProviderField[] }> = {
  console: { channels: ['email', 'sms', 'push', 'chat'], fields: [] },
  capture: { channels: ['email', 'sms', 'push', 'chat'], fields: [] },
  webhook: { channels: ['chat'], fields: [{ key: 'url', required: true }, { key: 'secret', secret: true }] },
  smtp: {
    channels: ['email'],
    fields: [
      { key: 'host', required: true }, { key: 'port', type: 'number' }, { key: 'security', type: 'select', options: ['none', 'starttls', 'tls'] },
      { key: 'user' }, { key: 'password', secret: true }, { key: 'from', required: true },
      { key: 'rejectUnauthorized', type: 'boolean' },
    ],
  },
  resend: { channels: ['email'], fields: [{ key: 'apiKey', secret: true, required: true }, { key: 'from', required: true }, { key: 'webhookSecret', secret: true }] },
  fcm: { channels: ['push'], fields: [{ key: 'serviceAccount', secret: true, type: 'textarea', required: true }] },
  telegram: { channels: ['chat'], fields: [{ key: 'botToken', secret: true, required: true }] },
};

export const isMasked = (value: unknown): boolean => typeof value === 'string' && value.startsWith('••••');

export interface ProviderForm {
  id: string;
  type: string;
  channels: Channel[];
  enabled: boolean;
  /** Text of every setting; secrets start empty on an edit (empty = unchanged). */
  settings: Record<string, string>;
}

/** Settings a type starts with: booleans default on (verify the server certificate). */
export function defaultSettings(type: string): Record<string, string> {
  return Object.fromEntries((PROVIDER_TYPES[type]?.fields ?? []).filter(f => f.type === 'boolean').map(f => [f.key, 'true']));
}

export function newProviderForm(type = 'resend'): ProviderForm {
  return { id: '', type, channels: [...(PROVIDER_TYPES[type]?.channels.slice(0, 1) ?? ['email'])], enabled: true, settings: defaultSettings(type) };
}

export function providerFormFrom(provider: Provider): ProviderForm {
  const fields = PROVIDER_TYPES[provider.type]?.fields ?? [];
  const settings: Record<string, string> = {};
  for (const field of fields) {
    const value = provider.settings?.[field.key];
    // Verifying the server certificate is on unless the stored setting says false
    if (field.type === 'boolean') {
      settings[field.key] = String(value !== false && value !== 'false');
      continue;
    }
    // A masked secret is not the secret: the input stays empty and the placeholder shows the mask
    if (value !== undefined && value !== null && !(field.secret && isMasked(value)) && !field.secret) settings[field.key] = String(value);
  }
  return { id: provider.id, type: provider.type, channels: provider.channels, enabled: provider.enabled, settings };
}

/** Whether a stored provider turned certificate verification off (shown as a warning). */
export const certificateUnverified = (p: Provider): boolean => p.type === 'smtp' && (p.settings?.rejectUnauthorized === false || p.settings?.rejectUnauthorized === 'false');

/** The settings that name where a provider connects: changing one makes the server drop the stored secrets. */
export const ENDPOINT_KEYS = ['host', 'port', 'security', 'baseUrl', 'url', 'rejectUnauthorized'];

/** Whether the form changes an endpoint setting of the stored provider (so its secrets must be entered again). */
export function endpointChanged(form: ProviderForm, original: Provider): boolean {
  return ENDPOINT_KEYS.some(key => {
    if (!(PROVIDER_TYPES[original.type]?.fields ?? []).some(f => f.key === key)) return false;
    const field = PROVIDER_TYPES[original.type].fields.find(f => f.key === key)!;
    const before = original.settings?.[key];
    // A stored certificate check is on unless it says false (the form shows it as 'true' or 'false')
    if (field.type === 'boolean') return (form.settings[key] !== 'false') !== (before !== false && before !== 'false');
    return (form.settings[key] ?? '').trim() !== (before === undefined || before === null ? '' : String(before));
  });
}

/** What stops saving a provider form. */
export function validateProvider(form: ProviderForm, editing: boolean, original?: Provider): string[] {
  const resecret = !!original && (endpointChanged(form, original) || !!original.error);
  const problems: string[] = [];
  if (!editing && !/^[A-Za-z0-9._-]{1,64}$/.test(form.id.trim())) problems.push('id');
  if (form.channels.length === 0) problems.push('channels');
  for (const field of PROVIDER_TYPES[form.type]?.fields ?? []) {
    if (field.required && !form.settings[field.key]?.trim() && !(editing && field.secret)) problems.push(field.key);
    else if (resecret && field.secret && !form.settings[field.key]?.trim() && (original?.settings?.[field.key] || original?.error)) problems.push(field.key);
    if (field.type === 'number' && form.settings[field.key]?.trim() && !/^\d+$/.test(form.settings[field.key].trim())) problems.push(field.key);
  }
  return problems;
}

/**
 * The request of a provider form. Secrets are sent only when typed (an edit leaves the stored one alone); empty
 * optional settings are left out.
 */
export function providerInput(form: ProviderForm, priority: number, editing: boolean): ProviderInput {
  const settings: Record<string, unknown> = {};
  for (const field of PROVIDER_TYPES[form.type]?.fields ?? []) {
    if (field.type === 'boolean') {
      // Always sent, so the stored value never differs from what the form shows
      settings[field.key] = form.settings[field.key] !== 'false';
      continue;
    }
    const text = form.settings[field.key]?.trim() ?? '';
    if (!text) {
      // An emptied setting is cleared on an edit; an untouched secret is left out (the server keeps it)
      if (editing && !field.secret) settings[field.key] = '';
      continue;
    }
    settings[field.key] = field.type === 'number' ? Number(text) : text;
  }
  const input: ProviderInput = { type: form.type, channels: form.channels, settings, priority, enabled: form.enabled };
  if (!editing) input.id = form.id.trim();
  return input;
}

/** The providers of a channel in failover order: the primary first. */
export function failoverOrder(providers: readonly Provider[], channel: Channel): Provider[] {
  return providers.filter(p => p.channels.includes(channel)).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
}

/**
 * Moves a provider one place in its channel's order: the new priorities of the two that swap places (equal
 * priorities are told apart), or none at the ends. A neighbour added in code cannot be rewritten, so the moved
 * provider takes a priority just before or after it instead.
 */
export function moveProvider(providers: readonly Provider[], id: string, channel: Channel, direction: -1 | 1): { id: string; priority: number }[] {
  const order = failoverOrder(providers, channel);
  const from = order.findIndex(p => p.id === id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= order.length) return [];
  const [a, b] = [order[from], order[to]];
  if (b.readOnly) return [{ id: a.id, priority: b.priority + direction }];
  if (a.priority !== b.priority) return [{ id: a.id, priority: b.priority }, { id: b.id, priority: a.priority }];
  return [{ id: a.id, priority: a.priority + direction }];
}

/** The next priority for a new provider: after every existing one. */
export const nextPriority = (providers: readonly Provider[]) => providers.reduce((max, p) => Math.max(max, p.priority), 0) + 10;

export const RANGES = ['24h', '7d', '30d'] as const;
export type Range = (typeof RANGES)[number];
const RANGE_MS: Record<Range, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
export const rangeSince = (range: Range, now = Date.now()) => new Date(now - RANGE_MS[range]).toISOString();

/**
 * `YYYY-MM-DD` (a date input) as the start of that day (`since`) or the start of the next day (`until`) in the viewer's
 * time zone, ISO UTC; undefined when empty.
 */
export function fromDate(value: string, end = false): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00`);
  if (end) date.setDate(date.getDate() + 1);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
