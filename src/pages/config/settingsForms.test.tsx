// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { chooseOption } from '@qodalis/console-kit/testing';
import ConfigEditor from './ConfigEditor';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import type { ConfigEntry, ConfigProvider } from '../../types';

let permissions = new Set<string>();
// One object for every render: a new one each time would re-run every effect that depends on it
const STATE = { extensions: [], loading: false, user: null, permissions: [], hasPermission: (p: string) => permissions.has(p), reload: () => {} };
vi.mock('../../context/ExtensionsContext', async importOriginal => ({
  ...(await importOriginal<typeof import('../../context/ExtensionsContext')>()),
  useExtensions: () => STATE,
}));

function entry(patch: Partial<ConfigEntry> & { key: string }): ConfigEntry {
  return {
    label: patch.key, description: '', type: 'string', value: null, default: null, source: 'default',
    mutable: true, requiresRestart: false, sensitive: false, ...patch,
  };
}

let entries: ConfigEntry[];
let patches: Array<{ changes: Record<string, unknown> }>;
let calls: string[];

const routes: Record<string, (url: string) => unknown> = {
  '/api/v1/qcli/connections/choices': () => [
    { name: 'main', type: 'postgres', kind: 'sql', isDefault: true },
    { name: 'reporting', type: 'postgres', kind: 'sql', isDefault: false },
  ],
  '/api/v1/qcli/connections/types': () => [{ id: 'postgres', title: 'PostgreSQL', kind: 'sql', fields: [] }],
  '/api/v1/qcli/config/choices/docker.hosts': () => [{ value: 'local', label: 'Local engine' }, { value: 'prod', label: 'Production', description: 'tcp://prod:2376' }],
  '/api/v1/qcli/secrets': () => ({ items: [{ name: 'db-password' }, { name: 'smtp' }], total: 2 }),
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  permissions = new Set();
  patches = [];
  calls = [];
  entries = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url === '/api/v1/qcli/config') {
      const provider: ConfigProvider = {
        id: 'demo', title: 'Demo', description: '', order: 0, writable: true,
        sections: [{ id: 'main', title: 'Main', description: '', mutable: true, version: '1', allowCustomKeys: false, entries }],
      };
      return json({ providers: [provider] });
    }
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { changes: Record<string, unknown> };
      patches.push(body);
      return json({ provider: 'demo', applied: Object.keys(body.changes), requiresRestart: false, version: '2' });
    }
    const route = routes[url.split('?')[0]];
    return route ? json(route(url)) : json({ error: 'not found' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount() {
  render(
    <I18nProvider>
      <MemoryRouter><ConfigEditor layout="embedded" providers={['demo']} /></MemoryRouter>
    </I18nProvider>,
  );
  await screen.findByRole('heading', { name: 'Main' });
  await act(async () => {});
}

const row = (key: string) => document.querySelector(`[data-config-key="${key}"]`) as HTMLElement;
const save = () => screen.getByRole('button', { name: /^Save/ }) as HTMLButtonElement;

async function saveAndConfirm() {
  fireEvent.click(save());
  const dialog = await screen.findByRole('dialog');
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
  await waitFor(() => expect(patches.length).toBeGreaterThan(0));
}

describe('connection entries', () => {
  it('shows the connection picker with the default first, and saves the chosen name', async () => {
    entries = [entry({ key: 'database', label: 'Database', type: 'connection', value: '', connection: { kind: 'sql', optional: true } })];
    await mount();
    expect(calls).toContain('/api/v1/qcli/connections/choices?kind=sql');
    const select = within(row('database')).getByRole('combobox', { name: 'Database' });
    expect(select.textContent).toContain('Default (main)');
    await chooseOption('Database', 'reporting');
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ database: 'reporting' });
  });

  it('words None as the setting declares it', async () => {
    entries = [entry({ key: 'database', label: 'Database', type: 'connection', value: '', connection: { kind: 'sql', optional: true, noneLabel: 'None (in memory)' } })];
    await mount();
    fireEvent.click(within(row('database')).getByRole('combobox', { name: 'Database' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent);
    expect(options.some(o => o?.startsWith('None (in memory)'))).toBe(true);
  });

  it('offers None only when the setting is optional', async () => {
    entries = [entry({ key: 'database', label: 'Database', type: 'connection', value: '', connection: { kind: 'sql' } })];
    await mount();
    fireEvent.click(within(row('database')).getByRole('combobox', { name: 'Database' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent);
    expect(options.some(o => o?.startsWith('None'))).toBe(false);
  });
});

describe('choice entries', () => {
  it('picks one value from what the server offers', async () => {
    entries = [entry({ key: 'host', label: 'Docker host', value: '', choices: { provider: 'docker.hosts' } })];
    await mount();
    expect(calls).toContain('/api/v1/qcli/config/choices/docker.hosts');
    await chooseOption('Docker host', 'Production');
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ host: 'prod' });
  });

  it('picks several values for a list', async () => {
    entries = [entry({ key: 'hosts', label: 'Docker hosts', type: 'string[]', value: ['local'], default: [], choices: { provider: 'docker.hosts' } })];
    await mount();
    await chooseOption('Docker hosts', 'Production');
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ hosts: ['local', 'prod'] });
  });
});

