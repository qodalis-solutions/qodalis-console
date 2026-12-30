// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import ErrorPagesTab from './ErrorPagesTab';
import MaintenanceBanner from '../../components/MaintenanceBanner';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
// CodeMirror is not typed into from a test: the shared editor is a plain text area here
vi.mock('@qodalis/console-kit', async importOriginal => {
  const original = await importOriginal<typeof import('@qodalis/console-kit')>();
  return { ...original, CodeEditor: ({ value, onChange, label, readOnly }: { value: string; onChange: (v: string) => void; label: string; readOnly?: boolean }) => <textarea aria-label={label} readOnly={readOnly} value={value} onChange={e => onChange(e.target.value)} /> };
});

interface Call { method: string; url: string; body?: { changes?: Record<string, unknown>; version?: string } }
let calls: Call[] = [];
let stored: Record<string, string | null> = {};
let maintenance = false;
let refuse: Record<string, string> | null = null;
let writable = true;

const DEFAULTS = [404, 403, 500, 503].map((status, i) => ({ status, setting: ['notFound', 'noAccess', 'serverError', 'maintenancePage'][i], html: `<h1>default ${status} {{path}}</h1>` }));
const entry = (key: string, value: unknown) => ({ key, label: key, description: '', type: key === 'maintenance' ? 'boolean' : 'string', value, default: key === 'maintenance' ? false : null, source: 'default', mutable: true, requiresRestart: false, sensitive: false, editor: key === 'maintenance' ? undefined : 'html' });

function serve() {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.split('?')[0];
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/api/v1/qd/config/console' && !init?.method) {
      return json({
        id: 'console', title: 'Console', description: '', order: 1, writable,
        sections: [{ id: 'errorPages', title: 'Error pages', description: '', mutable: true, version: 'v1', allowCustomKeys: false,
          entries: [...['notFound', 'noAccess', 'serverError', 'maintenancePage'].map(k => entry(k, stored[k] ?? null)), entry('maintenance', maintenance)] }],
      });
    }
    if (path === '/api/v1/qd/config/console/errorPages' && init?.method === 'PATCH') {
      if (refuse) return json({ error: 'validation failed', errors: refuse }, 400);
      const changes = JSON.parse(String(init.body)).changes as Record<string, unknown>;
      for (const [k, v] of Object.entries(changes)) {
        if (k === 'maintenance') maintenance = v === true;
        else stored[k] = v as string | null;
      }
      return json({ provider: 'console', applied: Object.keys(changes), requiresRestart: false, version: 'v2' });
    }
    if (path === '/api/v1/qd/console/error-pages/defaults') return json({ items: DEFAULTS, total: 4 });
    return json({ error: 'not found' }, 404);
  }));
}

async function mount() {
  render(<I18nProvider><MemoryRouter><MaintenanceBanner /><ErrorPagesTab /></MemoryRouter></I18nProvider>);
  await act(async () => {});
  await screen.findByRole('switch', { name: 'Maintenance mode' });
}
const editor = (name = /HTML of the page Page not found/) => screen.getByLabelText(name) as HTMLTextAreaElement;
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const patches = () => calls.filter(c => c.method === 'PATCH');

