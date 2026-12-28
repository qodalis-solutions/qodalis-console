import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { CaptureItem, Message, Provider, Suppression, Template } from '../api';

export const message = (id: string, extra: Partial<Message> = {}): Message => ({
  id, channel: 'email', to: [`user-${id}@example.com`], subject: `Subject ${id}`, template: 'content.comment.pending', category: 'transactional', tags: ['news'],
  priority: 'normal', status: 'delivered', provider: 'resend', attempts: 1, error: null, sendAt: null, createdAt: '2026-12-14T08:00:00Z', updatedAt: '2026-12-14T08:01:00Z',
  text: `Hello ${id}`, html: `<p>Hello <b>${id}</b></p><script>window.__pwned = 1</script>`, data: { name: 'Ana' }, language: 'en', providerMessageId: 'pm-1', nextAttemptAt: null,
  events: [
    { status: 'queued', at: '2026-12-14T08:00:00Z', detail: null },
    { status: 'sending', at: '2026-12-14T08:00:02Z', detail: null },
    { status: 'sent', at: '2026-12-14T08:00:03Z', detail: 'resend: 202' },
    { status: 'delivered', at: '2026-12-14T08:01:00Z', detail: 'webhook' },
  ],
  ...extra,
});

export const TEMPLATES: Template[] = [
  { key: 'content.comment.pending', language: 'en', channel: 'email', subject: 'New comment on {{ title }}', text: 'Hi {{ name }}, a comment waits.', html: '<p>Hi {{ name }}</p>', version: 1, updatedAt: null, updatedBy: null, isDefault: true },
  { key: 'content.comment.pending', language: 'ro', channel: 'email', subject: 'Comentariu nou', text: 'Salut {{ name }}', html: '<p>Salut</p>', version: 3, updatedAt: '2026-12-10T10:00:00Z', updatedBy: 'admin', isDefault: false },
  { key: 'alerts.rate', language: 'en', channel: 'push', subject: null, text: 'Rate {{ rate }}', html: null, version: 1, updatedAt: null, updatedBy: null, isDefault: true },
];

export const PROVIDERS: Provider[] = [
  { id: 'resend', type: 'resend', channels: ['email'], settings: { apiKey: '••••abcd', from: 'no-reply@example.com', webhookSecret: '••••wxyz' }, priority: 10, enabled: true },
  { id: 'smtp', type: 'smtp', channels: ['email'], settings: { host: 'mail.example.com', port: 587, security: 'starttls', user: 'bot', password: '••••9999', from: 'bot@example.com' }, priority: 20, enabled: true },
  { id: 'lab', type: 'smtp', channels: ['sms'], settings: { host: 'lab.local', port: 25, security: 'none', from: 'lab@example.com', rejectUnauthorized: false }, priority: 5, enabled: true },
  { id: 'capture', type: 'capture', channels: ['email'], settings: {}, priority: 30, enabled: true, readOnly: true },
  { id: 'telegram', type: 'telegram', channels: ['chat'], settings: { botToken: '••••1234' }, priority: 10, enabled: false },
  { id: 'broken', type: 'resend', channels: ['push'], settings: { apiKey: null, from: 'x@example.com' }, priority: 50, enabled: true, error: 'secret cannot be decrypted; enter it again' },
];

export const SUPPRESSIONS: Suppression[] = [
  { channel: 'email', address: 'bounced@example.com', reason: 'bounce', createdAt: '2026-12-12T10:00:00Z', detail: 'mailbox full' },
  { channel: 'chat', address: '12345', reason: 'manual', createdAt: '2026-12-13T10:00:00Z', detail: null },
];

export const CAPTURED: CaptureItem[] = [
  { id: 'k1', channel: 'email', to: ['dev@example.com'], subject: 'Welcome', text: 'Welcome text', html: '<h1>Welcome</h1><img src="https://tracker.example/p.gif"><script>alert(1)</script>', createdAt: '2026-12-14T09:00:00Z' },
  { id: 'k2', channel: 'push', to: ['token-1'], subject: null, text: 'Rate moved', html: null, createdAt: '2026-12-14T09:05:00Z' },
];

/** A page of `items` as the server answers it: `page` (1-based) and `size` (default 20, 1..100) of the query. */
export function pageOf<T>(items: T[], query: URLSearchParams): { items: T[]; total: number } {
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page') ?? 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
}

export interface Calls { method: string; path: string; body?: Record<string, unknown> }

export interface Options {
  messages?: Message[];
  templates?: Template[];
  providers?: Provider[];
  suppressions?: Suppression[];
  captured?: CaptureItem[];
  /** The server's choice providers (`GET /api/v1/qcli/choices/{provider}?q=`); one not given answers 404. */
  choices?: Record<string, { value: string; label?: string }[]>;
  /** Answer for PUT /templates/... */
  /** Ids a test send answers with (a push or chat test split per recipient). */
  testIds?: string[];
  onSaveTemplate?: (body: Record<string, unknown>) => Response;
  onCreateProvider?: (body: Record<string, unknown>) => Response;
  onAddSuppression?: (body: Record<string, unknown>) => Response;
}

