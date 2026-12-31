// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { useEffect, type ReactNode } from 'react';
import { I18nProvider } from '../../i18n';
import { useExtensionHost } from './useExtensionHost';
import { clearPageContext, getPageContext } from './pageContextStore';

vi.mock('../../context/ExtensionsContext', () => ({
  useExtensions: () => ({ user: { id: '1', name: 'root' }, permissions: ['*'], hasPermission: () => true, extensions: [], loading: false }),
}));

const reloadPage = vi.fn();
vi.mock('../../context/RestartContext', () => ({ useRestart: () => ({ reloadPage }) }));

const routes: string[] = [];
function Probe() {
  const { pathname, search } = useLocation();
  useEffect(() => { routes.push(pathname + search); }, [pathname, search]);
  return null;
}
const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider><MemoryRouter><Probe />{children}</MemoryRouter></I18nProvider>
);
const extension = { id: 'flows', title: 'Flows', entry: '/x.js' };
const run = { plugin: 'flows', kind: 'run', id: '9', title: 'Run 9' };

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('the context an extension gets: what is on screen', () => {
  it('gives the Console route and the value its page published, and clears only its own', () => {
    window.history.replaceState(null, '', `${import.meta.env.BASE_URL}x/flows/runs/9?tab=log`);
    const { result } = renderHook(() => useExtensionHost(extension, '/runs/9?tab=log'), { wrapper });
    const { context } = result.current;
    expect(context.page()).toEqual({ route: '/x/flows/runs/9?tab=log' });
    context.setPage?.(run);
    expect(context.page()).toEqual({ route: '/x/flows/runs/9?tab=log', page: run });
    // Another extension's context (the assistant's panel) reads the same value and cannot clear it
    const other = renderHook(() => useExtensionHost({ ...extension, id: 'ai' }, '/'), { wrapper }).result.current.context;
    expect(other.page().page).toEqual(run);
    other.setPage?.(undefined);
    expect(getPageContext()).toEqual(run);
    context.setPage?.(undefined);
    expect(context.page().page).toBeUndefined();
    clearPageContext(Symbol('none'));
  });

  it('gives the address of a Console route under the Console\'s base', () => {
    const { context } = renderHook(() => useExtensionHost(extension, '/'), { wrapper }).result.current;
    expect(context.hrefFor?.('/x/flows/runs/9')).toBe(`${import.meta.env.BASE_URL.replace(/\/+$/, '')}/x/flows/runs/9`);
  });
});

describe('the context an extension gets: reloading the page', () => {
  it('reloadPage asks the layout to show the page again (the assistant does after a change)', () => {
    const { context } = renderHook(() => useExtensionHost({ ...extension, id: 'ai' }, '/'), { wrapper }).result.current;
    context.reloadPage?.();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('notifyDataChanged reaches onDataChanged listeners only (not raw onServerEvent ones) and is heard only by the routed page\'s', () => {
    const page = renderHook(() => useExtensionHost(extension, '/', undefined, true), { wrapper }).result.current.context;
    const widget = renderHook(() => useExtensionHost({ ...extension, id: 'jobs' }, '/'), { wrapper }).result.current.context;
    const panel = renderHook(() => useExtensionHost({ ...extension, id: 'ai' }, '/'), { wrapper }).result.current.context;
    const own = vi.fn();
    panel.onDataChanged?.(own);
    expect(panel.notifyDataChanged?.()).toBe(false);
    const raw = vi.fn();
    page.onServerEvent('docker:operation', raw);
    expect(panel.notifyDataChanged?.()).toBe(false);
    expect(raw).not.toHaveBeenCalled();
    const widgetListener = vi.fn();
    widget.onDataChanged?.(widgetListener);
    expect(panel.notifyDataChanged?.()).toBe(false);
    expect(widgetListener).toHaveBeenCalledTimes(1);
    const heard = vi.fn();
    const off = page.onDataChanged?.(heard);
    expect(panel.notifyDataChanged?.()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(own).not.toHaveBeenCalled();
    off?.();
    expect(panel.notifyDataChanged?.()).toBe(false);
  });

  it('a throwing listener does not stop the others or the sender', () => {
    const page = renderHook(() => useExtensionHost(extension, '/', undefined, true), { wrapper }).result.current.context;
    const panel = renderHook(() => useExtensionHost({ ...extension, id: 'ai' }, '/'), { wrapper }).result.current.context;
    const after = vi.fn();
    page.onDataChanged?.(() => { throw new Error('boom'); });
    page.onDataChanged?.(after);
    expect(panel.notifyDataChanged?.()).toBe(true);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('openRoute opens a Console page (not below the extension) in the page behind a panel', () => {
    const { context } = renderHook(() => useExtensionHost({ ...extension, id: 'ai' }, '/'), { wrapper }).result.current;
    act(() => context.openRoute?.('/x/flows/runs/9?tab=log'));
    expect(routes.at(-1)).toBe('/x/flows/runs/9?tab=log');
  });
});
