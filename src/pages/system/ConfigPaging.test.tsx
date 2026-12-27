// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import ConfigTab from './ConfigTab';
import { I18nProvider } from '../../i18n';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import type { ConfigEntry, ConfigProvider } from '../../types';

const entry = (key: string): ConfigEntry => ({
  key, label: key, description: '', type: 'string', value: key, default: null, source: 'default', mutable: true, requiresRestart: false, sensitive: false,
});
const provider = (count: number): ConfigProvider => ({
  id: 'big', title: 'Big', description: '', order: 0, writable: true,
  sections: [{
    id: 'main', title: 'Main settings', description: '', mutable: true, version: '1', allowCustomKeys: false,
    entries: Array.from({ length: count }, (_, i) => entry(`key${String(i).padStart(2, '0')}`)),
  }],
});

let count: number;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
  count = 45;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input) === '/api/v1/qcli/config' ? json({ providers: [provider(count)] }) : json({ error: 'not found' }, 404)));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Location() {
  const l = useLocation();
  return <div data-testid="location">{l.pathname + l.search}</div>;
}
const location = () => screen.getByTestId('location').textContent;
const rows = () => document.querySelectorAll('[data-config-key]').length;

async function mount(path = '/system/config?provider=big') {
  render(<I18nProvider><MemoryRouter initialEntries={[path]}><ConfigTab /><Location /></MemoryRouter></I18nProvider>);
  await screen.findByRole('heading', { name: 'Main settings' });
}

describe('ConfigTab section entries pagination', () => {
  it('shows 20 entries, goes to page 2 kept in the URL and starts again when the size changes', async () => {
    await mount();
    expect(rows()).toBe(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(location()).toBe('/system/config?provider=big&big.main.page=2'));
    expect(document.querySelector('[data-config-key="key20"]')).toBeTruthy();
    expect(document.querySelector('[data-config-key="key00"]')).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: /rows per page/i }));
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(location()).toBe('/system/config?provider=big&big.main.size=50'));
    await waitFor(() => expect(rows()).toBe(45));
  });

  it('starts again on the first page when the search changes', async () => {
    await mount('/system/config?provider=big&big.main.page=2');
    expect(document.querySelector('[data-config-key="key20"]')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search settings'), { target: { value: 'key3' } });
    await waitFor(() => expect(location()).toBe('/system/config?provider=big'));
    await waitFor(() => expect(rows()).toBe(10));
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('moves back when the page is past the end', async () => {
    await mount('/system/config?provider=big&big.main.page=9');
    await waitFor(() => expect(location()).toBe('/system/config?provider=big&big.main.page=3'));
    expect(rows()).toBe(5);
  });

  it('shows no pager when everything fits', async () => {
    count = 6;
    await mount();
    expect(rows()).toBe(6);
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });
});
