// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, mountExtension, chooseOption, selectedText } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { messagingServer, message, PROVIDERS, TEMPLATES, SUPPRESSIONS, CAPTURED, type Options } from './test/fixtures';

const module = extension as ConsoleExtension;
const ALL = ['messaging:read', 'messaging:manage', 'messaging:admin'];

let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

async function renderPage(path = '/', options: Options = {}, permissions = ALL) {
  const messaging = messagingServer(options);
  fake = fakeConsole('messaging', { server: messaging.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return messaging;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const label = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const calls = (m: Awaited<ReturnType<typeof renderPage>>, method: string, suffix: string) => m.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));

describe('tabs and permissions', () => {
  it('shows every tab to an admin; a reader sees Log and Capture only; ?tab= falls back', async () => {
    await renderPage();
    for (const tab of ['Log', 'Templates', 'Providers', 'Suppressions', 'Capture inbox']) expect(await screen.findByRole('tab', { name: tab })).toBeTruthy();
    unmount?.();
    cleanup();
    await renderPage('/?tab=providers', {}, ['messaging:read']);
    await screen.findByRole('tab', { name: 'Log' });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Log', 'Capture inbox']);
    expect(screen.getByRole('tab', { name: 'Log' }).getAttribute('aria-selected')).toBe('true');
    unmount?.();
    cleanup();
    await renderPage('/', {}, ['messaging:read', 'messaging:manage']);
    await screen.findByRole('tab', { name: 'Templates' });
    expect(screen.queryByRole('tab', { name: 'Providers' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Suppressions' })).toBeNull();
  });
});

describe('Log and statistics', () => {
  it('lists the messages with status badges and shows the tiles', async () => {
    await renderPage();
    expect(await screen.findByText('user-m1@example.com')).toBeTruthy();
    expect(screen.getByText('x@example.com')).toBeTruthy();
    const stats = await screen.findByTestId('stats');
    await waitFor(() => expect(within(stats).getByText('Failed or bounced').parentElement?.textContent).toContain('3'));
    expect(within(stats).getByText('resend')).toBeTruthy();
  });

  it('filters by status through the query', async () => {
    const m = await renderPage();
    await screen.findByText('user-m1@example.com');
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Failed' }));
    await waitFor(() => expect(m.calls.some(c => c.path.includes('/messages?') && c.path.includes('status=failed'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('user-m1@example.com')).toBeNull());
  });

  it('the template filter is a select fed by messaging.templates (server search), kept in ?template=, and clearable', async () => {
    const m = await renderPage('/', { choices: { 'messaging.templates': [{ value: 'content.comment.pending', label: 'Comment pending' }, { value: 'auth.reset' }] } });
    await screen.findByText('user-m1@example.com');
    await chooseOption('Template', 'Comment pending');
    expect(m.calls.some(c => c.path.startsWith('/api/v1/qcli/choices/messaging.templates'))).toBe(true);
    await waitFor(() => expect(fake.state.path).toContain('template=content.comment.pending'));
    await waitFor(() => expect(m.calls.some(c => c.path.includes('/messages?') && c.path.includes('template=content.comment.pending'))).toBe(true));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' }).at(-1)!);
    await waitFor(() => expect(fake.state.path).not.toContain('template='));
  });

  it('without the provider the template filter stays a search box', async () => {
    await renderPage('/');
    await screen.findByText('user-m1@example.com');
    expect(await screen.findByRole('searchbox', { name: 'Template' })).toBeTruthy();
  });

  it('applies the recipient filter after typing stops', async () => {
    const m = await renderPage();
    await screen.findByText('user-m1@example.com');
    const lists = () => m.calls.filter(c => c.path.includes('/messages?')).length;
    const before = lists();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Recipient' }), { target: { value: 'x@' } });
    expect(lists()).toBe(before);
    await waitFor(() => expect(m.calls.some(c => c.path.includes('to=x%40'))).toBe(true));
  });

  it('filters by since and until dates (the end of the day included)', async () => {
    const m = await renderPage();
    await screen.findByText('user-m1@example.com');
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Until date'), { target: { value: '2026-12-02' } });
    await waitFor(() => expect(m.calls.some(c => c.path.includes('/messages?') && c.path.includes(`since=${encodeURIComponent(new Date('2026-12-01T00:00:00').toISOString())}`) && c.path.includes(`until=${encodeURIComponent(new Date('2026-12-03T00:00:00').toISOString())}`))).toBe(true));
  });

  it('reloads the log and the tiles when a message changes status', async () => {
    const m = await renderPage();
    await screen.findByText('user-m1@example.com');
    const lists = () => m.calls.filter(c => c.path.includes('/messages?')).length;
    const stats = () => m.calls.filter(c => c.path.includes('/stats')).length;
    const [l, s] = [lists(), stats()];
    fake.emit({ type: 'messaging:status', id: 'm3', channel: 'email', status: 'sent' });
    await waitFor(() => expect(lists()).toBeGreaterThan(l));
    await waitFor(() => expect(stats()).toBeGreaterThan(s));
  });
});

describe('Message detail', () => {
  it('shows the timeline and the content, the HTML in a sandboxed frame with no scripts and no remote content', async () => {
    await renderPage('/?message=m1');
    const timeline = await screen.findByTestId('timeline');
    expect(within(timeline).getAllByRole('listitem').map(li => li.textContent?.split(/\d/)[0])).toEqual(['Queued', 'Sending', 'Sent', 'Delivered']);
    expect(within(timeline).getByText('resend: 202')).toBeTruthy();
    const frame = screen.getByTestId('html-frame') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain("default-src 'none'");
    expect(frame.getAttribute('srcdoc')).toContain('Hello <b>m1</b>');
    expect(frame.getAttribute('src')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Text' }));
    expect(await screen.findByText('Hello m1')).toBeTruthy();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('retries a failed message and cancels a queued one after asking', async () => {
    const m = await renderPage('/?message=m2');
    expect(await screen.findByText('recipient rejected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel sending' })).toBeNull();
    const gets = () => m.calls.filter(c => c.method === 'GET' && c.path.endsWith('/messages/m2')).length;
    const before = gets();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls(m, 'POST', '/messages/m2/retry')).toHaveLength(1));
    // The answer is the new state: queued, the retry event on the timeline, no second GET
    await waitFor(() => expect(within(screen.getByTestId('timeline')).getAllByRole('listitem')).toHaveLength(5));
    expect(screen.queryByText('recipient rejected')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel sending' })).toBeTruthy();
    expect(gets()).toBe(before);
    unmount?.();
    cleanup();
    const q = await renderPage('/?message=m3');
    await screen.findByTestId('message-detail');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel sending' }));
    expect(calls(q, 'POST', '/messages/m3/cancel')).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel sending' }));
    await waitFor(() => expect(calls(q, 'POST', '/messages/m3/cancel')).toHaveLength(1));
  });

  it('offers no Retry without messaging:manage, and says when the content is hidden', async () => {
    await renderPage('/?message=m2', { messages: [message('m2', { status: 'failed', to: ['x***@example.com'], text: undefined, html: undefined })] }, ['messaging:read']);
    await screen.findByTestId('message-detail');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByText('The content is not shown to you.')).toBeTruthy();
    expect(screen.queryByTestId('html-frame')).toBeNull();
  });

  it('follows the status events of the message it shows', async () => {
    const m = await renderPage('/?message=m3');
    await screen.findByTestId('message-detail');
    const gets = () => m.calls.filter(c => c.method === 'GET' && c.path.endsWith('/messages/m3')).length;
    const before = gets();
    fake.emit({ type: 'messaging:status', id: 'other', status: 'sent' });
    await new Promise(r => setTimeout(r, 700));
    expect(gets()).toBe(before);
    fake.emit({ type: 'messaging:status', id: 'm3', status: 'sent' });
    await waitFor(() => expect(gets()).toBeGreaterThan(before));
  });
});

describe('Templates', () => {
  it('lists the templates and opens the editor with a live preview from sample data', async () => {
    const m = await renderPage('/?tab=templates');
    fireEvent.click((await screen.findAllByText('content.comment.pending'))[0]);
    await screen.findByTestId('template-editor');
    // Sample data comes from the variables the template uses
    expect((screen.getByLabelText('Sample data (JSON)') as HTMLTextAreaElement).value).toContain('"name": "Sample name"');
    const preview = await screen.findByTestId('preview');
    await waitFor(() => expect(within(preview).getByTestId('preview-subject').textContent).toBe('New comment on Sample title'));
    fireEvent.change(screen.getByLabelText('Sample data (JSON)'), { target: { value: '{"title":"Hello","name":"Ana"}' } });
    await waitFor(() => expect(screen.getByTestId('preview-subject').textContent).toBe('New comment on Hello'));
    expect(screen.getByTestId('preview-text').textContent).toBe('Hi Ana, a comment waits.');
    expect(calls(m, 'POST', '/templates/preview').length).toBeGreaterThan(1);
  });

  it('shows a syntax error with its position and keeps the last good preview', async () => {
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=en');
    await screen.findByTestId('preview');
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'line one\nHi {{#if vip}} never closed' } });
    // The server names the field: the error is under the Text input, not in a banner
    const inline = await screen.findByText(/Unclosed \{\{#if\}\}/);
    expect(inline.textContent).toContain('Line 2, column 4');
    expect(inline.closest('div')?.querySelector('textarea')).toBe(screen.getByLabelText('Text'));
    expect(screen.queryByTestId('syntax-error')).toBeNull();
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'fixed' } });
    await waitFor(() => expect(screen.queryByText(/Unclosed/)).toBeNull());
  });

  it('shows the position of a syntax error the save refuses', async () => {
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=ro', {
      onSaveTemplate: () => new Response(JSON.stringify({ error: 'Unknown filter', position: 7, line: 1, column: 8 }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    });
    await screen.findByTestId('preview');
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'x {{ a | nope }}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    // The server names no field: the problem sits on the text, and Save stays off until the text changes
    const inline = await screen.findByText(/Unknown filter/);
    expect(inline.textContent).toContain('Line 1, column 8');
    expect(inline.closest('div')?.querySelector('textarea')).toBe(screen.getByLabelText('Text'));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId('submit-reason')[0].textContent).toBe('Fix: Text');
  });

  it('shows a save refusal under the subject when the server names it', async () => {
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=ro', {
      onSaveTemplate: () => new Response(JSON.stringify({ error: 'Unknown filter', field: 'subject', position: 5, line: 1, column: 6 }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    });
    await screen.findByTestId('preview');
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'x {{ a | nope }}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const inline = await screen.findByText(/Unknown filter/);
    expect(inline.textContent).toContain('Line 1, column 6');
    expect(inline.closest('div')?.querySelector('input')).toBe(screen.getByLabelText('Subject'));
    expect(screen.queryByTestId('syntax-error')).toBeNull();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId('submit-reason')[0].textContent).toBe('Fix: Subject');
  });

  it('links every message a test send created when the server split it', async () => {
    await renderPage('/?edit=alerts.rate&editChannel=push&editLanguage=en', { testIds: ['t1', 't2'] });
    await screen.findByTestId('preview');
    fireEvent.change(label('Send a test to'), { target: { value: 'tok1,tok2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }));
    const list = await screen.findByTestId('test-ids');
    expect(within(list).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([expect.stringContaining('?message=t1'), expect.stringContaining('?message=t2')]);
  });

  it('saves, resets a customised template after asking, and offers no reset for a default', async () => {
    const m = await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=ro');
    await screen.findByTestId('preview');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Nou' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(m, 'PUT', '/templates/content.comment.pending/email/ro')).toHaveLength(1));
    expect(calls(m, 'PUT', '/email/ro')[0].body).toEqual({ subject: 'Nou', text: 'Salut {{ name }}', html: '<p>Salut</p>' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to default' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset to default' }));
    await waitFor(() => expect(calls(m, 'DELETE', '/email/ro')).toHaveLength(1));
    unmount?.();
    cleanup();
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=en');
    await screen.findByTestId('template-editor');
    expect(screen.queryByRole('button', { name: 'Reset to default' })).toBeNull();
  });

  it('sends a test of the saved template, not while there are unsaved changes', async () => {
    const m = await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=en');
    await screen.findByTestId('preview');
    fireEvent.change(label('Send a test to'), { target: { value: 'me@example.com' } });
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'changed' } });
    expect((screen.getByRole('button', { name: 'Send test' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Save your changes first: the test sends the saved template.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Hi {{ name }}, a comment waits.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send test' }));
    await waitFor(() => expect(calls(m, 'POST', '/templates/test')).toHaveLength(1));
    expect(calls(m, 'POST', '/templates/test')[0].body).toMatchObject({ key: 'content.comment.pending', channel: 'email', language: 'en', to: 'me@example.com' });
  });

  it('Send test needs a recipient and valid sample data; invalid sample data does not block Save', async () => {
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=ro');
    await screen.findByTestId('preview');
    const send = () => screen.getByRole('button', { name: 'Send test' }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Send a test to');
    fireEvent.change(label('Send a test to'), { target: { value: 'me@example.com' } });
    expect(send().disabled).toBe(false);
    fireEvent.change(label('Subject'), { target: { value: 'Nou' } });
    fireEvent.change(screen.getByLabelText('Sample data (JSON)'), { target: { value: '{oops' } });
    expect(await screen.findByText(/Not valid JSON/)).toBeTruthy();
    expect(send().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('is read-only without messaging:manage reaching it (no Save, no test)', async () => {
    await renderPage('/?edit=content.comment.pending&editChannel=email&editLanguage=en', {}, ['messaging:read']);
    await screen.findByTestId('template-editor');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send test' })).toBeNull();
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).disabled).toBe(true);
  });
});

describe('Providers', () => {
  it('groups providers by channel in failover order, with the primary marked and masked secrets', async () => {
    await renderPage('/?tab=providers');
    const email = await screen.findByRole('region', { name: 'Email' });
    const rows = within(email).getAllByRole('listitem');
    expect(rows.map(r => r.getAttribute('data-testid'))).toEqual(['provider-email-resend', 'provider-email-smtp', 'provider-email-capture']);
    expect(within(rows[0]).getByText('Primary')).toBeTruthy();
    expect(within(rows[0]).getByText(/apiKey: ••••abcd/)).toBeTruthy();
    expect(within(rows[2]).getByText('Added in code')).toBeTruthy();
    expect(within(rows[2]).queryByRole('button', { name: 'Edit capture' })).toBeNull();
    expect(within(await screen.findByRole('region', { name: 'Chat' })).getByText('Disabled')).toBeTruthy();
  });

  it('warns on the list when a provider does not verify the server certificate, and the form shows the choice', async () => {
    const m = await renderPage('/?tab=providers');
    const lab = await screen.findByTestId('provider-sms-lab');
    expect(within(lab).getByText('Certificate not verified')).toBeTruthy();
    expect(within(await screen.findByTestId('provider-email-smtp')).queryByText('Certificate not verified')).toBeNull();
    fireEvent.click(within(lab).getByRole('button', { name: 'Edit lab' }));
    expect(screen.getByLabelText('Verify the server certificate').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByLabelText('Verify the server certificate'));
    // Turning the check on changes the trust of the connection: the stored secrets are asked for again
    expect(screen.getByTestId('resecret')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(m, 'PUT', '/providers/lab')).toHaveLength(1));
    expect(calls(m, 'PUT', '/providers/lab')[0].body?.settings).toMatchObject({ rejectUnauthorized: true });
  });

  it('adding an SMTP provider sends the certificate check, on by default', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a provider' }));
    await chooseOption('Type', 'smtp');
    expect(screen.getByLabelText('Verify the server certificate').getAttribute('aria-checked')).toBe('true');
    fireEvent.change(label('Name'), { target: { value: 'office' } });
    fireEvent.change(label('Host'), { target: { value: 'mail.example.com' } });
    fireEvent.change(label('From address'), { target: { value: 'a@b.c' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(m, 'POST', '/providers')).toHaveLength(1));
    expect(calls(m, 'POST', '/providers')[0].body?.settings).toMatchObject({ host: 'mail.example.com', rejectUnauthorized: true });
  });

  it('shows a provider error as a badge and asks for its secrets again on edit', async () => {
    const m = await renderPage('/?tab=providers');
    const row = await screen.findByTestId('provider-push-broken');
    expect(within(row).getByText('Error')).toBeTruthy();
    expect(screen.getByTestId('provider-error-broken').textContent).toBe('secret cannot be decrypted; enter it again');
    fireEvent.click(within(row).getByRole('button', { name: 'Edit broken' }));
    expect(screen.getByTestId('resecret').textContent).toContain('cannot be read');
    expect(label('API key *')).toBeTruthy();
    // Every secret of the provider is asked for again: Save stays off and says which
    const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: API key, Webhook signing secret');
    fireEvent.blur(label('API key *'));
    expect(await screen.findAllByText('This field is required')).toHaveLength(1);
    expect(calls(m, 'PUT', '/providers/broken')).toHaveLength(0);
    fireEvent.change(label('Webhook signing secret *'), { target: { value: 'whsec_new' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(label('API key *'), { target: { value: 're_new' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(calls(m, 'PUT', '/providers/broken')).toHaveLength(1));
    expect(calls(m, 'PUT', '/providers/broken')[0].body?.settings).toMatchObject({ apiKey: 're_new' });
  });

  it('moves a provider up: the two swap priorities', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Move smtp up' }));
    await waitFor(() => expect(calls(m, 'PUT', '/providers/smtp')).toHaveLength(1));
    // A reorder sends the priority only: stored secrets and settings stay as they are
    expect(calls(m, 'PUT', '/providers/smtp')[0].body).toEqual({ priority: 10 });
    expect(calls(m, 'PUT', '/providers/resend')[0].body).toEqual({ priority: 20 });
  });

  it('tests a provider and shows the result', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Test resend' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'resend: the credentials work')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Test smtp' }));
    await waitFor(() => expect(fake.state.notices.some(n => n.message === 'smtp: connection refused' && n.kind === 'error')).toBe(true));
    expect(calls(m, 'POST', '/providers/smtp/test')).toHaveLength(1);
  });

  it('moves a provider past one added in code by taking a priority next to it', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Move smtp down' }));
    await waitFor(() => expect(calls(m, 'PUT', '/providers/smtp')).toHaveLength(1));
    expect(calls(m, 'PUT', '/providers/smtp')[0].body).toEqual({ priority: 31 });
    expect(calls(m, 'PUT', '/providers/capture')).toHaveLength(0);
    // A provider added in code does not move itself
    expect((screen.getByRole('button', { name: 'Move capture up' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks for the secrets again when an endpoint setting of the stored provider changes', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit smtp' }));
    expect(screen.queryByTestId('resecret')).toBeNull();
    fireEvent.change(label('Host'), { target: { value: 'other.example.com' } });
    expect(screen.getByTestId('resecret').textContent).toContain('enter them again');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Password');
    expect(calls(m, 'PUT', '/providers/smtp')).toHaveLength(0);
    fireEvent.change(label('Password *'), { target: { value: 'new-pw' } });
    fireEvent.change(label('User'), { target: { value: '' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(m, 'PUT', '/providers/smtp')).toHaveLength(1));
    expect(calls(m, 'PUT', '/providers/smtp')[0].body?.settings).toMatchObject({ host: 'other.example.com', password: 'new-pw', user: '' });
  });

  it('says a secret is stored on the server only when the provider has it', async () => {
    await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit smtp' }));
    const hint = 'Stored on the server; never shown again.';
    expect(screen.getAllByText(hint)).toHaveLength(1);
    expect(label('Password').closest('div')?.textContent).toContain(hint);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit lab' }));
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a provider' }));
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('adds a provider: required fields first, then the secret goes in the request', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a provider' }));
    const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Name, From address, API key');
    fireEvent.blur(label('Name'));
    expect(await screen.findByText('This field is required')).toBeTruthy();
    fireEvent.change(label('Name'), { target: { value: 'bad name' } });
    expect(await screen.findByText('Check this field.')).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(calls(m, 'POST', '/providers')).toHaveLength(0);
    fireEvent.change(label('Name'), { target: { value: 'backup' } });
    fireEvent.change(label('API key'), { target: { value: 're_secret' } });
    fireEvent.change(label('From address'), { target: { value: 'a@b.c' } });
    expect(label('API key').type).toBe('password');
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(calls(m, 'POST', '/providers')).toHaveLength(1));
    expect(calls(m, 'POST', '/providers')[0].body).toEqual({ id: 'backup', type: 'resend', channels: ['email'], settings: { apiKey: 're_secret', from: 'a@b.c' }, priority: 60, enabled: true });
  });

  it('needs a whole-number port and shows a server refusal of a setting under it', async () => {
    const m = await renderPage('/?tab=providers', {
      onCreateProvider: () => new Response(JSON.stringify({ error: 'Host is not allowed', field: 'settings.host' }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a provider' }));
    await chooseOption('Type', 'smtp');
    fireEvent.change(label('Name'), { target: { value: 'office' } });
    fireEvent.change(label('Host'), { target: { value: 'mail.example.com' } });
    fireEvent.change(label('From address'), { target: { value: 'a@b.c' } });
    fireEvent.change(label('Port'), { target: { value: '25x' } });
    fireEvent.blur(label('Port'));
    expect(await screen.findByText('Enter a whole number')).toBeTruthy();
    const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fix: Port');
    fireEvent.change(label('Port'), { target: { value: '587' } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    const refusal = await screen.findByText('Host is not allowed');
    expect(refusal.closest('div')?.querySelector('input')).toBe(label('Host'));
    expect(calls(m, 'POST', '/providers')[0].body?.settings).toMatchObject({ host: 'mail.example.com', port: 587 });
  });

  it('edits without the secret: the masked value is only a placeholder and the secret is not sent unless typed', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit resend' }));
    const key = label('API key');
    expect(key.value).toBe('');
    expect(key.placeholder).toContain('••••abcd');
    fireEvent.change(label('From address'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(m, 'PUT', '/providers/resend')).toHaveLength(1));
    expect(calls(m, 'PUT', '/providers/resend')[0].body?.settings).toEqual({ from: 'new@example.com' });
  });

  it('deletes after asking', async () => {
    const m = await renderPage('/?tab=providers');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete smtp' }));
    expect(calls(m, 'DELETE', '/providers/smtp')).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(m, 'DELETE', '/providers/smtp')).toHaveLength(1));
  });
});

describe('Suppressions', () => {
  it('adds an address with the channel and reason chosen in the selects', async () => {
    const m = await renderPage('/?tab=suppressions');
    await screen.findByText('bounced@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Add an address' }));
    const dialog = await screen.findByRole('dialog');
    await chooseOption('Channel', 'SMS');
    await chooseOption('Reason', 'Complaint');
    expect(selectedText('Reason')).toEqual(['Complaint']);
    fireEvent.change(within(dialog).getByLabelText('Address'), { target: { value: '+37360000000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add an address' }));
    await waitFor(() => expect(calls(m, 'POST', '/suppressions')).toHaveLength(1));
    expect(calls(m, 'POST', '/suppressions')[0].body).toMatchObject({ channel: 'sms', address: '+37360000000', reason: 'complaint' });
  });

  it('lists, searches on the server, adds and removes after asking', async () => {
    const m = await renderPage('/?tab=suppressions');
    expect(await screen.findByText('bounced@example.com')).toBeTruthy();
    expect(screen.getByText('mailbox full')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search addresses' }), { target: { value: 'bounced' } });
    await waitFor(() => expect(m.calls.some(c => c.path.includes('suppressions?') && c.path.includes('q=bounced'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Add an address' }));
    const add = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Add an address' }) as HTMLButtonElement;
    await screen.findByRole('dialog');
    expect(add().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Address');
    fireEvent.blur(label('Address'));
    expect(await screen.findByText('This field is required')).toBeTruthy();
    fireEvent.change(label('Address'), { target: { value: 'spam@example.com' } });
    expect(add().disabled).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add an address' }));
    await waitFor(() => expect(calls(m, 'POST', '/suppressions')).toHaveLength(1));
    expect(calls(m, 'POST', '/suppressions')[0].body).toEqual({ channel: 'email', address: 'spam@example.com', reason: 'manual' });

    fireEvent.click(await screen.findByRole('button', { name: 'Remove bounced@example.com' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls(m, 'DELETE', '/suppressions/email/bounced%40example.com')).toHaveLength(1));
  });
});

describe('Capture inbox', () => {
  it('shows a captured email in a sandboxed frame without scripts or remote content', async () => {
    await renderPage('/?tab=capture');
    fireEvent.click(await screen.findByText('Welcome'));
    const view = await screen.findByTestId('capture-view');
    const frame = within(view).getByTestId('html-frame') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain("default-src 'none'");
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Welcome</h1>');
    expect(frame.getAttribute('srcdoc')).toContain("img-src data:");
    // A text-only (push) message shows as text
    fireEvent.click(screen.getByText('Rate moved'));
    expect(await within(await screen.findByTestId('capture-view')).findByText('Rate moved', { selector: 'pre' })).toBeTruthy();
  });

  it('clears the inbox after asking (messaging:manage)', async () => {
    const m = await renderPage('/?tab=capture');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear the inbox' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear the inbox' }));
    await waitFor(() => expect(calls(m, 'DELETE', '/capture')).toHaveLength(1));
    expect(await screen.findByText('Nothing captured yet.')).toBeTruthy();
  });

  it('refreshes on message status events', async () => {
    const m = await renderPage('/?tab=capture');
    await screen.findByText('Welcome');
    const before = calls(m, 'GET', '/capture').length;
    fake.emit({ type: 'messaging:status', id: 'x', status: 'delivered' });
    await waitFor(() => expect(calls(m, 'GET', '/capture').length).toBeGreaterThan(before));
  });
});

describe('Pagination on every list', () => {
  const many = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i + 1));
  const asked = (m: Awaited<ReturnType<typeof renderPage>>, route: string) =>
    m.calls.filter(c => c.method === 'GET' && c.path.split('?')[0].endsWith(route)).map(c => new URLSearchParams(c.path.split('?')[1] ?? ''));
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  it('log: asks for page 1 of 20, pages with the pager and keeps page and size in the URL', async () => {
    const m = await renderPage('/', { messages: many(45, i => message(`m${i}`, { to: [`rcpt-${i}@example.com`] })) });
    expect(await screen.findByText('rcpt-1@example.com')).toBeTruthy();
    expect(screen.queryByText('rcpt-21@example.com')).toBeNull();
    expect(asked(m, '/messages')[0].get('page')).toBe('1');
    expect(asked(m, '/messages')[0].get('size')).toBe('20');
    next();
    expect(await screen.findByText('rcpt-21@example.com')).toBeTruthy();
    expect(fake.state.path).toBe('/?page=2');
    fireEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    expect(screen.queryByRole('option', { name: '200' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(fake.state.path).toBe('/?size=50'));
    expect(await screen.findByText('rcpt-45@example.com')).toBeTruthy();
  });

  it('log: opens the page of the URL, goes back to page 1 on a new filter and off a page past the end', async () => {
    await renderPage('/?page=3', { messages: many(45, i => message(`m${i}`, { to: [`rcpt-${i}@example.com`], status: i > 40 ? 'failed' : 'delivered' })) });
    expect(await screen.findByText('rcpt-41@example.com')).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Failed' }));
    await waitFor(() => expect(fake.state.path).toBe('/?status=failed'));
    unmount?.();
    cleanup();
    await renderPage('/?page=9', { messages: many(45, i => message(`m${i}`, { to: [`rcpt-${i}@example.com`] })) });
    expect(await screen.findByText('rcpt-41@example.com')).toBeTruthy();
    expect(fake.state.path).toBe('/?page=3');
  });

  it('templates: pages the list', async () => {
    const templates = many(25, i => ({ ...TEMPLATES[0], key: `tpl.${String(i).padStart(2, '0')}` }));
    const m = await renderPage('/?tab=templates', { templates });
    expect(await screen.findByText('tpl.01')).toBeTruthy();
    expect(screen.queryByText('tpl.21')).toBeNull();
    next();
    expect(await screen.findByText('tpl.21')).toBeTruthy();
    expect(fake.state.path).toBe('/?tab=templates&page=2');
    expect(asked(m, '/templates').pop()!.get('page')).toBe('2');
  });

  it('suppressions: pages on the server, with the search and the page in the URL', async () => {
    const suppressions = many(25, i => ({ ...SUPPRESSIONS[0], address: `blocked-${String(i).padStart(2, '0')}@example.com` }));
    const m = await renderPage('/?tab=suppressions', { suppressions });
    expect(await screen.findByText('blocked-01@example.com')).toBeTruthy();
    expect(screen.queryByText('blocked-21@example.com')).toBeNull();
    next();
    expect(await screen.findByText('blocked-21@example.com')).toBeTruthy();
    expect(fake.state.path).toBe('/?tab=suppressions&page=2');
    expect(asked(m, '/suppressions').pop()!.get('size')).toBe('20');
    // A search starts again from the first page
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search addresses' }), { target: { value: 'blocked-0' } });
    await waitFor(() => expect(fake.state.path).toBe('/?tab=suppressions&q=blocked-0'));
  });

  it('capture: pages the inbox on the server', async () => {
    const captured = many(25, i => ({ ...CAPTURED[0], id: `k${i}`, subject: `Mail ${String(i).padStart(2, '0')}` }));
    const m = await renderPage('/?tab=capture', { captured });
    expect(await screen.findByText('Mail 01')).toBeTruthy();
    expect(screen.queryByText('Mail 21')).toBeNull();
    next();
    expect(await screen.findByText('Mail 21')).toBeTruthy();
    expect(fake.state.path).toBe('/?tab=capture&page=2');
    expect(asked(m, '/capture').pop()!.get('page')).toBe('2');
  });

  it('providers: loads every page of 100 (the failover order spans all), and the pager pages the ordered rows', async () => {
    const providers = many(130, i => ({ ...PROVIDERS[0], id: `p${String(i).padStart(3, '0')}`, priority: i }));
    const m = await renderPage('/?tab=providers', { providers });
    expect(await screen.findByText('p001')).toBeTruthy();
    expect(asked(m, '/providers').map(p => [p.get('page'), p.get('size')])).toEqual([['1', '100'], ['2', '100']]);
    expect(screen.queryByText('p021')).toBeNull();
    // The first of the whole list is the primary, wherever the page is
    expect(screen.getAllByText('Primary')).toHaveLength(1);
    next();
    expect(await screen.findByText('p021')).toBeTruthy();
    expect(screen.queryByText('Primary')).toBeNull();
    expect(fake.state.path).toBe('/?tab=providers&page=2');
  });
});
