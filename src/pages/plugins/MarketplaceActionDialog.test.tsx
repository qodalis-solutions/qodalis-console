// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import MarketplaceActionDialog from './MarketplaceActionDialog';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';

const STATE = { extensions: [], loading: false, user: null, permissions: [], hasPermission: () => false, reload: () => {} };
vi.mock('../../context/ExtensionsContext', async importOriginal => ({
  ...(await importOriginal<typeof import('../../context/ExtensionsContext')>()),
  useExtensions: () => STATE,
}));

const ENTRIES = [
  { key: 'mode', label: 'Mode', type: 'enum', default: 'local', group: 'Storage', validation: { options: ['local', 'remote'] } },
  { key: 'database', label: 'Database', type: 'connection', default: '', group: 'Storage', connection: { kind: 'sql' } },
  { key: 'token', label: 'Token', type: 'string', default: '', validation: { required: true, min: 3 }, visibleWhen: { key: 'mode', equals: 'remote' }, placeholder: 'abc' },
  { key: 'endpoint', label: 'Endpoint', type: 'string', default: 'unix:///s' },
  { key: 'ca', label: 'CA file', type: 'string', default: '', validation: { required: true, min: 3 }, visibleWhen: { key: 'endpoint', startsWith: ['tcp://', 'https://'] } },
  { key: 'either', label: 'Either', type: 'string', default: '', validation: { required: true }, visibleWhen: { anyOf: [{ key: 'mode', equals: 'remote' }, { key: 'endpoint', startsWith: 'tcp://' }] } },
  { key: 'host', label: 'Docker host', type: 'string', default: '', choices: { provider: 'docker.hosts' } },
  { key: 'limit', label: 'Limit', type: 'number', default: 5, unit: 'rows', advanced: true },
  { key: 'rows', label: 'Rows', type: 'json', default: [], items: { fields: [{ key: 'name', label: 'Name', type: 'string', validation: { required: true } }] } },
];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/marketplace/plugins/')) {
      return json({
        name: '@acme/console-module-demo', title: 'Demo', description: '', publisher: { name: 'acme' }, latest: '1.0.0', allowed: true, requires: null,
        readme: '', versions: [{ version: '1.0.0', files: [], config: { entries: ENTRIES } }], serverPackages: [],
      });
    }
    if (url.startsWith('/api/v1/qcli/connections/choices')) return json([{ name: 'main', type: 'postgres', kind: 'sql', isDefault: true }]);
    if (url.startsWith('/api/v1/qcli/connections/types')) return json([]);
    if (url.startsWith('/api/v1/qcli/config/choices/docker.hosts')) return json([{ value: 'prod', label: 'Production' }]);
    if (url.includes('/config')) return json({ values: {} });
    return json({ error: 'not found' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(onConfirm = vi.fn()) {
  render(
    <I18nProvider>
      <MarketplaceActionDialog action="install" target={{ name: '@acme/console-module-demo', title: 'Demo', publisher: 'acme' }} busy={false} serverErrors={{}} onCancel={() => {}} onConfirm={onConfirm} />
    </I18nProvider>,
  );
  await screen.findByRole('heading', { name: 'Storage' });
  await act(async () => {});
  return onConfirm;
}

describe('install dialog: the manifest\'s settings', () => {
  it('renders the same inputs as the Config page: group, connection picker, choices, rows, collapsed Advanced', async () => {
    await open();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Database' }).textContent).toContain('Default (main)');
    expect(dialog.getByRole('combobox', { name: 'Docker host' })).toBeTruthy();
    expect(dialog.getByRole('button', { name: '+ Add row' })).toBeTruthy();
    // Advanced is collapsed; the conditional setting is hidden
    expect(dialog.queryByLabelText('Limit')).toBeNull();
    expect(dialog.queryByLabelText('Token')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: /Advanced/ }));
    expect(dialog.getByLabelText('Limit')).toBeTruthy();
    expect(dialog.getByText('rows', { selector: 'span' })).toBeTruthy();
  });

  it('shows a conditional setting when its condition holds, and a hidden required one does not block Install', async () => {
    await open();
    const install = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Install' }) as HTMLButtonElement;
    await chooseOption('Mode', 'remote');
    const token = screen.getByLabelText('Token') as HTMLInputElement;
    expect(token.placeholder).toBe('abc');
    fireEvent.change(token, { target: { value: 'x' } });
    await waitFor(() => expect(install().disabled).toBe(true));
    await chooseOption('Mode', 'local');
    await waitFor(() => expect(install().disabled).toBe(false));
  });

  it('sends only what was changed, with the rows as JSON', async () => {
    const onConfirm = await open();
    await chooseOption('Docker host', 'Production');
    fireEvent.click(screen.getByRole('button', { name: '+ Add row' }));
    // An empty required cell blocks Install
    const install = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Install' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'a' } });
    await waitFor(() => expect(install().disabled).toBe(false));
    await act(async () => { fireEvent.click(install()); });
    expect(onConfirm).toHaveBeenCalledWith({ host: 'prod', rows: [{ name: 'a' }] }, undefined);
  });

  it('startsWith and anyOf show and hide settings, and a hidden required one does not block Install', async () => {
    await open();
    const dialog = within(screen.getByRole('dialog'));
    const install = () => dialog.getByRole('button', { name: 'Install' }) as HTMLButtonElement;
    expect(dialog.queryByLabelText('CA file')).toBeNull();
    expect(dialog.queryByLabelText('Either')).toBeNull();
    expect(install().disabled).toBe(false);
    fireEvent.change(dialog.getByLabelText('Endpoint'), { target: { value: 'https://h' } });
    expect(dialog.getByLabelText('CA file')).toBeTruthy();
    expect(dialog.queryByLabelText('Either')).toBeNull();
    fireEvent.change(dialog.getByLabelText('CA file'), { target: { value: 'x' } });
    await waitFor(() => expect(install().disabled).toBe(true));
    fireEvent.change(dialog.getByLabelText('Endpoint'), { target: { value: 'tcp://h' } });
    expect(dialog.getByLabelText('Either')).toBeTruthy();
    fireEvent.change(dialog.getByLabelText('Endpoint'), { target: { value: 'unix:///s' } });
    await waitFor(() => expect(install().disabled).toBe(false));
  });
});
