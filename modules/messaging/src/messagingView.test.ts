import { describe, expect, it } from 'vitest';
import { ApiError } from '@qodalis/console-kit';
import {
  abilities, canCancel, certificateUnverified, canRetry, endpointChanged, failoverOrder, fromDate, isMasked, lineColumn, moveProvider, newProviderForm, nextPriority, parseJson, providerFormFrom,
  providerInput, rangeSince, sampleData, sortTemplates, syntaxProblem, validateProvider,
} from './messagingView';
import { PROVIDERS, TEMPLATES } from './test/fixtures';

describe('abilities and actions', () => {
  it('maps the permissions', () => {
    expect(abilities(p => ['messaging:read', 'messaging:manage'].includes(p))).toEqual({ read: true, manage: true, admin: false });
  });
  it('retries failed messages and cancels queued ones only', () => {
    expect(['failed', 'queued', 'delivered', 'bounced'].map(s => canRetry(s as never))).toEqual([true, false, false, false]);
    expect(['failed', 'queued', 'sending'].map(s => canCancel(s as never))).toEqual([false, true, false]);
  });
});

describe('sample data and JSON', () => {
  it('reads the variables a template uses', () => {
    expect(sampleData('Hi {{ name }}', '{{ user.email }} {{{ raw }}} {{#if vip}}x{{else}}y{{/if}} {{#each items}}{{ this.x }}{{/each}} {{ amount | number:2 }}')).toEqual({
      name: 'Sample name', user: { email: 'Sample email' }, raw: 'Sample raw', vip: 'Sample vip', items: [{}], amount: 12.5,
    });
    expect(sampleData(null, undefined)).toEqual({});
  });
  it('parses the sample data; empty is {}', () => {
    expect(parseJson('')).toEqual({ ok: true, value: {} });
    expect(parseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseJson('{a')).toMatchObject({ ok: false });
  });
});

describe('syntax problems', () => {
  it('knows the template field the error is in, and counts the offset in that field', () => {
    const problem = syntaxProblem(new ApiError(400, 'bad', { error: 'bad', field: 'subject', position: 4 }), { subject: 'ab\ncd{{', text: 'x' });
    expect(problem).toEqual({ message: 'bad', field: 'subject', line: 2, column: 2 });
    expect(syntaxProblem(new ApiError(400, 'bad', { error: 'bad', field: 'other', line: 1, column: 1 }))?.field).toBeUndefined();
  });

  it('prefers the line and column of the server, and falls back to the offset', () => {
    expect(lineColumn('ab\ncd{{', 5)).toEqual({ line: 2, column: 3 });
    expect(syntaxProblem(new ApiError(400, 'Unclosed', { error: 'Unclosed {{#if}}', position: 5, line: 7, column: 2 }), 'ab\ncd{{#if x}}')).toEqual({ message: 'Unclosed {{#if}}', line: 7, column: 2 });
    expect(syntaxProblem(new ApiError(400, 'Unclosed', { error: 'Unclosed {{#if}}', position: 5 }), 'ab\ncd{{#if x}}')).toEqual({ message: 'Unclosed {{#if}}', line: 2, column: 3 });
    expect(syntaxProblem(new ApiError(400, 'plain', { error: 'plain' }))).toEqual({ message: 'plain', line: undefined, column: undefined });
    expect(syntaxProblem(new ApiError(500, 'boom'))).toBeNull();
  });
});

describe('templates', () => {
  it('sorts by key, channel, language', () => {
    expect(sortTemplates(TEMPLATES).map(t => `${t.key}/${t.channel}/${t.language}`)).toEqual(['alerts.rate/push/en', 'content.comment.pending/email/en', 'content.comment.pending/email/ro']);
  });
});