/** The messaging plugin in memory: the calls it got are in `calls`. */
export function messagingServer(options: Options = {}) {
  const messages = options.messages ?? [message('m1'), message('m2', { status: 'failed', error: 'recipient rejected', to: ['x@example.com'] }), message('m3', { status: 'queued', to: ['q@example.com'] })];
  let providers = [...(options.providers ?? PROVIDERS)];
  let suppressions = [...(options.suppressions ?? SUPPRESSIONS)];
  let captured = [...(options.captured ?? CAPTURED)];
  const templates = [...(options.templates ?? TEMPLATES)];
  const calls: Calls[] = [];
  const server: FakeServer = (path, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    const [pathname, query = ''] = path.split('?');
    calls.push({ method, path, body });
    const choice = /^\/api\/v1\/qcli\/choices\/([^/]+)$/.exec(pathname);
    if (choice) {
      const rows = options.choices?.[decodeURIComponent(choice[1])];
      if (!rows) return json({ error: 'unknown provider', code: 'unknown_choice_provider' }, 404);
      const needle = (new URLSearchParams(query).get('q') ?? '').toLowerCase();
      const items = rows.filter(r => !needle || `${r.value} ${r.label ?? ''}`.toLowerCase().includes(needle));
      return json({ items, total: items.length });
    }
    const route = pathname.replace('/api/v1/qcli/messaging', '');
    const params = new URLSearchParams(query);
    if (route === '/stats') return json({ byStatus: { delivered: 8, sent: 1, failed: 2, bounced: 1, queued: 3, suppressed: 1 }, byProvider: [{ provider: 'resend', sent: 9, delivered: 8, failed: 2, bounced: 1 }] });
    if (route === '/messages' && method === 'GET') {
      const status = params.get('status');
      return json(pageOf(messages.filter(m => !status || m.status === status), params));
    }
    const one = route.match(/^\/messages\/([^/]+)$/);
    if (one) {
      const found = messages.find(m => m.id === one[1]);
      return found ? json(found) : json({ error: 'not found' }, 404);
    }
    const act = route.match(/^\/messages\/([^/]+)\/(retry|cancel)$/);
    if (act) {
      const found = messages.find(m => m.id === act[1])!;
      const status = act[2] === 'retry' ? 'queued' : 'cancelled';
      return json({ ...found, status, error: null, events: [...found.events, { status, at: '2026-12-14T10:00:00Z', detail: act[2] }] });
    }
    if (route === '/templates' && method === 'GET') return json(pageOf(templates, params));
    if (route === '/templates/preview') {
      const source = (body?.source ?? {}) as { subject?: string; text?: string; html?: string };
      if ((source.text ?? '').includes('{{#if') && !(source.text ?? '').includes('{{/if}}')) return json({ error: 'Unclosed {{#if}}', field: 'text', position: (source.text ?? '').indexOf('{{#if'), line: (source.text ?? '').slice(0, (source.text ?? '').indexOf('{{#if')).split('\n').length, column: (source.text ?? '').slice(0, (source.text ?? '').indexOf('{{#if')).split('\n').pop()!.length + 1 }, 400);
      const data = (body?.data ?? {}) as Record<string, string>;
      const render = (s?: string) => (s ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => String(data[k] ?? ''));
      return json({ subject: render(source.subject), text: render(source.text), html: render(source.html) || null });
    }
    if (route === '/templates/test') return json(options.testIds ? { id: options.testIds[0], ids: options.testIds } : { id: 'test-1' });
    const tpl = route.match(/^\/templates\/([^/]+)\/([^/]+)\/([^/]+)$/);
    if (tpl) {
      const found = templates.find(t => t.key === decodeURIComponent(tpl[1]) && t.channel === tpl[2] && t.language === tpl[3]);
      if (!found) return json({ error: 'not found' }, 404);
      if (method === 'PUT') return options.onSaveTemplate ? options.onSaveTemplate(body!) : json({ ...found, ...body, version: found.version + 1, isDefault: false });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return json(found);
    }
    if (route === '/providers' && method === 'GET') return json(pageOf(providers, params));
    if (route === '/providers' && method === 'POST') return options.onCreateProvider ? options.onCreateProvider(body!) : json({ ...body, settings: {} }, 201);
    const prov = route.match(/^\/providers\/([^/]+)(\/test)?$/);
    if (prov?.[2]) return json({ ok: prov[1] !== 'smtp', ...(prov[1] === 'smtp' ? { error: 'connection refused' } : {}) });
    if (prov && method === 'PUT') {
      providers = providers.map(p => (p.id === prov[1] ? { ...p, ...(body as object) } as Provider : p));
      return json({});
    }
    if (prov && method === 'DELETE') return new Response(null, { status: 204 });
    if (route === '/suppressions' && method === 'GET') {
      const q = params.get('q');
      const channel = params.get('channel');
      return json(pageOf(suppressions.filter(s => (!channel || s.channel === channel) && (!q || s.address.includes(q))), params));
    }
    if (route === '/suppressions' && method === 'POST') {
      if (options.onAddSuppression) return options.onAddSuppression(body!);
      suppressions = [...suppressions, { createdAt: null, detail: null, ...(body as object) } as Suppression];
      return json(body, 201);
    }
    if (/^\/suppressions\/[^/]+\/[^/]+$/.test(route) && method === 'DELETE') return new Response(null, { status: 204 });
    if (route === '/capture' && method === 'GET') return json(pageOf(captured, params));
    if (route === '/capture' && method === 'DELETE') {
      captured = [];
      return new Response(null, { status: 204 });
    }
    return json({ error: 'not found' }, 404);
  };
  return { server, calls };
}