beforeEach(() => {
  permissions = ['*']; stored = {}; maintenance = false; refuse = null; writable = true;
  localStorage.clear(); localStorage.setItem('qd_admin_locale', 'en');
  setToken('good-token');
  serve();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the Error pages tab', () => {
  it('shows Default, previews the built-in page in a sandboxed frame and starts from the default', async () => {
    await mount();
    expect(screen.getByText('Default')).toBeTruthy();
    const frame = screen.getByTitle(/Preview of the page Page not found/) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain('default 404 /old/address');
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Start from the default' }));
    expect(editor().value).toBe('<h1>default 404 {{path}}</h1>');
    expect(save().disabled).toBe(false);
    expect(screen.getByTestId('error-page-size').textContent).toBe('1 KB of 256 KB');
  });

  it('saves the changed pages and reports Custom', async () => {
    await mount();
    fireEvent.change(editor(), { target: { value: '<h1>Gone {{path}}</h1>' } });
    expect(frameHtml()).toContain('Gone /old/address');
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ changes: { notFound: '<h1>Gone {{path}}</h1>' }, version: 'v1' });
    await waitFor(() => expect(screen.getByText('Custom')).toBeTruthy());
    expect(save().disabled).toBe(true);
  });

  it('disables Save while the page has what the server refuses and says why', async () => {
    await mount();
    fireEvent.change(editor(), { target: { value: '<script>x</script>' } });
    expect(save().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('<script>');
    fireEvent.change(editor(), { target: { value: '<a onclick="x">y</a>' } });
    expect(screen.getByRole('alert').textContent).toContain('event handler');
  });

  it('shows the refusal of the server next to the editor', async () => {
    await mount();
    refuse = { notFound: 'must not contain <embed>' };
    fireEvent.change(editor(), { target: { value: '<p>fine for the client</p>' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('The server refused the page:'));
    expect(screen.getByRole('alert').textContent).toContain('<embed>');
  });

  it('resets a custom page to the default after a confirmation (saves null)', async () => {
    stored = { notFound: '<h1>mine</h1>' };
    await mount();
    expect(screen.getByText('Custom')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(patches()).toHaveLength(0);
    await screen.findByText('Reset Page not found (404) to the default?');
    fireEvent.click(screen.getAllByRole('button', { name: 'Reset to default' }).pop()!);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body?.changes).toEqual({ notFound: null });
  });

  it('turns maintenance on only after a confirmation, and the shell banner follows', async () => {
    await mount();
    expect(screen.queryByText('Maintenance mode is on: visitors see the 503 page.')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Maintenance mode' }));
    expect(patches()).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body?.changes).toEqual({ maintenance: true });
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Maintenance mode' }).getAttribute('aria-checked')).toBe('true'));
    const banner = await screen.findByRole('status', { name: 'Maintenance mode is on: visitors see the 503 page.' });
    expect(banner.querySelector('a')?.getAttribute('href')).toBe('/system/error-pages');
  });

  it('turns maintenance off without asking', async () => {
    maintenance = true;
    await mount();
    fireEvent.click(screen.getByRole('switch', { name: 'Maintenance mode' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body?.changes).toEqual({ maintenance: false });
  });

  it('is read only without the permission to write settings', async () => {
    permissions = ['config:read'];
    await mount();
    expect(editor().readOnly).toBe(true);
    expect((screen.getByRole('switch', { name: 'Maintenance mode' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Start from the default' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('note').textContent).toContain('permission');
  });

  it('shows no banner to someone who cannot read the settings', async () => {
    permissions = ['admin:access'];
    maintenance = true;
    render(<I18nProvider><MemoryRouter><MaintenanceBanner /></MemoryRouter></I18nProvider>);
    await act(async () => {});
    expect(screen.queryByRole('status')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('switches between the four pages', async () => {
    await mount();
    fireEvent.click(screen.getByRole('tab', { name: 'Maintenance (503)' }));
    expect(frameHtml()).toContain('default 503');
  });
});

describe('the preview', () => {
  it('renders the built-in page, captioned, when the editor is empty, in a fixed 1280x800 frame', async () => {
    await mount();
    expect(screen.getByText(/Built-in page/)).toBeTruthy();
    const frame = document.querySelector('iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.style.width).toBe('1280px');
    expect(frame.style.height).toBe('800px');
    expect(frameHtml()).toContain('default 404');
  });

  it('switches to a 390x800 phone frame', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect((document.querySelector('iframe') as HTMLIFrameElement).style.width).toBe('390px');
  });
});

function frameHtml() {
  return (document.querySelector('iframe') as HTMLIFrameElement).getAttribute('srcdoc') ?? '';
}
