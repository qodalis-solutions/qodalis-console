// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import PluginDetailsPage from './PluginDetailsPage';
import { getPageContext } from '../extension/pageContextStore';
import { I18nProvider } from '../../i18n';
import { WebSocketProvider } from '../../context/WebSocketContext';
import { setToken } from '../../api/client';
import { FakeWebSocket } from '../../test/fakes';

const ext = vi.hoisted(() => ({
  hidden: false,
  canWrite: true,
  reload: vi.fn(),
}));

vi.mock('../../context/ExtensionsContext', () => {
  // Stable lists: the editor's module hooks re-run on every new array
  const base = [
    { id: 'weather', title: 'Weather map', titles: { de: 'Wetterkarte' }, icon: '🗺', entry: '/weather.js' },
    { id: 'users', title: 'Users', entry: '/users.js' },
    { id: 'jobs', title: 'Jobs', entry: '/jobs.js' },
  ];
  const hiddenList = base.map(e => (e.id === 'weather' ? { ...e, menu: false } : e));
  const states = new Map<string, unknown>();
  return {
    useExtensions: () => {
      const key = `${ext.hidden}:${ext.canWrite}`;
      if (!states.has(key)) {
        states.set(key, {
          extensions: ext.hidden ? hiddenList : base,
          loading: false,
          hasPermission: (p: string) => p !== 'config:write' || ext.canWrite,
          reload: ext.reload,
        });
      }
      return states.get(key);
    },
  };
});

const MODULES = [
  { id: 'weather', name: 'Weather', version: '1.2.0', description: 'Weather commands', author: 'Nicolae Lupei', icon: '🌤', enabled: true, processorCount: 2, processors: ['weather', 'forecast'] },
  { id: 'demo', name: 'Demo', version: '1.0.0', description: '', enabled: true, processorCount: 1, processors: ['echo'] },
  { id: 'core', name: 'core', version: '1.0.0', description: '', enabled: true, processorCount: 0, processors: [] },
];

const PACKAGES = [
  { id: '@qodalis/server-node', name: 'Core', version: '1.0.0-beta.31', description: 'The server', icon: '🖥️' },
  { id: '@qodalis/server-plugin-weather', name: 'Weather', version: '1.0.0-beta.31', description: 'Weather plugin package', icon: '🌤️' },
  { id: '@qodalis/server-plugin-users', name: 'Users', version: '1.0.0-beta.31', description: 'Users plugin' },
];

const COMMANDS = [
  {
    command: 'weather', description: 'Shows the weather', module: 'weather', requiredPermissions: ['weather:read'],
    processors: [{ command: 'current', description: '' }, { command: 'now', description: '', requiredPermissions: ['weather:live'] }],
  },
  // A server without command modules: matched by the module's processors
  { command: 'forecast', description: 'The forecast' },
  { command: 'echo', description: 'Echoes', module: 'demo' },
];

const entry = (key: string, value: unknown, more: Record<string, unknown> = {}) => ({
  key, label: key, description: '', type: 'string', value, default: null, source: 'default', mutable: true, requiresRestart: false, sensitive: false, ...more,
});
const section = (id: string, entries: unknown[] = [], version: string | null = '1') => ({
  id, title: id.toUpperCase(), description: '', mutable: true, version, allowCustomKeys: false, entries,
});
const CONFIG = {
  providers: [
    { id: 'weather', title: 'Weather', description: '', order: 1, writable: true, sections: [
      section('a', [entry('city', 'London', { label: 'City' })]), section('b', [entry('units', 'metric', { label: 'Units' })]),
    ] },
    { id: 'server', title: 'Server', description: '', order: 0, writable: true, sections: [section('a')] },
    { id: 'console', title: 'Qodalis Console', description: '', order: 85, writable: true, sections: [
      section('navigation', [entry('hiddenPages', [], { label: 'Pages hidden from the menu', type: 'string[]', default: [] })], 'v7'),
    ] },
  ],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;

function stubServer(override?: Handler) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const answer = override?.(url, init);
    if (answer) return answer;
    if (url.endsWith('/plugins/installed')) return json(PACKAGES);
    if (url.endsWith('/plugins')) return json(MODULES);
    if (url.split('?')[0].endsWith('/commands')) return json(COMMANDS);
    if (url.endsWith('/config')) return json(CONFIG);
    return json({ error: 'not found' }, 404);
  }));
  return calls;
}