describe('providers', () => {
  it('lists a channel in failover order', () => {
    expect(failoverOrder(PROVIDERS, 'email').map(p => p.id)).toEqual(['resend', 'smtp', 'capture']);
    expect(failoverOrder(PROVIDERS, 'chat').map(p => p.id)).toEqual(['telegram']);
  });

  it('moves one place by swapping priorities, nothing at the ends', () => {
    expect(moveProvider(PROVIDERS, 'smtp', 'email', -1)).toEqual([{ id: 'smtp', priority: 10 }, { id: 'resend', priority: 20 }]);
    expect(moveProvider(PROVIDERS, 'resend', 'email', -1)).toEqual([]);
    expect(moveProvider(PROVIDERS, 'capture', 'email', 1)).toEqual([]);
    // Past a provider added in code (read-only): only the moved one changes, to just before or after it
    expect(moveProvider(PROVIDERS, 'smtp', 'email', 1)).toEqual([{ id: 'smtp', priority: 31 }]);
    expect(moveProvider([{ ...PROVIDERS[0], readOnly: true }, PROVIDERS[1]], 'smtp', 'email', -1)).toEqual([{ id: 'smtp', priority: 9 }]);
    const equal = [{ ...PROVIDERS[0], priority: 10 }, { ...PROVIDERS[1], priority: 10 }];
    expect(moveProvider(equal, 'smtp', 'email', -1)).toEqual([{ id: 'smtp', priority: 9 }]);
    expect(nextPriority(PROVIDERS)).toBe(60);
  });

  it('never prefills a secret and sends only what was typed', () => {
    const form = providerFormFrom(PROVIDERS[0]);
    expect(form.settings).toEqual({ from: 'no-reply@example.com' });
    expect(isMasked('••••abcd')).toBe(true);
    // Edit without typing a secret: not required, not sent
    expect(validateProvider(form, true)).toEqual([]);
    expect(providerInput(form, 10, true).settings).toEqual({ from: 'no-reply@example.com' });
    const typed = { ...form, settings: { ...form.settings, apiKey: ' re_new ' } };
    expect(providerInput(typed, 10, true).settings).toEqual({ from: 'no-reply@example.com', apiKey: 're_new' });
  });

  it('clears an emptied plain setting on an edit, never on an add, and leaves untouched secrets out', () => {
    const smtp = PROVIDERS[1];
    const form = { ...providerFormFrom(smtp), settings: { ...providerFormFrom(smtp).settings, user: '' } };
    const edit = providerInput(form, 20, true).settings;
    expect(edit.user).toBe('');
    expect(edit).not.toHaveProperty('password');
    expect(providerInput({ ...newProviderForm('smtp'), id: 'a', settings: { host: 'h', from: 'f' } }, 1, false).settings).toEqual({ host: 'h', from: 'f', rejectUnauthorized: true });
  });

  it('asks for the secrets again when an endpoint setting changes', () => {
    const smtp = PROVIDERS[1];
    const form = providerFormFrom(smtp);
    expect(endpointChanged(form, smtp)).toBe(false);
    expect(validateProvider(form, true, smtp)).toEqual([]);
    const moved = { ...form, settings: { ...form.settings, host: 'other.example.com' } };
    expect(endpointChanged(moved, smtp)).toBe(true);
    expect(validateProvider(moved, true, smtp)).toEqual(['password']);
    expect(validateProvider({ ...moved, settings: { ...moved.settings, password: 'pw' } }, true, smtp)).toEqual([]);
    // The port as text equals the stored number
    expect(endpointChanged({ ...form, settings: { ...form.settings, port: '587' } }, smtp)).toBe(false);
    // Unticking the certificate check changes how the server is trusted: secrets must be entered again
    expect(endpointChanged({ ...form, settings: { ...form.settings, rejectUnauthorized: 'false' } }, smtp)).toBe(true);
    expect(validateProvider({ ...form, settings: { ...form.settings, rejectUnauthorized: 'false' } }, true, smtp)).toEqual(['password']);
    // The from address is not an endpoint
    expect(endpointChanged({ ...form, settings: { ...form.settings, from: 'x@y.z' } }, smtp)).toBe(false);
  });

  it('verifies the server certificate by default, always sends the choice, and flags an unverified one', () => {
    const form = newProviderForm('smtp');
    expect(form.settings.rejectUnauthorized).toBe('true');
    expect(providerInput({ ...form, id: 'a', settings: { ...form.settings, host: 'h', from: 'f' } }, 1, false).settings.rejectUnauthorized).toBe(true);
    expect(providerInput({ ...form, id: 'a', settings: { ...form.settings, host: 'h', from: 'f', rejectUnauthorized: 'false' } }, 1, false).settings.rejectUnauthorized).toBe(false);
    const stored = { ...PROVIDERS[1], settings: { ...PROVIDERS[1].settings, rejectUnauthorized: false } };
    expect(providerFormFrom(stored).settings.rejectUnauthorized).toBe('false');
    expect(providerFormFrom(PROVIDERS[1]).settings.rejectUnauthorized).toBe('true');
    expect(providerInput(providerFormFrom(PROVIDERS[1]), 20, true).settings.rejectUnauthorized).toBe(true);
    expect([certificateUnverified(stored), certificateUnverified(PROVIDERS[1]), certificateUnverified(PROVIDERS[0])]).toEqual([true, false, false]);
  });

  it('asks for every secret again when the server says a stored one cannot be decrypted', () => {
    const broken = PROVIDERS.find(p => p.id === 'broken')!;
    const form = providerFormFrom(broken);
    expect(validateProvider(form, true, broken)).toEqual(['apiKey', 'webhookSecret']);
    expect(validateProvider({ ...form, settings: { ...form.settings, apiKey: 'k', webhookSecret: 'w' } }, true, broken)).toEqual([]);
  });

  it('accepts the server\'s provider ids', () => {
    const base = { ...newProviderForm('console'), settings: {} };
    expect(validateProvider({ ...base, id: 'My.Provider_1-b' }, false)).toEqual([]);
    expect(validateProvider({ ...base, id: 'bad id' }, false)).toEqual(['id']);
    expect(validateProvider({ ...base, id: 'x'.repeat(65) }, false)).toEqual(['id']);
  });

  it('requires the id and the required settings when adding, numbers as numbers', () => {
    const form = newProviderForm('smtp');
    expect(validateProvider(form, false)).toEqual(['id', 'host', 'from']);
    const ok = { ...form, id: 'office', settings: { host: 'mail', port: '2525', from: 'a@b.c', password: 'pw' } };
    expect(validateProvider(ok, false)).toEqual([]);
    expect(providerInput(ok, 40, false)).toEqual({ id: 'office', type: 'smtp', channels: ['email'], settings: { host: 'mail', port: 2525, from: 'a@b.c', password: 'pw', rejectUnauthorized: true }, priority: 40, enabled: true });
    expect(validateProvider({ ...ok, settings: { ...ok.settings, port: 'x' } }, false)).toEqual(['port']);
    expect(validateProvider({ ...ok, channels: [] }, false)).toEqual(['channels']);
  });
});

describe('ranges', () => {
  it('computes the start of a period and a day', () => {
    expect(rangeSince('24h', Date.parse('2026-12-14T12:00:00Z'))).toBe('2026-12-13T12:00:00.000Z');
    expect(rangeSince('7d', Date.parse('2026-12-14T12:00:00Z'))).toBe('2026-12-07T12:00:00.000Z');
    expect(fromDate('2026-12-14')).toBe(new Date('2026-12-14T00:00:00').toISOString());
    expect(fromDate('2026-12-14', true)).toBe(new Date('2026-12-15T00:00:00').toISOString());
    expect(fromDate('')).toBeUndefined();
  });
});
