// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import PluginsPage from './PluginsPage';
import { I18nProvider } from '../../i18n';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const id = (prefix: string, i: number) => `${prefix}${String(i).padStart(2, '0')}`;

let modules: unknown[];
let packages: unknown[];
let codePlugins: unknown[];
let edges: unknown[];

const makeModules = (count: number) => Array.from({ length: count }, (_, i) => (
  { id: id('mod', i), name: id('Module ', i), version: '1.0.0', description: '', enabled: true, processorCount: 1, processors: ['c'] }));
const makePackages = (count: number) => Array.from({ length: count }, (_, i) => ({ id: id('@acme/pkg', i), name: id('Package ', i), version: '1.0.0' }));
const makeCode = (count: number) => Array.from({ length: count }, (_, i) => ({
  kind: 'server', name: id('code', i), package: id('@acme/code', i), title: id('Code ', i), current: '1.0.0', latest: '1.1.0', source: 'code',
  updateAvailable: true, canUpdate: false, reason: 'update in code', install: { node: `npm install code${i}` },
}));
const makeEdges = (count: number) => Array.from({ length: count }, (_, i) => (
  { from: id('a', i), to: id('b', i), kind: 'requires', range: '*', status: 'ok' }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  modules = makeModules(45);
  packages = makePackages(30);
  codePlugins = makeCode(25);
  edges = makeEdges(25);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const path = url.split('?')[0];
    if (/\/(console|dashboard|server)\/marketplace/.test(path)) return json({ error: 'Not found' }, 404);
    if (path.endsWith('/plugins/dependencies')) return json({ nodes: edges.flatMap(e => [{ id: (e as { from: string }).from, status: 'loaded' }, { id: (e as { to: string }).to, status: 'loaded' }]), edges });
    if (path.endsWith('/plugins/installed')) return json(packages);
    if (path.endsWith('/plugins')) return json(modules);
    if (path.endsWith('/updates')) return json({ checkedAt: new Date().toISOString(), checking: false, consolePlugins: [], serverPlugins: [], codePlugins, count: codePlugins.length });
    return json({ error: 'not found' }, 404);
  }));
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

function renderPage(url = '/plugins') {
  render(<I18nProvider><MemoryRouter initialEntries={[url]}><PluginsPage /><Location /></MemoryRouter></I18nProvider>);
}
const names = (prefix: string) => screen.queryAllByText(new RegExp(`^${prefix}\\d\\d$`)).map(e => e.textContent);

describe('PluginsPage pagination (lists the Console holds)', () => {
  it('pages the command modules and the server packages on their own, kept in the URL', async () => {
    renderPage();
    await screen.findByText('Module 00');
    expect(names('Module ')).toHaveLength(20);
    expect(names('Package ')).toHaveLength(20);
    // The packages' pager comes first, the modules' second
    const nexts = screen.getAllByRole('button', { name: 'Next' });
    expect(nexts).toHaveLength(2);

    fireEvent.click(nexts[1]);
    await waitFor(() => expect(location()).toBe('/plugins?modpage=2'));
    expect(await screen.findByText('Module 20')).toBeTruthy();
    expect(screen.queryByText('Module 00')).toBeNull();
    expect(screen.getByText('Package 00')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[0]);
    await waitFor(() => expect(location()).toBe('/plugins?modpage=2&pkgpage=2'));
    expect(await screen.findByText('Package 20')).toBeTruthy();
  });

  it('starts again on the first page when the size changes', async () => {
    renderPage('/plugins?modpage=2');
    await screen.findByText('Module 20');
    fireEvent.click(screen.getAllByRole('combobox', { name: /rows per page/i })[1]);
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    await waitFor(() => expect(location()).toBe('/plugins?modsize=50'));
    await waitFor(() => expect(names('Module ')).toHaveLength(45));
  });

  it('moves back when the page is past the end', async () => {
    renderPage('/plugins?modpage=9');
    await waitFor(() => expect(location()).toBe('/plugins?modpage=3'));
    expect(await screen.findByText('Module 44')).toBeTruthy();
    expect(names('Module ')).toHaveLength(5);
  });

  it('shows no pager when everything fits', async () => {
    modules = makeModules(3);
    packages = makePackages(2);
    renderPage();
    await screen.findByText('Module 02');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('leaves the lists’ pages behind when the tab changes', async () => {
    renderPage('/plugins?modpage=2');
    await screen.findByText('Module 20');
    fireEvent.click(screen.getByRole('tab', { name: /Updates/ }));
    await waitFor(() => expect(location()).toBe('/plugins?tab=updates'));
  });

  it('pages the updates added in code', async () => {
    renderPage('/plugins?tab=updates');
    await screen.findByText('Code 00');
    expect(names('Code ')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(location()).toBe('/plugins?tab=updates&codepage=2'));
    expect(await screen.findByText('Code 24')).toBeTruthy();
    expect(names('Code ')).toHaveLength(5);
  });

  it('pages the dependencies list', async () => {
    renderPage('/plugins?tab=dependencies');
    await screen.findByTestId('edge-list');
    expect(screen.getByTestId('edge-list').children).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(location()).toBe('/plugins?tab=dependencies&deppage=2'));
    await waitFor(() => expect(screen.getByTestId('edge-list').children).toHaveLength(5));
  });
});
