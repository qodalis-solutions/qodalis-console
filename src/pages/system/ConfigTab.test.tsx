// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import ConfigTab from './ConfigTab';
import { registerConfigEditor, type ConfigEditorProps } from '../config/configEditors';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket, json } from '../../test/fakes';
import type { ConfigEntry, ConfigProvider, ConfigStoreDescription } from '../../types';

function entry(patch: Partial<ConfigEntry> & { key: string }): ConfigEntry {
  return {
    label: patch.key, description: '', type: 'string', value: null, default: null, source: 'default',
    mutable: true, requiresRestart: false, sensitive: false, ...patch,
  };
}

function providers(): ConfigProvider[] {
  return [
    {
      id: 'server', title: 'Server', description: 'Runtime information', order: 1, writable: false,
      sections: [{
        id: 'runtime', title: 'Runtime', description: '', mutable: false, version: null, allowCustomKeys: false,
        entries: [
          entry({ key: 'version', label: 'Version', value: '1.2.3', mutable: false, source: 'runtime' }),
          entry({ key: 'jwt', label: 'JWT secret', type: 'secret', sensitive: true, isSet: true, mutable: false }),
        ],
      }],
    },
    {
      id: 'demo', title: 'Demo app', description: 'The demo host settings', order: 0, writable: true,
      sections: [{
        id: 'greeting', title: 'Greeting', description: 'What the demo says', mutable: true, version: '1', allowCustomKeys: false,
        entries: [
          entry({ key: 'text', label: 'Greeting text', description: 'Shown at sign-in', value: 'Hello', default: 'Hello', validation: { required: true, max: 10 } }),
          entry({ key: 'apiKey', label: 'Partner API key', type: 'secret', sensitive: true, isSet: true }),
          entry({ key: 'port', label: 'Port', type: 'number', value: 8080, default: 8047, source: 'environment', requiresRestart: true, validation: { min: 1, max: 65535 } }),
          entry({ key: 'enabled', label: 'Enabled', type: 'boolean', value: false, default: false }),
          entry({ key: 'level', label: 'Log level', type: 'enum', value: 'info', default: 'info', validation: { options: ['debug', 'info', 'warn'] } }),
          entry({ key: 'origins', label: 'Allowed origins', type: 'string[]', value: ['https://a.test'], default: [], validation: { pattern: '^https?://' } }),
          entry({ key: 'meta', label: 'Metadata', type: 'json', value: { a: 1 }, default: {} }),
          entry({ key: 'timeout', label: 'Timeout', type: 'duration', value: '30s', default: '30s', validation: { min: 1000 } }),
          entry({ key: 'site', label: 'Site URL', type: 'url', value: '', default: '' }),
          entry({ key: 'schedule', label: 'Schedule', editor: 'cron', value: '0 * * * *', default: '0 * * * *' }),
          entry({ key: 'locked', label: 'Locked', value: 'fixed', default: 'fixed', mutable: false, source: 'file' }),
        ],
      }],
    },
    {
      id: 'custom', title: 'Custom', description: '', order: 2, writable: true,
      sections: [{
        id: 'custom', title: 'Custom settings', description: '', mutable: true, version: '4', allowCustomKeys: true,
        entries: [entry({ key: 'theme', value: 'dark', default: null, source: 'database' })],
      }],
    },
  ];
}

interface Patch {
  url: string;
  body: { changes: Record<string, unknown>; version?: string };
}