beforeEach(() => {
  ext.hidden = false;
  ext.canWrite = true;
  ext.reload.mockClear();
  localStorage.clear();
  localStorage.setItem('qd_admin_locale', 'en');
  stubServer();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
}

function renderAt(path: string, withSocket = false) {
  const page = (
    <>
      <Routes>
        <Route path="/plugins/:id" element={<PluginDetailsPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Location />
    </>
  );
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        {withSocket ? <WebSocketProvider>{page}</WebSocketProvider> : page}
      </MemoryRouter>
    </I18nProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent;
const sectionOf = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('section') as HTMLElement;

describe('PluginDetailsPage page context', () => {
  it('publishes the plugin on screen for the assistant and clears it when the page closes', async () => {
    const view = renderAt('/plugins/weather');
    await screen.findByRole('heading', { name: 'Weather', level: 2 });
    await waitFor(() => expect(getPageContext()).toMatchObject({ plugin: 'plugins', kind: 'plugin', id: 'weather', title: 'Weather', data: { kind: 'module', version: '1.2.0', enabled: true } }));
    view.unmount();
    expect(getPageContext()).toBeUndefined();
  });
});

describe('PluginDetailsPage of a command module', () => {
  it('shows the header: icon, name, version, author, description and state', async () => {
    renderAt('/plugins/weather');
    const heading = await screen.findByRole('heading', { name: 'Weather', level: 2 });
    const card = heading.closest('div.rounded-xl') as HTMLElement;
    expect(within(card).getByText('v1.2.0')).toBeTruthy();
    expect(within(card).getByText('by Nicolae Lupei')).toBeTruthy();
    expect(within(card).getByText('Weather commands')).toBeTruthy();
    expect(within(card).getByText('Enabled')).toBeTruthy();
    expect(within(card).getByTestId('module-icon').textContent).toBe('🌤');
    expect(within(card).getByRole('switch', { name: 'Disable plugin' }).getAttribute('aria-checked')).toBe('true');
  });

  it("lists the module's commands with sub-commands and permissions, linking to the Commands page", async () => {
    renderAt('/plugins/weather');
    const table = await sectionOf('Commands');
    const weather = await within(table).findByRole('link', { name: /^weather$/ });
    expect(weather.getAttribute('href')).toBe('/commands?q=weather');
    expect(within(table).getByRole('link', { name: 'forecast' }).getAttribute('href')).toBe('/commands?q=forecast');
    expect(within(table).queryByText('echo')).toBeNull();
    expect(within(table).getByText('Shows the weather')).toBeTruthy();
    expect(within(table).getByText('current')).toBeTruthy();
    expect(within(table).getByText('now')).toBeTruthy();
    expect(within(table).getByText('Permissions')).toBeTruthy();
    expect(within(table).getByText('weather:read')).toBeTruthy();
    expect(within(table).getByText('weather:live')).toBeTruthy();

    fireEvent.click(weather);
    expect(location()).toBe('/commands?q=weather');
  });

  it('hides the permissions column when no command declares any', async () => {
    stubServer(url => (url.split('?')[0].endsWith('/commands') ? json([{ command: 'weather', description: '', module: 'weather' }]) : undefined));
    renderAt('/plugins/weather');
    await within(await sectionOf('Commands')).findByRole('link', { name: 'weather' });
    expect(screen.queryByText('Permissions')).toBeNull();
  });

  it('says so when the module registers no commands', async () => {
    renderAt('/plugins/core');
    expect(await screen.findByText('This module registers no commands.')).toBeTruthy();
  });

  it('links its dashboard pages, its configuration and the package that provides it', async () => {
    renderAt('/plugins/weather');
    const page = await screen.findByRole('link', { name: /Weather map/ });
    expect(page.getAttribute('href')).toBe('/x/weather');
    expect(screen.queryByRole('link', { name: 'Users' })).toBeNull();

    const configuration = await sectionOf('Configuration');
    expect(within(configuration).getByRole('link', { name: 'Open in Config' }).getAttribute('href')).toBe('/system/config?provider=weather');
    // The plugin's own settings, not the other providers'
    expect(await within(configuration).findByText('City')).toBeTruthy();
    expect(within(configuration).getByText('Units')).toBeTruthy();
    expect(within(configuration).queryByText('Pages hidden from the menu')).toBeNull();

    const pkg = within(await sectionOf('Package')).getByRole('link');
    expect(pkg.getAttribute('href')).toBe('/plugins/%40qodalis%2Fserver-plugin-weather');
    expect(pkg.textContent).toContain('@qodalis/server-plugin-weather');
  });

  it('leaves out the package, pages and configuration when none match', async () => {
    renderAt('/plugins/core');
    await screen.findByRole('heading', { name: 'core', level: 2 });
    await screen.findByText('This module registers no commands.');
    expect(screen.queryByRole('heading', { name: 'Package' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Console pages' })).toBeNull();
    // Settings could be read, none are this module's: said quietly
    const settings = await screen.findByRole('heading', { name: 'Configuration' });
    expect(settings.closest('section')?.textContent).toContain('No settings.');
    expect(screen.queryByRole('link', { name: /Weather/ })).toBeNull();
  });

  it('says nothing about settings when they cannot be read', async () => {
    stubServer(url => (url.endsWith('/config') ? json({ error: 'forbidden' }, 403) : undefined));
    renderAt('/plugins/core');
    await screen.findByText('This module registers no commands.');
    await waitFor(() => expect(screen.queryByTestId('no-settings')).toBeNull());
    expect(screen.queryByRole('heading', { name: 'Configuration' })).toBeNull();
  });

  it('has a breadcrumb back to the plugins', async () => {
    renderAt('/plugins/weather');
    const nav = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    const back = within(nav).getByRole('link', { name: 'Plugins' });
    fireEvent.click(back);
    expect(location()).toBe('/plugins');
  });
});

describe('PluginDetailsPage of an installed package', () => {
  it('shows the package and links the modules it provides', async () => {
    renderAt('/plugins/%40qodalis%2Fserver-plugin-weather');
    const heading = await screen.findByRole('heading', { name: 'Weather', level: 2 });
    const card = heading.closest('div.rounded-xl') as HTMLElement;
    expect(within(card).getByText('@qodalis/server-plugin-weather')).toBeTruthy();
    expect(within(card).getByText('Weather plugin package')).toBeTruthy();
    expect(within(card).queryByRole('switch')).toBeNull();
    expect(screen.getByText('Installed package')).toBeTruthy();

    const modules = within(await sectionOf('Command modules')).getAllByRole('link');
    expect(modules.map(l => l.getAttribute('href'))).toEqual(['/plugins/weather']);
    expect(modules[0].textContent).toContain('2 processors');

    expect(screen.getByRole('link', { name: /Weather map/ }).getAttribute('href')).toBe('/x/weather');
    expect((await within(await sectionOf('Configuration')).findByRole('link')).getAttribute('href')).toBe('/system/config?provider=weather');

    fireEvent.click(modules[0]);
    expect(location()).toBe('/plugins/weather');
    expect(await screen.findByText('by Nicolae Lupei')).toBeTruthy();
  });

  it('shows the pages of a package without command modules, and no modules section', async () => {
    renderAt('/plugins/%40qodalis%2Fserver-plugin-users');
    await screen.findByRole('heading', { name: 'Users', level: 2 });
    expect(screen.getByRole('link', { name: 'Users' }).getAttribute('href')).toBe('/x/users');
    expect(screen.queryByRole('heading', { name: 'Command modules' })).toBeNull();
  });
});

describe('PluginDetailsPage loading, errors and not found', () => {
  it('shows a skeleton until the plugins arrive', async () => {
    const answers: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => new Promise<Response>(resolve => {
      const url = String(input);
      answers.push(() => resolve(url.endsWith('/plugins/installed') ? json(PACKAGES) : url.endsWith('/plugins') ? json(MODULES)
        : url.split('?')[0].endsWith('/commands') ? json(COMMANDS) : json(CONFIG)));
    })));
    renderAt('/plugins/weather');
    expect(screen.getByRole('status').textContent).toContain('Loading plugin…');
    expect(screen.queryByRole('heading', { name: 'Weather', level: 2 })).toBeNull();

    answers.forEach(answer => answer());
    expect(await screen.findByRole('heading', { name: 'Weather', level: 2 })).toBeTruthy();
  });

  it('shows a failure with Retry, and Retry loads the plugin', async () => {
    let fail = true;
    stubServer(url => (fail && url.endsWith('/plugins') ? json({ error: 'modules unavailable' }, 500) : undefined));
    renderAt('/plugins/weather');

    expect((await screen.findByRole('alert')).textContent).toContain('modules unavailable');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Weather', level: 2 })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says "Plugin not found" for an unknown id, with a way back', async () => {
    renderAt('/plugins/nope');
    expect(await screen.findByText('Plugin not found')).toBeTruthy();
    expect(screen.getByText('No command module or installed package has the id nope.')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Back to plugins' }));
    expect(location()).toBe('/plugins');
  });

  it('shows the commands failure in their section only', async () => {
    stubServer(url => (url.split('?')[0].endsWith('/commands') ? json({ error: 'commands unavailable' }, 500) : undefined));
    renderAt('/plugins/weather');
    expect((await within(await sectionOf('Commands')).findByRole('alert')).textContent).toContain('commands unavailable');
    expect(screen.getByRole('heading', { name: 'Weather', level: 2 })).toBeTruthy();
  });
});

describe('PluginDetailsPage toggle', () => {
  it('disables the module and shows its new state', async () => {
    let enabled = true;
    const calls = stubServer(url => {
      if (url.endsWith('/toggle')) { enabled = !enabled; return json({ id: 'weather', enabled }); }
      if (url.endsWith('/plugins')) return json(MODULES.map(m => (m.id === 'weather' ? { ...m, enabled } : m)));
      return undefined;
    });
    renderAt('/plugins/weather');
    fireEvent.click(await screen.findByRole('switch', { name: 'Disable plugin' }));

    const toggle = await screen.findByRole('switch', { name: 'Enable plugin' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Disabled')).toBeTruthy();
    expect(calls).toContain('POST /api/v1/qd/plugins/weather/toggle');
    expect(location()).toBe('/plugins/weather');
  });

  it('reports a toggle the server refuses', async () => {
    stubServer(url => (url.endsWith('/toggle') ? json({ error: 'core modules cannot be disabled' }, 400) : undefined));
    renderAt('/plugins/weather');
    fireEvent.click(await screen.findByRole('switch', { name: 'Disable plugin' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not change Weather: core modules cannot be disabled');
    expect((screen.getByRole('switch', { name: 'Disable plugin' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('PluginDetailsPage long lists', () => {
  const SUBS = ['current', 'now', 'today', 'tomorrow', 'week', 'month'];
  const PERMS = ['weather:read', 'weather:live', 'weather:alerts', 'weather:history', 'weather:admin'];

  it("shows three sub-commands and permissions per command, the others in a dialog", async () => {
    stubServer(url => url.split('?')[0].endsWith('/commands')
      ? json([{ command: 'weather', description: 'Shows the weather', module: 'weather', requiredPermissions: PERMS, processors: SUBS.map(command => ({ command, description: '' })) }])
      : undefined);
    renderAt('/plugins/weather');
    const table = await sectionOf('Commands');
    const row = (await within(table).findByText('Shows the weather')).closest('tr')!;

    const subs = within(row).getByRole('list', { name: 'Sub-commands' });
    expect(within(subs).getAllByRole('listitem').map(li => li.textContent)).toEqual(['current', 'now', 'today', '+3 more']);
    fireEvent.click(within(subs).getByRole('button', { name: '+3 more' }));
    let dialog = screen.getByRole('dialog', { name: 'Sub-commands of weather' });
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual(SUBS);
    fireEvent.keyDown(document, { key: 'Escape' });

    const perms = within(row).getByRole('list', { name: 'Permissions' });
    fireEvent.click(within(perms).getByRole('button', { name: '+2 more' }));
    dialog = screen.getByRole('dialog', { name: 'Permissions of weather' });
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent)).toEqual(PERMS);
  });
});

describe('PluginDetailsPage settings', () => {
  it('saves a section of the plugin from its page', async () => {
    const calls = stubServer((url, init) => (
      url.endsWith('/config/weather/a') && init?.method === 'PATCH' ? json({ requiresRestart: false }) : undefined
    ));
    renderAt('/plugins/weather');
    const input = await screen.findByDisplayValue('London');
    fireEvent.change(input, { target: { value: 'Paris' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save (1)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toContain('PATCH /api/v1/qd/config/weather/a'));
  });

  it('asks before leaving with unsaved edits, and leaves on confirmation', async () => {
    renderAt('/plugins/weather');
    fireEvent.change(await screen.findByDisplayValue('London'), { target: { value: 'Paris' } });
    fireEvent.click(screen.getByRole('link', { name: 'Open in Config' }));
    expect(await screen.findByText('Leave without saving?')).toBeTruthy();
    expect(location()).toBe('/plugins/weather');

    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    expect(screen.queryByText('Leave without saving?')).toBeNull();
    expect(location()).toBe('/plugins/weather');

    fireEvent.click(screen.getByRole('link', { name: 'Open in Config' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(location()).toBe('/system/config?provider=weather'));
  });

  it('leaves at once when nothing was edited', async () => {
    renderAt('/plugins/weather');
    await screen.findByDisplayValue('London');
    fireEvent.click(screen.getByRole('link', { name: 'Open in Config' }));
    await waitFor(() => expect(location()).toBe('/system/config?provider=weather'));
  });
});

describe('PluginDetailsPage menu switch', () => {
  const switchName = 'Show in the left menu: Weather map';

  it('hides the page from the menu through the console provider, with the section version', async () => {
    const bodies: unknown[] = [];
    stubServer((url, init) => {
      if (url.endsWith('/config/console/navigation') && init?.method === 'PATCH') {
        bodies.push(JSON.parse(String(init.body)));
        return json({ requiresRestart: false });
      }
      return undefined;
    });
    renderAt('/plugins/weather');
    const toggle = await screen.findByRole('switch', { name: switchName });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect((await screen.findByRole('status')).textContent).toContain('Weather map is hidden from the left menu.');
    expect(bodies).toEqual([{ changes: { hiddenPages: ['weather'] }, version: 'v7' }]);
    expect(ext.reload).toHaveBeenCalled();
  });

  it('shows a page that is hidden, taking it out of hiddenPages', async () => {
    ext.hidden = true;
    const bodies: unknown[] = [];
    stubServer((url, init) => {
      if (url.endsWith('/config')) {
        return json({ providers: CONFIG.providers.map(p => (p.id === 'console'
          ? { ...p, sections: [section('navigation', [entry('hiddenPages', ['weather', 'jobs'], { type: 'string[]' })], 'v8')] }
          : p)) });
      }
      if (url.endsWith('/config/console/navigation') && init?.method === 'PATCH') {
        bodies.push(JSON.parse(String(init.body)));
        return json({ requiresRestart: false });
      }
      return undefined;
    });
    renderAt('/plugins/weather');
    const toggle = await screen.findByRole('switch', { name: switchName });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect((await screen.findByRole('status')).textContent).toContain('Weather map is shown in the left menu.');
    expect(bodies).toEqual([{ changes: { hiddenPages: ['jobs'] }, version: 'v8' }]);
  });

  it("shows the server's error when the change is refused", async () => {
    stubServer((url, init) => (url.endsWith('/config/console/navigation') && init?.method === 'PATCH' ? json({ error: 'too many pages' }, 500) : undefined));
    renderAt('/plugins/weather');
    fireEvent.click(await screen.findByRole('switch', { name: switchName }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not change the menu: too many pages');
  });

  it('is disabled, with the reason, without config:write', async () => {
    ext.canWrite = false;
    renderAt('/plugins/weather');
    const toggle = await screen.findByRole('switch', { name: switchName }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.title).toBe('Needs the config:write permission');
  });

  it('is not there on a server without the console provider', async () => {
    stubServer(url => (url.endsWith('/config') ? json({ providers: CONFIG.providers.filter(p => p.id !== 'console') }) : undefined));
    renderAt('/plugins/weather');
    await screen.findByRole('link', { name: /Weather map/ });
    await screen.findByDisplayValue('London');
    expect(screen.queryByRole('switch', { name: switchName })).toBeNull();
  });
});

describe('PluginDetailsPage: the settings of a plugin added in code', () => {
  it('links the provider the package declares (settings), whatever its name', async () => {
    stubServer(url => {
      if (url.endsWith('/plugins/installed')) {
        return json([...PACKAGES, { id: '@acme/server-plugin-tickets', name: 'Tickets', version: '1.0.0', source: 'code', settings: 'helpdesk' }]);
      }
      if (url.endsWith('/config')) {
        return json({ providers: [...CONFIG.providers, { id: 'helpdesk', title: 'Helpdesk', description: '', order: 2, writable: true, sections: [section('settings', [entry('queue', 'support', { label: 'Queue' })])] }] });
      }
      return undefined;
    });
    renderAt('/plugins/%40acme%2Fserver-plugin-tickets');
    expect(await screen.findByText('Queue')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in Config' }).getAttribute('href')).toBe('/system/config?provider=helpdesk');
    expect(screen.queryByTestId('no-settings')).toBeNull();
  });
});

describe('PluginDetailsPage dependencies', () => {
  const STORE = {
    id: '@acme/server-plugin-store', name: 'Store', version: '1.2.0', source: 'marketplace', pluginId: 'store',
    status: 'needs-dependencies',
    requires: { contacts: '>=1.2', users: 'before:*' }, optional: { search: '*' }, requiresCapability: ['messaging.email'],
    dependencies: [
      { kind: 'requires', id: 'contacts', range: '>=1.2', status: 'missing', message: 'contacts is not installed' },
      { kind: 'requires', id: 'users', range: '*', order: 'before', status: 'ok', version: '1.0.0-beta.35' },
      { kind: 'optional', id: 'search', range: '*', status: 'missing' },
      { kind: 'capability', id: 'messaging.email', status: 'ok', providedBy: ['users'] },
    ],
    dependents: ['site'],
  };
  const SITE = { id: '@acme/server-plugin-site', name: 'Site', version: '1.0.0', pluginId: 'site', requires: { store: '>=1.0' }, dependents: [] };
  const CONTACTS = {
    name: 'contacts', title: 'Contacts', description: '', publisher: { name: 'acme', verified: true }, platforms: {},
    platform: { package: '@acme/server-plugin-contacts', latest: '1.3.0', installed: null, compatible: true },
    autoInstall: true, allowed: true, updateAvailable: false,
  };

  function stubStore(extra?: Handler) {
    return stubServer((url, init) => {
      const answer = extra?.(url, init);
      if (answer) return answer;
      if (url.endsWith('/plugins/installed')) return json([...PACKAGES, STORE, SITE]);
      if (url.endsWith('/server/marketplace/plugins/contacts')) return json(CONTACTS);
      return undefined;
    });
  }

  it('lists requires, optional and capabilities with their status, linked to the plugins', async () => {
    stubStore();
    renderAt(`/plugins/${encodeURIComponent(STORE.id)}`);
    const deps = await screen.findByTestId('dependencies-section');
    const rows = within(deps).getAllByTestId('dependency-row');
    expect(rows.map(r => r.getAttribute('data-status'))).toEqual(['missing', 'ok', 'missing', 'ok']);
    expect(within(rows[0]).getByText('Missing')).toBeTruthy();
    expect(within(rows[0]).getByText('contacts is not installed')).toBeTruthy();
    // Not installed: the marketplace searching it; installed: its page
    expect(within(rows[0]).getByRole('link', { name: 'contacts' }).getAttribute('href')).toBe('/plugins?tab=marketplace&kind=server&q=contacts');
    expect(within(rows[1]).getByRole('link', { name: 'users' }).getAttribute('href')).toBe(`/plugins/${encodeURIComponent('@qodalis/server-plugin-users')}`);
    expect(within(rows[1]).getByText('loads before it')).toBeTruthy();
    expect(within(rows[1]).getByText('Found 1.0.0-beta.35')).toBeTruthy();
    expect(within(rows[2]).getByText('Optional')).toBeTruthy();
    // Optional and absent: neutral, not a problem
    expect(within(rows[2]).getByTestId('dependency-status').textContent).toBe('Not installed');
    expect(within(rows[2]).queryByText('Missing')).toBeNull();
    // The status stays beside the first line, also with a message line under it
    expect(rows[0].lastElementChild).toBe(within(rows[0]).getByTestId('dependency-status'));
    expect(within(rows[3]).getByText('messaging.email')).toBeTruthy();
    expect(within(rows[3]).getByText('Capability')).toBeTruthy();

    const requiredBy = screen.getByTestId('required-by-section');
    fireEvent.click(within(requiredBy).getByRole('link', { name: 'site' }));
    expect(location()).toBe(`/plugins/${encodeURIComponent(SITE.id)}`);
  });

  it('shows Needs other plugins with the problems and Install missing', async () => {
    const calls = stubStore();
    renderAt(`/plugins/${encodeURIComponent(STORE.id)}`);
    const heading = await screen.findByRole('heading', { name: 'Store', level: 2 });
    expect(within(heading.closest('div.rounded-xl') as HTMLElement).getByText('Needs other plugins')).toBeTruthy();
    const notice = screen.getByTestId('needs-dependencies');
    expect(within(notice).getByText('contacts >=1.2 (missing)')).toBeTruthy();
    // The optional one does not hold it back
    expect(within(notice).queryByText(/search/)).toBeNull();
    fireEvent.click(await within(notice).findByRole('button', { name: 'Install the plugins Store needs' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Install Contacts on the server?')).toBeTruthy();
    expect(within(dialog).getByText('@acme/server-plugin-contacts@1.3.0')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls.some(c => c.startsWith('POST'))).toBe(false);
  });

  it('offers no Install missing when the marketplace does not have them', async () => {
    stubStore(url => (url.includes('/server/marketplace/plugins/') ? json({ error: 'not found' }, 404) : undefined));
    renderAt(`/plugins/${encodeURIComponent(STORE.id)}`);
    const notice = await screen.findByTestId('needs-dependencies');
    await waitFor(() => expect(within(notice).queryByText('Looking for them in the plugin store…')).toBeNull());
    expect(within(notice).queryByRole('button', { name: /Install/ })).toBeNull();
  });

  it('says a plugin needs nothing and nobody requires it on a server with dependencies', async () => {
    stubServer(url => (url.endsWith('/plugins/installed') ? json([{ ...PACKAGES[2], dependencies: [], dependents: [] }]) : undefined));
    renderAt(`/plugins/${encodeURIComponent(PACKAGES[2].id)}`);
    expect((await screen.findByTestId('dependencies-section')).textContent).toContain('It needs no other plugins.');
    expect(screen.getByTestId('required-by-section').textContent).toContain('No plugin requires it.');
    expect(screen.queryByTestId('needs-dependencies')).toBeNull();
  });

  it('shows them on the page reached by the module id too (the package by its pluginId)', async () => {
    stubServer(url => {
      if (url.endsWith('/plugins/installed')) return json([...PACKAGES, STORE, SITE]);
      if (url.endsWith('/plugins')) return json([...MODULES, { id: 'store', name: 'Store', version: '1.2.0', description: '', enabled: true, processorCount: 0, processors: [] }]);
      return undefined;
    });
    renderAt('/plugins/store');
    const deps = await screen.findByTestId('dependencies-section');
    expect(within(deps).getAllByTestId('dependency-row')).toHaveLength(4);
    expect(within(screen.getByTestId('required-by-section')).getByRole('link', { name: 'site' })).toBeTruthy();
  });

  it('shows no dependency sections for servers without them', async () => {
    renderAt(`/plugins/${encodeURIComponent(PACKAGES[1].id)}`);
    await screen.findByRole('heading', { name: 'Weather', level: 2 });
    expect(screen.queryByTestId('dependencies-section')).toBeNull();
    expect(screen.queryByTestId('required-by-section')).toBeNull();
  });
});

describe('PluginDetailsPage menu switch: conflicts, saving and live refresh', () => {
  const switchName = 'Show in the left menu: Weather map';
  const consoleWith = (hidden: string[], version: string) => ({
    ...CONFIG.providers[2],
    sections: [section('navigation', [entry('hiddenPages', hidden, { type: 'string[]' })], version)],
  });

  it('on a 409 reads the current list and version and retries once', async () => {
    const bodies: unknown[] = [];
    stubServer((url, init) => {
      if (url.endsWith('/config/console/navigation') && init?.method === 'PATCH') {
        bodies.push(JSON.parse(String(init.body)));
        return bodies.length === 1 ? json({ error: 'version conflict', version: 'v9' }, 409) : json({ requiresRestart: false });
      }
      if (url.endsWith('/config/console')) return json(consoleWith(['jobs'], 'v9'));
      return undefined;
    });
    renderAt('/plugins/weather');
    fireEvent.click(await screen.findByRole('switch', { name: switchName }));
    expect((await screen.findByRole('status')).textContent).toContain('Weather map is hidden from the left menu.');
    expect(bodies).toEqual([
      { changes: { hiddenPages: ['weather'] }, version: 'v7' },
      { changes: { hiddenPages: ['jobs', 'weather'] }, version: 'v9' },
    ]);
  });

  it('says the conflict in words when the retry conflicts too, not the raw error', async () => {
    stubServer((url, init) => {
      if (url.endsWith('/config/console/navigation') && init?.method === 'PATCH') return json({ error: 'version conflict', version: 'v9' }, 409);
      if (url.endsWith('/config/console')) return json(consoleWith([], 'v9'));
      return undefined;
    });
    renderAt('/plugins/weather');
    fireEvent.click(await screen.findByRole('switch', { name: switchName }));
    const alert = (await screen.findByRole('alert')).textContent ?? '';
    expect(alert).toContain('Someone saved this section first');
    expect(alert).not.toContain('version conflict');
  });

  it('disables the menu switches while a change is being saved', async () => {
    let finish!: (r: Response) => void;
    stubServer((url, init) => (url.endsWith('/config/console/navigation') && init?.method === 'PATCH'
      ? new Promise<Response>(resolve => { finish = resolve; }) as unknown as Response
      : undefined));
    renderAt('/plugins/weather');
    const toggles = async () => screen.findAllByRole('switch', { name: /^Show in the left menu/ }) as Promise<HTMLButtonElement[]>;
    expect((await toggles()).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole('switch', { name: switchName }));
    await waitFor(async () => expect((await toggles()).every(t => t.disabled)).toBe(true));
    finish(json({ requiresRestart: false }));
    await waitFor(async () => expect((await toggles()).every(t => !t.disabled)).toBe(true));
  });

  it('refreshes the settings on config:changed of the console provider', async () => {
    const bodies: unknown[] = [];
    let current = consoleWith([], 'v7');
    stubServer((url, init) => {
      if (url.endsWith('/config') && !init?.method) return json({ providers: [CONFIG.providers[0], CONFIG.providers[1], current] });
      if (url.endsWith('/config/console/navigation') && init?.method === 'PATCH') {
        bodies.push(JSON.parse(String(init.body)));
        return json({ requiresRestart: false });
      }
      return undefined;
    });
    FakeWebSocket.install();
    setToken('good-token');
    renderAt('/plugins/weather', true);
    const toggle = await screen.findByRole('switch', { name: switchName });
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
    const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    socket.open();

    current = consoleWith(['jobs'], 'v8');
    socket.emit({ type: 'config:changed', provider: 'console' });
    await new Promise(r => setTimeout(r, 50));
    fireEvent.click(toggle);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies).toEqual([{ changes: { hiddenPages: ['jobs', 'weather'] }, version: 'v8' }]);
  });
});

describe('PluginDetailsPage: failed refreshes keep what was loaded', () => {
  it('keeps the page and its editor, with an error notice, when the refetch fails', async () => {
    let failing = false;
    stubServer(url => {
      if (failing && (url.endsWith('/config') || url.endsWith('/plugins'))) return json({ error: 'boom' }, 500);
      return undefined;
    });
    renderAt('/plugins/weather');
    const input = await screen.findByDisplayValue('London');
    fireEvent.change(input, { target: { value: 'Paris' } });
    failing = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getAllByText(/boom/).length).toBeGreaterThan(0));
    expect((screen.getByDisplayValue('Paris') as HTMLInputElement).value).toBe('Paris');
    expect(screen.getByRole('heading', { name: 'Weather' })).toBeTruthy();
  });
});

describe('PluginDetailsPage commands pagination', () => {
  const own = (count: number) => Array.from({ length: count }, (_, i) => ({ command: `w${String(i).padStart(3, '0')}`, description: 'd', module: 'weather' }));
  /** A server that pages (every command over pages of 100) or, with `paged` false, answers the whole list. */
  const serve = (commands: unknown[], paged = true) => stubServer((url) => {
    const [path, query = ''] = url.split('?');
    if (!path.endsWith('/commands')) return undefined;
    const params = new URLSearchParams(query);
    if (!paged || !params.get('page')) return json(commands);
    const page = Number(params.get('page'));
    const size = Number(params.get('size'));
    return json({ items: commands.slice((page - 1) * size, page * size), total: commands.length });
  });
  const shown = () => screen.queryAllByRole('link', { name: /^w\d{3}$/ }).length;

  it('loads every command over pages of 100, then pages the module’s own in the URL', async () => {
    const calls = serve([...own(120), { command: 'echo', description: '', module: 'demo' }]);
    renderAt('/plugins/weather');
    await screen.findByRole('link', { name: 'w000' });
    expect(shown()).toBe(20);
    expect(calls.filter(c => c.includes('/commands?page=')).map(c => c.split('?')[1])).toEqual(['page=1&size=100', 'page=2&size=100']);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(location()).toBe('/plugins/weather?cmdpage=2'));
    expect(await screen.findByRole('link', { name: 'w020' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'w000' })).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(location()).toBe('/plugins/weather?cmdsize=50'));
    await waitFor(() => expect(shown()).toBe(50));
  });

  it('moves back when the page is past the end', async () => {
    serve(own(45));
    renderAt('/plugins/weather?cmdpage=9');
    await waitFor(() => expect(location()).toBe('/plugins/weather?cmdpage=3'));
    expect(await screen.findByRole('link', { name: 'w044' })).toBeTruthy();
    expect(shown()).toBe(5);
  });

  it('takes an old server’s plain list', async () => {
    serve(own(45), false);
    renderAt('/plugins/weather');
    await screen.findByRole('link', { name: 'w000' });
    expect(shown()).toBe(20);
    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeTruthy();
  });

  it('shows no pager when everything fits', async () => {
    serve(own(5));
    renderAt('/plugins/weather');
    await screen.findByRole('link', { name: 'w004' });
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});

describe('Setup of a plugin from the Plugin store', () => {
  const STORE = '/api/v1/qd/server/marketplace/installed';
  const installed = (setup?: string) => [{
    name: 'weather', package: '@qodalis/server-plugin-weather', version: '1.0.0-beta.31', title: 'Weather', status: 'loaded', loadedVersion: '1.0.0-beta.31', ...(setup ? { setup } : {}),
  }];
  const view = {
    name: 'weather', title: 'Weather', state: 'skipped', intro: 'Weather needs a region.', steps: [{ id: 'settings', keys: ['region'] }],
    entries: [{ key: 'region', label: 'Region', description: '', type: 'string', value: '', default: '', source: 'default', mutable: true, requiresRestart: false, sensitive: false }],
    missing: [], applied: false, preload: true, restartRequired: true,
  };
  const serveStore = (setup?: string) => stubServer(url => {
    const path = url.split('?')[0];
    if (path === STORE) return json(installed(setup));
    if (path === `${STORE}/weather/setup`) return json(view);
    return undefined;
  });

  it('shows "Setup not finished" and Continue setup for a skipped setup, and opens the wizard', async () => {
    serveStore('skipped');
    renderAt('/plugins/%40qodalis%2Fserver-plugin-weather');
    const note = await screen.findByTestId('setup-unfinished');
    expect(within(note).getByText('Setup not finished')).toBeTruthy();
    fireEvent.click(within(note).getByRole('button', { name: 'Continue the setup of Weather' }));
    expect(await screen.findByRole('dialog', { name: 'Set up Weather' })).toBeTruthy();
    expect(await screen.findByText('Weather needs a region.')).toBeTruthy();
  });

  it('shows nothing for a finished setup or a plugin without one', async () => {
    for (const setup of ['done', undefined]) {
      const calls = serveStore(setup);
      renderAt('/plugins/%40qodalis%2Fserver-plugin-weather');
      await screen.findByText('Weather plugin package');
      // The list of store plugins was read, and it asks for nothing
      await waitFor(() => expect(calls).toContain(`GET ${STORE}`));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(screen.queryByTestId('setup-unfinished')).toBeNull();
      cleanup();
    }
  });
});
