import { describe, expect, it } from 'vitest';
import { createApi } from '@qodalis/console-kit';
import { cancelMessage, getMessages, getStats, messageQueryString, previewTemplate, removeSuppression, retryMessage, saveTemplate, testTemplate, updateProvider } from './api';

function recorder() {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createApi(async (path, init) => {
    calls.push({ path, init });
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  return { api, calls };
}
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init?.body));

describe('messaging api', () => {
  it('builds the log query without empty filters', () => {
    expect(messageQueryString({ status: 'failed', to: ' a@b.c ', tag: '', page: 2, size: 20 })).toBe('status=failed&to=a%40b.c&page=2&size=20');
    expect(messageQueryString({})).toBe('');
  });

  it('sends the date filters as since and until', () => {
    expect(messageQueryString({ since: '2026-12-01T00:00:00.000Z', until: '2026-12-02T00:00:00.000Z' })).toBe('since=2026-12-01T00%3A00%3A00.000Z&until=2026-12-02T00%3A00%3A00.000Z');
  });

  it('calls the message and statistics routes', async () => {
    const { api, calls } = recorder();
    await getMessages(api, { status: 'failed' });
    await retryMessage(api, 'm/1');
    await cancelMessage(api, 'm1');
    await getStats(api, '2026-12-13T00:00:00.000Z');
    expect(calls.map(c => `${c.init?.method} ${c.path}`)).toEqual([
      'GET /api/v1/qcli/messaging/messages?status=failed',
      'POST /api/v1/qcli/messaging/messages/m%2F1/retry',
      'POST /api/v1/qcli/messaging/messages/m1/cancel',
      'GET /api/v1/qcli/messaging/stats?since=2026-12-13T00%3A00%3A00.000Z',
    ]);
  });

  it('saves, previews and tests templates with key, channel and language in the path', async () => {
    const { api, calls } = recorder();
    const ref = { key: 'content.comment.pending', channel: 'email' as const, language: 'pt-BR' };
    await saveTemplate(api, ref, { subject: 's', text: 't', html: 'h' });
    await previewTemplate(api, { source: { subject: 's', text: 't', html: 'h' }, channel: 'email', language: 'en', data: { a: 1 } });
    await testTemplate(api, { key: ref.key, channel: 'email', language: 'en', data: {}, to: 'x@y.z' });
    expect(calls[0].path).toBe('/api/v1/qcli/messaging/templates/content.comment.pending/email/pt-BR');
    expect(calls[0].init?.method).toBe('PUT');
    expect(calls[1].path).toBe('/api/v1/qcli/messaging/templates/preview');
    expect(body(calls[1])).toMatchObject({ source: { text: 't' }, data: { a: 1 } });
    expect(body(calls[2])).toEqual({ key: ref.key, channel: 'email', language: 'en', data: {}, to: 'x@y.z' });
  });

  it('updates a provider and removes a suppression by channel and address', async () => {
    const { api, calls } = recorder();
    await updateProvider(api, 'resend', { type: 'resend', channels: ['email'], settings: {}, priority: 5, enabled: true });
    await removeSuppression(api, { channel: 'email', address: 'a+b@example.com' });
    expect(calls[0].path).toBe('/api/v1/qcli/messaging/providers/resend');
    expect(calls[1].path).toBe('/api/v1/qcli/messaging/suppressions/email/a%2Bb%40example.com');
    expect(calls[1].init?.method).toBe('DELETE');
  });
});