let config: () => Response | Promise<Response>;
let patch: (p: Patch) => Response | Promise<Response>;
let patches: Patch[];
let gets: number;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  FakeWebSocket.install();
  patches = [];
  gets = 0;
  config = () => json({ providers: providers() });
  patch = p => json({ provider: 'demo', applied: Object.keys(p.body.changes), requiresRestart: false, version: '2' });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/v1/qcli/config' && (!init?.method || init.method === 'GET')) {
      gets++;
      return config();
    }
    if (url.startsWith('/api/v1/qcli/config/') && init?.method === 'PATCH') {
      const p = { url, body: JSON.parse(String(init.body)) };
      patches.push(p);
      return patch(p);
    }
    return json({ error: 'not found' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];

async function mount(path = '/system/config', heading = 'Greeting') {
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider><ConfigTab /></WebSocketProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await screen.findByRole('heading', { name: heading });
}

async function connect() {
  await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
  await act(async () => { last().open(); });
  return (event: Record<string, unknown>) => act(async () => { last().emit(event); });
}

const row = (key: string) => document.querySelector(`[data-config-key="${key}"]`) as HTMLElement;
const saveButton = () => screen.getByRole('button', { name: /^Save/ });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openDiff() {
  fireEvent.click(saveButton());
  return screen.findByRole('dialog');
}

async function confirmSave() {
  const dialog = await openDiff();
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
}

describe('ConfigTab loading', () => {
  it('shows a skeleton until the providers arrive', async () => {
    let answer!: (r: Response) => void;
    config = () => new Promise<Response>(r => { answer = r; });
    render(<I18nProvider><MemoryRouter><ConfigTab /></MemoryRouter></I18nProvider>);
    expect(screen.getByText('Loading configuration…')).toBeTruthy();
    await act(async () => { answer(json({ providers: providers() })); });
    expect(await screen.findByRole('heading', { name: 'Greeting' })).toBeTruthy();
    expect(screen.queryByText('Loading configuration…')).toBeNull();
  });

  it('shows the failure with Retry, which loads again', async () => {
    config = () => json({ error: 'database is down' }, 500);
    render(<I18nProvider><MemoryRouter><ConfigTab /></MemoryRouter></I18nProvider>);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not load the configuration');
    expect(alert.textContent).toContain('database is down');
    config = () => json({ providers: providers() });
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Greeting' })).toBeTruthy();
  });

  it('says so when the server has no providers', async () => {
    config = () => json({ providers: [] });
    render(<I18nProvider><MemoryRouter><ConfigTab /></MemoryRouter></I18nProvider>);
    expect(await screen.findByText('This server has no configuration providers.')).toBeTruthy();
  });
});

describe('ConfigTab providers and search', () => {
  it('lists the providers by order and opens the first; another one on click, kept in the URL', async () => {
    await mount();
    const nav = screen.getByRole('navigation', { name: 'Configuration providers' });
    expect(within(nav).getAllByRole('button').map(b => b.textContent)).toEqual(['Demo app', 'Server(Read-only)', 'Custom']);
    expect(within(nav).getByRole('button', { name: 'Demo app' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(nav).getByRole('button', { name: /Server/ }));
    expect(await screen.findByRole('heading', { name: 'Runtime' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Greeting' })).toBeNull();
  });

  it('opens the provider named in the URL', async () => {
    render(
      <I18nProvider><MemoryRouter initialEntries={['/system/config?provider=custom']}><ConfigTab /></MemoryRouter></I18nProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Custom settings' })).toBeTruthy();
  });

  it('searches keys, labels and descriptions across every provider', async () => {
    await mount();
    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: 'version' } });
    expect(screen.getByRole('heading', { name: 'Runtime' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Greeting' })).toBeNull();
    expect(row('version')).toBeTruthy();
    expect(row('jwt')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: 'sign-in' } });
    expect(row('text')).toBeTruthy();
    expect(row('port')).toBeNull();

    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: 'nothing-like-this' } });
    expect(screen.getByText('No settings match the search.')).toBeTruthy();
  });
});

describe('ConfigTab read-only rendering and badges', () => {
  it('shows read-only values as text, secrets only as set, with their badges', async () => {
    await mount('/system/config?provider=server', 'Runtime');
    expect(within(row('version')).queryByRole('textbox')).toBeNull();
    expect(within(row('version')).getByText('1.2.3')).toBeTruthy();
    expect(within(row('version')).getByText('Set at runtime')).toBeTruthy();
    expect(within(row('version')).getByText('Read-only')).toBeTruthy();
    expect(within(row('jwt')).getByText('Set')).toBeTruthy();
    expect(within(row('jwt')).queryByRole('button')).toBeNull();
    expect(row('jwt').textContent).not.toContain('Replace');
    expect(screen.getAllByText('Read-only').length).toBeGreaterThan(2); // the section's badge too
  });

  it('shows source, restart and read-only badges on a writable provider', async () => {
    await mount();
    expect(within(row('port')).getByText('Environment variable')).toBeTruthy();
    expect(within(row('port')).getByText('Restart required')).toBeTruthy();
    expect(within(row('locked')).getByText('File')).toBeTruthy();
    expect(within(row('locked')).getByText('Read-only')).toBeTruthy();
    expect(within(row('locked')).queryByRole('textbox')).toBeNull();
    expect(within(row('apiKey')).getByText('Set')).toBeTruthy();
  });
});

describe('ConfigTab inputs by type', () => {
  it('string: required and max length are checked while typing and block saving', async () => {
    await mount();
    type('Greeting text', '');
    expect(within(row('text')).getByRole('alert').textContent).toContain('Required');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    type('Greeting text', 'Far too long text');
    expect(within(row('text')).getByRole('alert').textContent).toContain('At most 10 characters');
    type('Greeting text', 'Hi');
    expect(within(row('text')).queryByRole('alert')).toBeNull();
    expect(saveButton().textContent).toContain('Save (1)');
  });

  it('number: min and max on the input and checked; text that is no number is an error', async () => {
    await mount();
    const input = screen.getByLabelText('Port') as HTMLInputElement;
    expect(input.type).toBe('number');
    expect(input.min).toBe('1');
    expect(input.max).toBe('65535');
    type('Port', '70000');
    expect(within(row('port')).getByRole('alert').textContent).toContain('At most 65,535');
    type('Port', '0');
    expect(within(row('port')).getByRole('alert').textContent).toContain('At least 1');
    type('Port', '');
    expect(within(row('port')).getByRole('alert').textContent).toContain('Must be a number');
    type('Port', '9000');
    expect(within(row('port')).queryByRole('alert')).toBeNull();
  });

  it('boolean: a switch', async () => {
    await mount();
    const toggle = screen.getByRole('switch', { name: 'Enabled' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(within(row('enabled')).getByText('Modified')).toBeTruthy();
    fireEvent.click(toggle);
    expect(within(row('enabled')).queryByText('Modified')).toBeNull();
  });

  it('enum: a select of the options', async () => {
    await mount();
    const select = screen.getByRole('combobox', { name: 'Log level' });
    fireEvent.click(select);
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['debug', 'info', 'warn']);
    fireEvent.click(screen.getByRole('option', { name: 'debug' }));
    expect(select.textContent).toContain('debug');
    expect(saveButton().textContent).toContain('Save (1)');
  });

  it('string[]: tags added with Enter, removed with ×, each checked against the pattern', async () => {
    await mount();
    const input = screen.getByLabelText('Allowed origins');
    fireEvent.change(input, { target: { value: 'https://b.test' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(row('origins')).getByText('https://b.test')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'ftp://c' } });
    fireEvent.keyDown(input, { key: ',' });
    expect(within(row('origins')).getByRole('alert').textContent).toContain("'ftp://c' must match ^https?://");
    fireEvent.click(within(row('origins')).getByRole('button', { name: 'Remove ftp://c' }));
    expect(within(row('origins')).queryByRole('alert')).toBeNull();
    expect(saveButton().textContent).toContain('Save (1)');
  });

  it('json: a textarea whose text must parse', async () => {
    await mount();
    const area = screen.getByLabelText('Metadata') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.value).toBe('{\n  "a": 1\n}');
    type('Metadata', '{"a": ');
    expect(within(row('meta')).getByRole('alert').textContent).toContain('Must be valid JSON');
    type('Metadata', '{"a": 2}');
    expect(within(row('meta')).queryByRole('alert')).toBeNull();
  });

  it('duration: units and the minimum are checked', async () => {
    await mount();
    type('Timeout', '10 minutes');
    expect(within(row('timeout')).getByRole('alert').textContent).toContain('Must be a duration such as 500ms');
    type('Timeout', '500ms');
    expect(within(row('timeout')).getByRole('alert').textContent).toContain('At least 1s');
    type('Timeout', '15m');
    expect(within(row('timeout')).queryByRole('alert')).toBeNull();
  });

  it('string with the textarea or code hint: a multi-line text', async () => {
    config = () => {
      const p = providers();
      p[1].sections[0].entries.push(entry({ key: 'notes', label: 'Notes', editor: 'textarea', value: 'a\nb' }));
      return json({ providers: p });
    };
    await mount();
    const area = screen.getByLabelText('Notes') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.value).toBe('a\nb');
  });

  it('url: must be absolute', async () => {
    await mount();
    expect((screen.getByLabelText('Site URL') as HTMLInputElement).type).toBe('url');
    type('Site URL', 'example.com');
    expect(within(row('site')).getByRole('alert').textContent).toContain('Must be an absolute URL');
    type('Site URL', 'https://example.com');
    expect(within(row('site')).queryByRole('alert')).toBeNull();
  });
});

describe('ConfigTab saving', () => {
  it('shows a diff of every change, sends one PATCH per section with its version, and says it saved', async () => {
    await mount();
    type('Greeting text', 'Hi');
    type('Port', '9000');
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }));
    const dialog = await openDiff();
    expect(within(dialog).getByText('Demo app › Greeting')).toBeTruthy();
    const text = dialog.querySelector('[data-diff-key="text"]')!;
    expect(text.textContent).toContain('Hello');
    expect(text.textContent).toContain('Hi');
    const port = dialog.querySelector('[data-diff-key="port"]')!;
    expect(port.textContent).toContain('8080');
    expect(port.textContent).toContain('9000');
    expect(port.textContent).toContain('*');
    expect(dialog.querySelector('[data-diff-key="enabled"]')!.textContent).toContain('true');
    expect(within(dialog).getByText(/\* Restart required/)).toBeTruthy();
    expect(patches).toEqual([]);

    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(patches).toEqual([{ url: '/api/v1/qcli/config/demo/greeting', body: { changes: { text: 'Hi', port: 9000, enabled: true }, version: '1' } }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Saved')).toBeTruthy();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('cancelling the diff sends nothing and keeps the edits', async () => {
    await mount();
    type('Greeting text', 'Hi');
    const dialog = await openDiff();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patches).toEqual([]);
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Hi');
  });

  it('says a restart is needed when the server says so', async () => {
    patch = () => json({ provider: 'demo', applied: ['port'], requiresRestart: true, version: '2' });
    await mount();
    type('Port', '9000');
    await confirmSave();
    expect(await screen.findByText('Saved. Some changes take effect after the server restarts.')).toBeTruthy();
  });

  it('shows the server per-key errors (400) under their inputs, cleared once edited', async () => {
    patch = () => json({ error: 'validation failed', errors: { text: 'is not allowed here', port: 'is in use' } }, 400);
    await mount();
    type('Greeting text', 'Hi');
    type('Port', '9000');
    await confirmSave();
    expect((await within(row('text')).findByRole('alert')).textContent).toContain('is not allowed here');
    expect(within(row('port')).getByRole('alert').textContent).toContain('is in use');
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Hi');
    type('Greeting text', 'Hey');
    expect(within(row('text')).queryByRole('alert')).toBeNull();
    expect(within(row('port')).getByRole('alert').textContent).toContain('is in use');
  });

  it('shows a refusal (403) with the missing permission', async () => {
    patch = () => json({ error: 'missing permission config:write' }, 403);
    await mount();
    type('Greeting text', 'Hi');
    await confirmSave();
    const alert = await screen.findByText('Missing permission: config:write');
    expect(alert).toBeTruthy();
  });

  it('on a version conflict (409) offers Reload, which drops the edits and reads the server again', async () => {
    patch = () => json({ error: 'version conflict', version: '5' }, 409);
    await mount();
    type('Greeting text', 'Hi');
    await confirmSave();
    const conflict = await screen.findByText(/Someone saved this section first/);
    expect(conflict).toBeTruthy();
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Hi');
    const getsBefore = gets;
    config = () => {
      const p = providers();
      p[1].sections[0].version = '5';
      p[1].sections[0].entries[0].value = 'Hello there';
      return json({ providers: p });
    };
    fireEvent.click(within(conflict.parentElement!).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Hello there'));
    expect(gets).toBe(getsBefore + 1);
    expect(screen.queryByText(/Someone saved this section first/)).toBeNull();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('Discard drops every edit', async () => {
    await mount();
    type('Greeting text', 'Hi');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Hello');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ConfigTab secrets', () => {
  it('Replace types a new secret, sent as is and shown only as replaced in the diff', async () => {
    await mount();
    fireEvent.click(within(row('apiKey')).getByRole('button', { name: 'Replace' }));
    const input = screen.getByLabelText('Partner API key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: 's3cret' } });
    const dialog = await openDiff();
    const diff = dialog.querySelector('[data-diff-key="apiKey"]')!;
    expect(diff.textContent).toContain('replaced');
    expect(diff.textContent).not.toContain('s3cret');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(patches[0].body.changes).toEqual({ apiKey: 's3cret' });
  });

  it('Clear sends null; Undo takes it back', async () => {
    await mount();
    fireEvent.click(within(row('apiKey')).getByRole('button', { name: 'Clear' }));
    expect(within(row('apiKey')).getByText('Will be cleared')).toBeTruthy();
    fireEvent.click(within(row('apiKey')).getByRole('button', { name: 'Undo' }));
    expect(within(row('apiKey')).queryByText('Will be cleared')).toBeNull();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(row('apiKey')).getByRole('button', { name: 'Clear' }));
    const dialog = await openDiff();
    expect(dialog.querySelector('[data-diff-key="apiKey"]')!.textContent).toContain('cleared');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(patches[0].body.changes).toEqual({ apiKey: null });
  });

  it('an unset secret offers Set and no Clear', async () => {
    config = () => {
      const p = providers();
      p[1].sections[0].entries[1].isSet = false;
      return json({ providers: p });
    };
    await mount();
    expect(within(row('apiKey')).getByText('Not set', { selector: 'span.rounded-full' })).toBeTruthy();
    expect(within(row('apiKey')).getByRole('button', { name: 'Set' })).toBeTruthy();
    expect(within(row('apiKey')).queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});

describe('ConfigTab reset to default', () => {
  it('resets a changed value to its default (null), shown in the diff', async () => {
    await mount();
    expect(within(row('text')).queryByRole('button', { name: 'Reset to default' })).toBeNull(); // already the default
    fireEvent.click(within(row('port')).getByRole('button', { name: 'Reset to default' }));
    expect(within(row('port')).getByText('Resets to the default: 8047')).toBeTruthy();
    const dialog = await openDiff();
    expect(dialog.querySelector('[data-diff-key="port"]')!.textContent).toContain('8047 (default)');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(patches[0].body.changes).toEqual({ port: null });
  });

  it('Undo of a reset keeps the value', async () => {
    await mount();
    fireEvent.click(within(row('port')).getByRole('button', { name: 'Reset to default' }));
    fireEvent.click(within(row('port')).getByRole('button', { name: 'Undo' }));
    expect((screen.getByLabelText('Port') as HTMLInputElement).value).toBe('8080');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ConfigTab free keys', () => {
  it('adds a key to a section that allows them, and removes one', async () => {
    await mount('/system/config?provider=custom', 'Custom settings');
    fireEvent.change(screen.getByLabelText('Key of the new setting'), { target: { value: 'bad key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText(/Keys use letters/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Key of the new setting'), { target: { value: 'theme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('theme already exists')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Key of the new setting'), { target: { value: 'max.items' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Type of the new setting' }));
    fireEvent.click(screen.getByRole('option', { name: 'number' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    type('max.items', '25');
    fireEvent.click(within(row('theme')).getByRole('button', { name: 'Remove' }));
    expect(within(row('theme')).getByText('Will be removed')).toBeTruthy();

    const dialog = await openDiff();
    expect(dialog.querySelector('[data-diff-key="theme"]')!.textContent).toContain('removed');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
    expect(patches[0]).toEqual({ url: '/api/v1/qcli/config/custom/custom', body: { changes: { 'max.items': 25, theme: null }, version: '4' } });
  });

  it('keeps Add disabled, and says why, until the key is valid and not taken', async () => {
    await mount('/system/config?provider=custom', 'Custom settings');
    const add = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    const key = screen.getByLabelText('Key of the new setting');
    expect(add.disabled).toBe(true);
    expect(add.title).toMatch(/^Fill in: Key of the new setting/);
    fireEvent.change(key, { target: { value: 'bad key' } });
    expect(add.disabled).toBe(true);
    expect(add.title).toMatch(/^Fix: /);
    expect(screen.getByRole('alert').textContent).toMatch(/Keys use letters/);
    fireEvent.change(key, { target: { value: 'theme' } });
    expect(add.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('theme already exists');
    fireEvent.change(key, { target: { value: 'extra' } });
    expect(add.disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(add);
    expect(row('extra')).toBeTruthy();
    expect((key as HTMLInputElement).value).toBe('');
    expect(add.disabled).toBe(true);
  });

  it('Undo on a new key takes it away again', async () => {
    await mount('/system/config?provider=custom', 'Custom settings');
    fireEvent.change(screen.getByLabelText('Key of the new setting'), { target: { value: 'extra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(row('extra')).toBeTruthy();
    fireEvent.click(within(row('extra')).getByRole('button', { name: 'Undo' }));
    expect(row('extra')).toBeNull();
  });

  it('offers no new keys where the section does not allow them', async () => {
    await mount();
    expect(screen.queryByLabelText('Key of the new setting')).toBeNull();
  });
});

describe('ConfigTab live refresh', () => {
  it('reads the server again on config:changed when nothing is being edited', async () => {
    await mount();
    const emit = await connect();
    config = () => {
      const p = providers();
      p[1].sections[0].entries[0].value = 'Changed elsewhere';
      return json({ providers: p });
    };
    await emit({ type: 'config:changed', provider: 'demo', section: 'greeting', keys: ['text'], version: '2', requiresRestart: false, user: 'bob' });
    await waitFor(() => expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Changed elsewhere'));
    expect(screen.queryByText(/Changed on the server/)).toBeNull();
  });

  it('reads the server again on a config:changed that names its store', async () => {
    await mount();
    const emit = await connect();
    const before = gets;
    await emit({ type: 'config:changed', provider: 'demo', section: 'greeting', keys: ['text'], version: '2', requiresRestart: false, store: 'redis' });
    await waitFor(() => expect(gets).toBe(before + 1));
  });

  it('keeps unsaved edits and says the section changed, with Reload', async () => {
    await mount();
    const emit = await connect();
    type('Greeting text', 'Mine');
    const getsBefore = gets;
    await emit({ type: 'config:changed', provider: 'demo', section: 'greeting', keys: ['text'], version: '2', requiresRestart: false, user: 'bob' });
    const notice = await screen.findByText(/Changed on the server since you started editing/);
    expect(gets).toBe(getsBefore);
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Mine');

    config = () => {
      const p = providers();
      p[1].sections[0].entries[0].value = 'Theirs';
      return json({ providers: p });
    };
    fireEvent.click(within(notice.parentElement!).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Theirs'));
    expect(screen.queryByText(/Changed on the server/)).toBeNull();
  });

  it('a change of another section with edits elsewhere refreshes quietly and keeps the edits', async () => {
    await mount();
    const emit = await connect();
    type('Greeting text', 'Mine');
    const getsBefore = gets;
    await emit({ type: 'config:changed', provider: 'custom', section: 'custom', keys: ['theme'], version: '5', requiresRestart: false });
    await waitFor(() => expect(gets).toBe(getsBefore + 1));
    expect((screen.getByLabelText('Greeting text') as HTMLInputElement).value).toBe('Mine');
    expect(screen.queryByText(/Changed on the server/)).toBeNull();
  });
});

describe('ConfigTab custom editors', () => {
  it('renders a registered editor for the entry editor hint and saves what it reports', async () => {
    const seen: ConfigEditorProps[] = [];
    function CronEditor(props: ConfigEditorProps) {
      seen.push(props);
      return (
        <button type="button" onClick={() => props.onChange('*/5 * * * *')}>
          cron:{String(props.value)}
        </button>
      );
    }
    const off = registerConfigEditor('cron', CronEditor);
    try {
      await mount();
      expect(within(row('schedule')).getByRole('button', { name: 'cron:0 * * * *' })).toBeTruthy();
      expect(seen[0].entry.key).toBe('schedule');
      expect(seen[0].disabled).toBe(false);
      fireEvent.click(within(row('schedule')).getByRole('button', { name: /^cron:/ }));
      expect(within(row('schedule')).getByRole('button', { name: 'cron:*/5 * * * *' })).toBeTruthy();
      await confirmSave();
      expect(patches[0].body.changes).toEqual({ schedule: '*/5 * * * *' });
    } finally {
      off();
    }
  });

  it('falls back to the type input when no editor is registered for the hint', async () => {
    await mount();
    expect((screen.getByLabelText('Schedule') as HTMLInputElement).value).toBe('0 * * * *');
  });

  it('a failing section shows its error boundary and leaves the others working', async () => {
    const off = registerConfigEditor('cron', () => { throw new Error('editor crashed'); });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      config = () => {
        const p = providers();
        p[1].sections.push({ id: 'other', title: 'Other', description: '', mutable: true, version: '1', allowCustomKeys: false, entries: [entry({ key: 'name', label: 'Name', value: 'x' })] });
        return json({ providers: p });
      };
      render(<I18nProvider><MemoryRouter><ConfigTab /></MemoryRouter></I18nProvider>);
      expect(await screen.findByRole('heading', { name: 'Other' })).toBeTruthy();
      const failed = screen.getAllByRole('alert').find(a => a.textContent?.includes('editor crashed'))!;
      expect(failed.textContent).toContain('Greeting');
      expect(screen.queryByRole('heading', { name: 'Greeting' })).toBeNull();
      type('Name', 'y');
      expect(saveButton().textContent).toContain('Save (1)');
    } finally {
      quiet.mockRestore();
      off();
    }
  });
});

describe('ConfigTab storage', () => {
  const file: ConfigStoreDescription = { kind: 'file', title: 'JSON file', detail: 'qcli-demo-config.json', persistent: true };
  const database: ConfigStoreDescription = { kind: 'database', title: 'Database', detail: 'SQLite database qcli-demo.sqlite, table QcliConfig', persistent: true };
  const redis: ConfigStoreDescription = { kind: 'redis', title: 'Redis', detail: 'localhost:6379, key qcli:config', persistent: true };
  const memory: ConfigStoreDescription = { kind: 'memory', title: 'In memory', detail: '', persistent: false };
  const appsettings: ConfigStoreDescription = { kind: 'file', title: 'JSON file', detail: 'appsettings.json', persistent: true };
  const custom: ConfigStoreDescription = { kind: 'custom', title: 'Vault', detail: 'VaultConfigStore', persistent: true };

  /** The server's answer: `defaultStore`, or the single `store` of older servers with `legacy`. */
  const withStore = (store: ConfigStoreDescription, patchProviders?: (p: ConfigProvider[]) => void, legacy = false) => {
    config = () => {
      const p = providers();
      patchProviders?.(p);
      return json({ providers: p, ...(legacy ? { store } : { defaultStore: store }) });
    };
  };
  /** A writable provider with one section, saving to `store`. */
  const writable = (id: string, title: string, order: number, store?: ConfigStoreDescription): ConfigProvider => ({
    id, title, description: '', order, writable: true, ...(store ? { store } : {}),
    storage: { kind: 'store', description: 'Changes are saved to its config store', sources: [] },
    sections: [{ id: `${id}-main`, title: `${title} settings`, description: '', mutable: true, version: '1', allowCustomKeys: false, entries: [entry({ key: `${id}.key`, value: 'v' })] }],
  });
  const banner = () => document.querySelector('[data-store-kind], [data-store-summary]')?.closest('[role]') as HTMLElement | null ?? null;
  const defaultLine = () => document.querySelector('[data-default-store]') as HTMLElement | null;
  const summary = () => document.querySelector('[data-store-summary]') as HTMLElement | null;
  const providerStore = () => document.querySelector('[data-provider-store]') as HTMLElement | null;
  const navButton = (name: RegExp) => within(screen.getByRole('navigation')).getByRole('button', { name });
  const badge = (name: RegExp) => navButton(name).querySelector('[data-store-badge]') as HTMLElement | null;
  const open = async (name: RegExp, heading: string) => {
    fireEvent.click(navButton(name));
    await screen.findByRole('heading', { name: heading });
  };

  it('names the default store under the header, without a warning', async () => {
    withStore(file);
    await mount();
    expect(defaultLine()!.textContent).toBe('Default store:JSON fileqcli-demo-config.json');
    expect(banner()!.getAttribute('role')).toBe('note');
    expect(banner()!.dataset.storeKind).toBe('file');
    expect(screen.queryByText(/changes are lost/)).toBeNull();
  });

  it('warns that changes are lost on restart when the default store is in memory', async () => {
    withStore(memory);
    await mount();
    expect(banner()!.getAttribute('role')).toBe('alert');
    expect(within(defaultLine()!).getByText('Memory')).toBeTruthy();
    expect(within(defaultLine()!).getByText('Not persistent: changes are lost when the server restarts.')).toBeTruthy();
  });

  it('sums up the stores in use, each kind once, in provider order', async () => {
    withStore(file, p => {
      p[1].store = database; // demo, order 0
      p[2].store = redis; // custom, order 2
      p.push(writable('jobs', 'Jobs', 3, database), writable('mail', 'Mail', 4), writable('cache', 'Cache', 5, redis));
    });
    await mount();
    const items = [...summary()!.querySelectorAll('[data-store-summary-item]')] as HTMLElement[];
    expect(items.map(i => i.textContent)).toEqual(['Database', 'Redis', 'JSON file']);
    expect(items.map(i => i.dataset.storeSummaryItem)).toEqual(['database', 'redis', 'file']);
    expect(summary()!.textContent).toBe('Stores:Database·Redis·JSON file');
    expect(within(summary()!).getByRole('list', { name: 'Stores:' })).toBeTruthy();
  });

  it('shows the store of a provider in each kind: its icon in the list and where it saves on its view', async () => {
    const cases: [ConfigStoreDescription, string, string][] = [
      [memory, 'memory', 'Memory'],
      [file, 'file', 'JSON file'],
      [appsettings, 'appsettings', 'appsettings'],
      [database, 'database', 'Database'],
      [redis, 'redis', 'Redis'],
      [custom, 'custom', 'Vault'],
    ];
    withStore(file, p => {
      p.splice(1, 2);
      cases.forEach(([store, variant], i) => p.push(writable(variant, `P-${variant}`, 10 + i, store)));
    });
    await mount('/system/config', 'Runtime');
    for (const [store, variant, label] of cases) {
      const b = badge(new RegExp(`^P-${variant}`))!;
      expect(b.dataset.storeBadge).toBe(variant);
      expect(b.querySelector(`[data-store-icon="${variant}"]`)).toBeTruthy();
      expect(b.textContent).toBe(`(${label})`);
      await open(new RegExp(`^P-${variant}`), `P-${variant} settings`);
      const line = providerStore()!;
      expect(line.dataset.providerStore).toBe(store.kind);
      expect(line.textContent).toBe(`Saved to:${label}${store.detail ? `(${store.detail})` : ''}${store.persistent ? '' : 'Not persistent: changes are lost when the server restarts.'}`);
      expect(line.querySelector(`[data-store-icon="${variant}"]`)).toBeTruthy();
      // its own store says where it saves: no "Reads from: Config store"
      expect(document.querySelector('[data-provider-storage]')).toBeNull();
    }
  });

  it('reads "Saved to: Database (SQLite …)" for a provider with a database store', async () => {
    withStore(file, p => { p[1].store = database; });
    await mount();
    expect(providerStore()!.textContent).toBe('Saved to:Database(SQLite database qcli-demo.sqlite, table QcliConfig)');
    expect(providerStore()!.getAttribute('role')).toBeNull();
  });

  it('warns on a provider whose own store is not persistent, while the default store is', async () => {
    withStore(file, p => { p[1].store = memory; });
    await mount();
    expect(banner()!.getAttribute('role')).toBe('note');
    expect(providerStore()!.getAttribute('role')).toBe('alert');
    expect(within(providerStore()!).getByText('Not persistent: changes are lost when the server restarts.')).toBeTruthy();
    expect(badge(/^Demo app/)!.className).toMatch(/text-warning/);
    expect(badge(/^Demo app/)!.title).toMatch(/In memory\nNot persistent/);
    const item = summary()!.querySelector('[data-store-summary-item="memory"]') as HTMLElement;
    expect(item.className).toMatch(/text-warning/);
  });

  it('keeps "Reads from" for read-only providers, with no store badge or saved-to line', async () => {
    withStore(file, p => {
      p[0].storage = { kind: 'runtime', description: 'Read from the running server process', sources: ['Process'] };
    });
    await mount();
    expect(badge(/^Server/)).toBeNull();
    await open(/^Server/, 'Runtime');
    expect(providerStore()).toBeNull();
    const storage = document.querySelector('[data-provider-storage]') as HTMLElement;
    expect(within(storage).getByText('Reads from:')).toBeTruthy();
    expect(within(storage).getByText('Running server')).toBeTruthy();
    expect(within(storage).getByText('Read from the running server process')).toBeTruthy();
    expect(within(storage).getByText('(Process)')).toBeTruthy();
  });

  it('reads the single store of an older server as the default store of every writable provider', async () => {
    withStore(database, p => { p[1].storage = { kind: 'store', description: 'Changes are saved to the config store', sources: [] }; }, true);
    await mount();
    expect(within(defaultLine()!).getByText('Database')).toBeTruthy();
    expect(providerStore()!.textContent).toBe('Saved to:Database(SQLite database qcli-demo.sqlite, table QcliConfig)');
    expect(badge(/^Demo app/)!.dataset.storeBadge).toBe('database');
    expect(badge(/^Custom/)!.dataset.storeBadge).toBe('database');
    expect(badge(/^Server/)).toBeNull();
    expect(summary()!.textContent).toBe('Stores:Database');
  });

  it('gives every store its title and detail as a tooltip', async () => {
    withStore(file, p => {
      p[1].store = database;
      p[2].store = redis;
    });
    await mount();
    expect(badge(/^Demo app/)!.title).toBe('Database: SQLite database qcli-demo.sqlite, table QcliConfig');
    expect(badge(/^Custom/)!.title).toBe('Redis: localhost:6379, key qcli:config');
    const item = (variant: string) => summary()!.querySelector(`[data-store-summary-item="${variant}"]`) as HTMLElement;
    expect(item('database').title).toBe('Database: SQLite database qcli-demo.sqlite, table QcliConfig');
    expect(item('redis').title).toBe('Redis: localhost:6379, key qcli:config');
    expect(summary()!.title).toBe('Each provider saves to its own store');
    expect((providerStore()!.querySelector('[title]') as HTMLElement).title).toBe('Database: SQLite database qcli-demo.sqlite, table QcliConfig');
  });

  it('shows no store line for an older server that does not send one', async () => {
    await mount();
    expect(banner()).toBeNull();
    expect(screen.queryByText('Default store:')).toBeNull();
    expect(providerStore()).toBeNull();
    expect(document.querySelector('[data-store-badge]')).toBeNull();
    expect(document.querySelector('[data-provider-storage]')).toBeNull();
  });

  it('lists the sources of a host configuration provider in order', async () => {
    const sources = ['appsettings.json', 'appsettings.Development.json', 'Environment variables', 'User secrets', 'Command line'];
    withStore({ kind: 'file', title: 'JSON file', detail: 'c.json', persistent: true }, p => {
      p[1].storage = { kind: 'configuration', description: 'The host configuration', sources };
    });
    await mount();
    const storage = document.querySelector('[data-provider-storage]') as HTMLElement;
    expect(within(storage).getByText('Host configuration')).toBeTruthy();
    const list = within(storage).getByRole('list', { name: 'Sources (later ones override earlier ones)' });
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual(sources);
  });

  it('labels every source badge with a tooltip', async () => {
    withStore({ kind: 'file', title: 'JSON file', detail: 'c.json', persistent: true }, p => {
      p[1].sections[0].entries.push(
        entry({ key: 'fromDb', value: 'x', source: 'database' }),
        entry({ key: 'fromRuntime', value: 'y', source: 'runtime' }),
      );
    });
    await mount();
    const badge = (key: string) => row(key).querySelector('[data-source]') as HTMLElement;
    const expected: Record<string, [string, RegExp]> = {
      text: ['Default', /built-in default/],
      locked: ['File', /configuration file/],
      port: ['Environment variable', /environment variable/],
      fromDb: ['Database', /in the database/],
      fromRuntime: ['Set at runtime', /while the server runs/],
    };
    for (const [key, [label, hint]] of Object.entries(expected)) {
      expect(badge(key).textContent).toBe(label);
      expect(badge(key).title).toMatch(hint);
    }
  });

  it('calls file values appsettings / host configuration when the provider reads the host configuration', async () => {
    withStore({ kind: 'file', title: 'JSON file', detail: 'c.json', persistent: true }, p => {
      p[1].storage = { kind: 'configuration', description: 'The host configuration', sources: ['appsettings.json', 'Environment variables'] };
    });
    await mount();
    const badge = row('locked').querySelector('[data-source]') as HTMLElement;
    expect(badge.textContent).toBe('appsettings / host configuration');
    expect(badge.title).toMatch(/appsettings\.json/);
    expect((row('port').querySelector('[data-source]') as HTMLElement).textContent).toBe('Environment variable');
  });

  it('translates the store line and the badges', async () => {
    localStorage.setItem('qcli_admin_locale', 'ro');
    withStore({ kind: 'memory', title: 'In memory', detail: '', persistent: false });
    render(
      <I18nProvider>
        <MemoryRouter><ConfigTab /></MemoryRouter>
      </I18nProvider>,
    );
    await screen.findByRole('heading', { name: 'Greeting' });
    expect(within(defaultLine()!).getByText('Stocare implicită:')).toBeTruthy();
    expect(within(summary()!).getByText('Stocări:')).toBeTruthy();
    expect(within(providerStore()!).getByText('Se salvează în:')).toBeTruthy();
    expect(within(row('port')).getByText('Variabilă de mediu')).toBeTruthy();
  });
});

describe('ConfigTab: a link to one section (?section=)', () => {
  // jsdom has no scrollIntoView: each test brings its own
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  function withPlugins(): ConfigProvider[] {
    const section = (id: string, title: string) => ({
      id, title, description: '', mutable: true, version: '1', allowCustomKeys: false,
      entries: [entry({ key: 'refreshSeconds', label: 'Refresh every', type: 'number' as const, value: 30, default: 30 })],
    });
    return [...providers(), {
      id: 'dashboard-plugins', title: 'Dashboard plugins', description: '', order: 3, writable: true,
      sections: [section('jobs', 'Jobs board'), section('kanban', 'Kanban')],
    }];
  }

  it('opens the provider, scrolls to the section and outlines it', async () => {
    config = () => json({ providers: withPlugins() });
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this); });
    await mount('/system/config?provider=dashboard-plugins&section=kanban', 'Kanban');
    const kanban = screen.getByRole('region', { name: 'Kanban' });
    const jobs = screen.getByRole('region', { name: 'Jobs board' });
    expect(kanban.getAttribute('data-highlighted')).toBe('true');
    expect(kanban.getAttribute('aria-current')).toBe('location');
    expect(kanban.id).toBe('cfg-section-dashboard-plugins-kanban');
    expect(jobs.getAttribute('data-highlighted')).toBeNull();
    expect(jobs.getAttribute('aria-current')).toBeNull();
    expect(scrolled).toEqual([kanban]);
    expect(screen.getByRole('button', { name: /Dashboard plugins/ }).getAttribute('aria-current')).toBe('page');
  });

  it.each([
    ['an old server (dashboard-plugins) opened as console-plugins', 'dashboard-plugins', 'console-plugins'],
    ['a new server (console-plugins) opened as dashboard-plugins', 'console-plugins', 'dashboard-plugins'],
  ])('opens the Console plugins provider under either id: %s', async (_, serverId, linked) => {
    config = () => json({ providers: withPlugins().map(p => (p.id === 'dashboard-plugins' ? { ...p, id: serverId, title: 'Console plugins' } : p)) });
    Element.prototype.scrollIntoView = vi.fn();
    await mount(`/system/config?provider=${linked}&section=kanban`, 'Kanban');
    const kanban = screen.getByRole('region', { name: 'Kanban' });
    expect(kanban.getAttribute('data-highlighted')).toBe('true');
    expect(kanban.id).toBe(`cfg-section-${serverId}-kanban`);
    expect(screen.getByRole('button', { name: /Console plugins/ }).getAttribute('aria-current')).toBe('page');
  });

  it('says so when the provider has no such section', async () => {
    config = () => json({ providers: withPlugins() });
    Element.prototype.scrollIntoView = vi.fn();
    await mount('/system/config?provider=dashboard-plugins&section=gone', 'Kanban');
    expect(screen.getByRole('note').textContent).toBe('There is no section gone among these settings: it may have been removed.');
    expect(document.querySelector('[data-highlighted]')).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('drops the section when another provider is chosen', async () => {
    config = () => json({ providers: withPlugins() });
    Element.prototype.scrollIntoView = vi.fn();
    await mount('/system/config?provider=dashboard-plugins&section=kanban', 'Kanban');
    fireEvent.click(screen.getByRole('button', { name: /Demo app/ }));
    await screen.findByRole('heading', { name: 'Greeting' });
    fireEvent.click(screen.getByRole('button', { name: /Dashboard plugins/ }));
    await screen.findByRole('heading', { name: 'Kanban' });
    expect(document.querySelector('[data-highlighted]')).toBeNull();
  });

  it('outlines nothing while searching', async () => {
    config = () => json({ providers: withPlugins() });
    Element.prototype.scrollIntoView = vi.fn();
    await mount('/system/config?provider=dashboard-plugins&section=kanban', 'Kanban');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), { target: { value: 'refresh' } });
    await waitFor(() => expect(document.querySelector('[data-highlighted]')).toBeNull());
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('ConfigTab: where a value comes from (origin) and required settings', () => {
  beforeEach(() => {
    config = () => json({ providers: [{
      id: 'users-postgres', title: 'Users Postgres', description: '', order: 0, writable: true,
      sections: [{
        id: 'settings', title: 'Settings', description: '', mutable: true, version: '1', allowCustomKeys: false,
        entries: [
          entry({ key: 'schema', label: 'Schema', value: 'auth', default: 'auth', source: 'code', origin: 'code' }),
          entry({ key: 'prefix', label: 'Table prefix', value: 'qcli_', default: 'app_', source: 'file', origin: 'setting' }),
          entry({ key: 'timeout', label: 'Timeout', type: 'number', value: 30, default: 30, source: 'default', origin: 'default' }),
          entry({ key: 'connectionString', label: 'Connection string', type: 'secret', sensitive: true, isSet: false, required: true, origin: 'default' }),
          entry({ key: 'host', label: 'Host', value: 'db', default: null, source: 'file', origin: 'setting', required: true }),
        ],
      }],
    }] });
  });

  const origin = (key: string) => row(key).querySelector('[data-origin]') as HTMLElement | null;

  it('marks a value from code as the default, with no reset', async () => {
    await mount('/system/config', 'Settings');
    const badge = row('schema').querySelector('[data-source]') as HTMLElement;
    expect(badge.textContent).toBe('Set in code');
    expect(badge.getAttribute('title')).toBe("The server's code sets this value as its default: a saved value overrides it");
    expect(within(row('schema')).queryByRole('button', { name: 'Reset to default' })).toBeNull();
  });

  it('marks a saved value that overrides the default or code', async () => {
    await mount('/system/config', 'Settings');
    expect(origin('prefix')!.textContent).toBe('Saved');
    expect(origin('prefix')!.getAttribute('title')).toBe('A saved value: it overrides the default and any value from code');
    expect(within(row('prefix')).getByRole('button', { name: 'Reset to default' })).toBeTruthy();
    expect(origin('timeout')).toBeNull();
  });

  it('shows From code next to another store kind', async () => {
    config = () => json({ providers: [{
      id: 'p', title: 'P', description: '', order: 0, writable: true,
      sections: [{ id: 's', title: 'S', description: '', mutable: true, version: '1', allowCustomKeys: false,
        entries: [entry({ key: 'url', value: 'x', default: 'x', source: 'runtime', origin: 'code' })] }],
    }] });
    await mount('/system/config', 'S');
    expect(origin('url')!.textContent).toBe('From code');
  });

  it('marks required settings, warning when one has no value', async () => {
    await mount('/system/config', 'Settings');
    expect((row('connectionString').querySelector('[data-required]') as HTMLElement).textContent).toBe('Required: not set yet');
    expect(row('connectionString').querySelector('[data-required="missing"]')).toBeTruthy();
    expect((row('host').querySelector('[data-required]') as HTMLElement).textContent).toBe('Required');
    expect(row('schema').querySelector('[data-required]')).toBeNull();
  });
});

describe('ConfigTab leave guard', () => {
  function Where() {
    return <div data-testid="where">{useLocation().pathname}</div>;
  }
  async function mountWithLink() {
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/system/config']}>
          <WebSocketProvider><ConfigTab /></WebSocketProvider>
          <Link to="/elsewhere">go elsewhere</Link>
          <Where />
        </MemoryRouter>
      </I18nProvider>,
    );
    await screen.findByRole('heading', { name: 'Greeting' });
  }

  it('asks before leaving with unsaved edits, and leaves on confirmation', async () => {
    await mountWithLink();
    type('Greeting text', 'Hi');
    fireEvent.click(screen.getByText('go elsewhere'));
    expect(await screen.findByText('Leave without saving?')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/system/config');
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    expect(screen.getByTestId('where').textContent).toBe('/system/config');
    fireEvent.click(screen.getByText('go elsewhere'));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/elsewhere'));
  });

  it('leaves at once when nothing was edited', async () => {
    await mountWithLink();
    fireEvent.click(screen.getByText('go elsewhere'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/elsewhere'));
    expect(screen.queryByText('Leave without saving?')).toBeNull();
  });
});