describe('conditional entries', () => {
  const conditional = () => [
    entry({ key: 'mode', label: 'Mode', type: 'enum', value: 'file', default: 'file', validation: { options: ['file', 'remote'] } }),
    entry({ key: 'token', label: 'Token', required: true, validation: { required: true, min: 3 }, visibleWhen: { key: 'mode', equals: 'remote' } }),
    entry({ key: 'level', label: 'Level', visibleWhen: { key: 'mode', in: ['remote', 'both'] } }),
    entry({ key: 'path', label: 'Path', value: '', visibleWhen: { key: 'token', notEmpty: true } }),
  ];

  it('hides and shows entries as the other value changes', async () => {
    entries = conditional();
    await mount();
    expect(row('token')).toBeNull();
    expect(row('level')).toBeNull();
    await chooseOption('Mode', 'remote');
    expect(row('token')).not.toBeNull();
    expect(row('level')).not.toBeNull();
    expect(row('path')).toBeNull();
    fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'abcd' } });
    expect(row('path')).not.toBeNull();
    await chooseOption('Mode', 'file');
    expect(row('token')).toBeNull();
  });

  it('does not require a hidden entry, and does not send its edits', async () => {
    entries = conditional();
    await mount();
    await chooseOption('Mode', 'remote');
    fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'x' } });
    // Too short: blocks Save while it is shown
    expect(save().disabled).toBe(true);
    await chooseOption('Mode', 'file');
    expect(save().disabled).toBe(true);
    // Back to the stored mode: nothing changed at all
    await chooseOption('Mode', 'remote');
    await chooseOption('Mode', 'file');
    expect(save().textContent).toBe('Save Changes');
  });

  it('keeps a hidden required entry out of the way of saving another one', async () => {
    entries = [...conditional(), entry({ key: 'name', label: 'Name', value: 'a' })];
    await mount();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'b' } });
    expect(save().disabled).toBe(false);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ name: 'b' });
  });
});

describe('conditional entries: startsWith and anyOf', () => {
  const docker = () => [
    entry({ key: 'endpoint', label: 'Endpoint', value: 'unix:///var/run/docker.sock' }),
    entry({ key: 'ca', label: 'CA file', required: true, validation: { required: true, min: 3 }, visibleWhen: { key: 'endpoint', startsWith: ['tcp://', 'https://'] } }),
    entry({ key: 'other', label: 'Other', visibleWhen: { anyOf: [{ key: 'endpoint', equals: 'x' }, { key: 'ca', notEmpty: true }] } }),
    entry({ key: 'never', label: 'Never', visibleWhen: { anyOf: [] } }),
  ];

  it('shows the field while the other value starts with a prefix, and anyOf follows', async () => {
    entries = docker();
    await mount();
    expect(row('ca')).toBeNull();
    expect(row('other')).toBeNull();
    expect(row('never')).toBeNull();
    fireEvent.change(screen.getByLabelText('Endpoint'), { target: { value: 'https://h:2376' } });
    expect(row('ca')).not.toBeNull();
    expect(row('other')).toBeNull();
    fireEvent.change(screen.getByLabelText('CA file'), { target: { value: '/ca.pem' } });
    expect(row('other')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Endpoint'), { target: { value: 'unix:///s' } });
    expect(row('ca')).toBeNull();
  });

  it('does not validate, require or send a hidden field', async () => {
    entries = docker();
    await mount();
    fireEvent.change(screen.getByLabelText('Endpoint'), { target: { value: 'tcp://h' } });
    // Shown and checked: too short blocks Save
    fireEvent.change(screen.getByLabelText('CA file'), { target: { value: 'x' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Endpoint'), { target: { value: 'npipe://h' } });
    expect(save().disabled).toBe(false);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ endpoint: 'npipe://h' });
  });

  it('a row field shows by a sibling of the same row', async () => {
    entries = [entry({
      key: 'hosts', label: 'Hosts', type: 'json', value: [{ url: 'http://h' }] as never, default: [] as never,
      items: { fields: [
        { key: 'url', label: 'Url', type: 'string' },
        { key: 'ca', label: 'CA', type: 'string', validation: { required: true }, visibleWhen: { key: 'url', startsWith: 'https://' } },
        { key: 'any', label: 'Any', type: 'string', visibleWhen: { anyOf: [{ key: 'url', equals: 'q' }, { key: 'url', startsWith: 'https://' }] } },
      ] },
    })];
    await mount();
    const rowEl = () => document.querySelector('[data-row="0"]') as HTMLElement;
    expect(within(rowEl()).queryByLabelText(/^CA/)).toBeNull();
    expect(within(rowEl()).queryByLabelText(/^Any/)).toBeNull();
    fireEvent.change(within(rowEl()).getByLabelText(/^Url/), { target: { value: 'https://h' } });
    expect(within(rowEl()).getByLabelText(/^CA/)).toBeTruthy();
    expect(within(rowEl()).getByLabelText(/^Any/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(within(rowEl()).getByLabelText(/^Url/), { target: { value: 'http://x' } });
    expect(save().disabled).toBe(false);
  });
});

describe('layout hints', () => {
  it('puts group headings, required first, and a collapsed Advanced', async () => {
    entries = [
      entry({ key: 'a', label: 'Alpha', group: 'Engine' }),
      entry({ key: 'b', label: 'Bravo', group: 'Engine', required: true, value: 'x' }),
      entry({ key: 'c', label: 'Charlie', group: 'TLS' }),
      entry({ key: 'd', label: 'Delta', advanced: true }),
    ];
    await mount();
    expect(screen.getByRole('heading', { name: 'Engine' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'TLS' })).toBeTruthy();
    const order = [...document.querySelectorAll('[data-config-key]')].map(e => e.getAttribute('data-config-key'));
    expect(order.slice(0, 3)).toEqual(['b', 'a', 'c']);
    expect(row('d')).toBeNull();
    const toggle = screen.getByRole('button', { name: /Advanced/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(row('d')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Advanced/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the unit after a number and the placeholder in an empty input', async () => {
    entries = [
      entry({ key: 'timeout', label: 'Timeout', type: 'number', value: 30, default: 30, unit: 'seconds' }),
      entry({ key: 'dir', label: 'Directory', value: '', placeholder: '/var/data/reports' }),
    ];
    await mount();
    expect(within(row('timeout')).getByText('seconds')).toBeTruthy();
    expect((screen.getByLabelText('Directory') as HTMLInputElement).placeholder).toBe('/var/data/reports');
  });

  it('a boolean setting is a switch that saves true and false', async () => {
    entries = [entry({ key: 'verbose', label: 'Verbose logging', type: 'boolean', value: false, default: false })];
    await mount();
    expect(screen.queryByRole('checkbox')).toBeNull();
    const sw = screen.getByRole('switch', { name: 'Verbose logging' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(save().disabled).toBe(false);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ verbose: true });
  });

  it('shows the raw key only behind "Show keys"', async () => {
    entries = [entry({ key: 'db.host', label: 'Database host', value: 'h' })];
    await mount();
    expect(screen.queryByText('db.host')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Show keys' }));
    expect(screen.getByText('db.host')).toBeTruthy();
  });

  it('an entry without hints renders as before (no group, no Advanced, no switch)', async () => {
    entries = [entry({ key: 'plain', value: 'x' })];
    await mount();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /Advanced/ })).toBeNull();
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
  });
});

describe('needs configuration', () => {
  it('lists the missing required settings and focuses one on click', async () => {
    entries = [
      entry({ key: 'host', label: 'Host', required: true, value: '' }),
      entry({ key: 'user', label: 'User name', required: true, value: '' }),
      entry({ key: 'port', label: 'Port', type: 'number', value: 1, required: true }),
    ];
    await mount();
    const band = screen.getByTestId('needs-configuration');
    expect(band.textContent).toContain('2 settings are needed before this plugin can start');
    fireEvent.click(within(band).getByRole('button', { name: 'User name' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('User name')));
    fireEvent.change(screen.getByLabelText('User name'), { target: { value: 'me' } });
    expect(screen.getByTestId('needs-configuration').textContent).toContain('1 setting is needed');
    fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'h' } });
    expect(screen.queryByTestId('needs-configuration')).toBeNull();
  });

  it('opens Advanced for a missing required setting inside it', async () => {
    entries = [entry({ key: 'host', label: 'Host', required: true, value: '', advanced: true })];
    await mount();
    expect(row('host')).not.toBeNull();
  });
});

describe('secret entries', () => {
  it('sends { secretRef } when a saved secret is used', async () => {
    permissions = new Set(['secrets:read']);
    entries = [entry({ key: 'apiKey', label: 'API key', type: 'secret', sensitive: true, isSet: false })];
    await mount();
    fireEvent.click(within(row('apiKey')).getByRole('button', { name: 'Use a saved secret' }));
    await act(async () => {});
    await chooseOption('API key', 'db-password');
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ apiKey: { secretRef: 'db-password' } });
  });

  it('offers no saved secrets without secrets:read, and shows the secret a setting points at', async () => {
    entries = [entry({ key: 'apiKey', label: 'API key', type: 'secret', sensitive: true, isSet: true, secretRef: 'smtp' })];
    await mount();
    expect(screen.queryByRole('button', { name: 'Use a saved secret' })).toBeNull();
    expect(screen.getByText('Uses the saved secret smtp')).toBeTruthy();
  });
});

describe('items entries', () => {
  const fields = [
    { key: 'name', label: 'Name', type: 'string' as const, validation: { required: true, pattern: '^[a-z]+$' } },
    { key: 'port', label: 'Port', type: 'number' as const, default: 80, validation: { min: 1, max: 65535 } },
    { key: 'tls', label: 'TLS', type: 'boolean' as const },
  ];
  const rowsEntry = (value: unknown, keyField?: string) => entry({
    key: 'hosts', label: 'Hosts', type: 'json', value: value as never, default: (keyField ? {} : []) as never,
    items: { fields: keyField ? fields.filter(f => f.key !== 'name') .concat([]) : fields, ...(keyField ? { keyField } : {}) },
  });
  const rowEls = () => [...document.querySelectorAll('[data-row]')] as HTMLElement[];

  it('adds, edits, reorders and removes rows, and emits the array', async () => {
    entries = [rowsEntry([{ name: 'alpha', port: 80 }])];
    await mount();
    expect(rowEls()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    expect(rowEls()).toHaveLength(2);
    // A new row starts with the fields' defaults: the empty required name blocks Save (once the cell was touched or typed in)
    fireEvent.change(within(rowEls()[1]).getByLabelText(/^Name/), { target: { value: 'beta' } });
    fireEvent.change(within(rowEls()[1]).getByLabelText(/^Port/), { target: { value: '8080' } });
    // A boolean cell of a row is a checkbox (a dense grid), not a switch
    expect(within(rowEls()[1]).queryByRole('switch')).toBeNull();
    expect((within(rowEls()[1]).getByRole('checkbox', { name: /^TLS/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(within(rowEls()[1]).getByRole('checkbox', { name: /^TLS/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Move row 2 up' }));
    expect((within(rowEls()[0]).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('beta');
    expect(save().disabled).toBe(false);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ hosts: [{ name: 'beta', port: 8080, tls: true }, { name: 'alpha', port: 80 }] });
  });

  it('removes a row', async () => {
    entries = [rowsEntry([{ name: 'alpha', port: 80 }, { name: 'beta', port: 81 }])];
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' }));
    expect(rowEls()).toHaveLength(1);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ hosts: [{ name: 'beta', port: 81 }] });
  });

  it('checks every field of every row while typing and keeps Save disabled while a row is invalid', async () => {
    entries = [rowsEntry([{ name: 'alpha', port: 80 }])];
    await mount();
    fireEvent.change(within(rowEls()[0]).getByLabelText(/^Port/), { target: { value: '70000' } });
    expect(within(rowEls()[0]).getByRole('alert').textContent).toContain('At most 65,535');
    expect(save().disabled).toBe(true);
    fireEvent.change(within(rowEls()[0]).getByLabelText(/^Port/), { target: { value: '9' } });
    fireEvent.change(within(rowEls()[0]).getByLabelText(/^Name/), { target: { value: 'NOPE' } });
    expect(within(rowEls()[0]).getByRole('alert').textContent).toContain('Must match');
    expect(save().disabled).toBe(true);
    fireEvent.change(within(rowEls()[0]).getByLabelText(/^Name/), { target: { value: '' } });
    expect(within(rowEls()[0]).getByRole('alert').textContent).toContain('Required');
    expect(save().disabled).toBe(true);
    fireEvent.change(within(rowEls()[0]).getByLabelText(/^Name/), { target: { value: 'ok' } });
    expect(save().disabled).toBe(false);
  });

  it('with a keyField the rows are an object keyed by it; a repeated key is refused', async () => {
    entries = [entry({
      key: 'hosts', label: 'Hosts', type: 'json', value: { alpha: { port: 80 } }, default: {},
      items: { keyField: 'name', fields: [{ key: 'name', label: 'Name', type: 'string', validation: { required: true } }, { key: 'port', label: 'Port', type: 'number', default: 80 }] },
    })];
    await mount();
    expect((within(rowEls()[0]).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('alpha');
    fireEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    fireEvent.change(within(rowEls()[1]).getByLabelText(/^Name/), { target: { value: 'alpha' } });
    expect(rowEls()).toHaveLength(2);
    expect(save().disabled).toBe(true);
    fireEvent.change(within(rowEls()[1]).getByLabelText(/^Name/), { target: { value: 'beta' } });
    expect(save().disabled).toBe(false);
    await saveAndConfirm();
    expect(patches[0].changes).toEqual({ hosts: { alpha: { port: 80 }, beta: { port: 80 } } });
  });
});
