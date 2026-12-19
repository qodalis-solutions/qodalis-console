/* eslint-disable @typescript-eslint/no-explicit-any -- the stand-in reads the panel's props loosely */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { forwardRef, useImperativeHandle, type ReactNode } from 'react';
import ConsoleCliPanel from './ConsoleCliPanel';
import { useShowCliPanel } from './useCanUseCliPanel';
import { panelReserve, CLI_PANEL_STATE_KEY } from './cliPanelPrefs';

const panel = { open: vi.fn(), collapse: vi.fn() };
const seen: { props?: Record<string, any>; renders: number } = { renders: 0 };
const hook: { modules: unknown[] | undefined } = { modules: [] };
const nav: { items: { path: string }[] } = { items: [{ path: '/terminal' }] };

vi.mock('@qodalis/react-cli', () => ({
  CliConfigProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  CliPanel: forwardRef((props: Record<string, any>, ref) => {
    seen.props = props;
    seen.renders++;
    useImperativeHandle(ref, () => panel);
    return <div>panel</div>;
  }),
}));
vi.mock('../pages/terminal/useConsoleCli', () => ({
  useConsoleCli: () => ({ options: {}, services: {}, modules: hook.modules, onReady: vi.fn() }),
}));
vi.mock('../pages/extension/useDocumentTheme', () => ({ useDocumentTheme: () => 'dark' }));
vi.mock('../hooks/useVisibleNavItems', () => ({ useVisibleNavItems: () => nav.items }));

beforeEach(() => {
  localStorage.clear();
  panel.open.mockClear();
  panel.collapse.mockClear();
  seen.props = undefined;
  seen.renders = 0;
  hook.modules = [];
  nav.items = [{ path: '/terminal' }];
});
afterEach(cleanup);

const mount = (onReserve = vi.fn()) => ({ onReserve, ...render(<ConsoleCliPanel onReserve={onReserve} />) });

describe('ConsoleCliPanel', () => {
  it('starts hidden to its small tab on the first visit, without expanding it or reserving room', () => {
    const { onReserve } = mount();
    expect(seen.props?.options).toMatchObject({ isHidden: true, hideable: true, closable: false, resizable: true });
    expect(seen.props?.position).toBe('bottom');
    expect(panel.open).not.toHaveBeenCalled();
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('renders nothing (no panel, no terminal) until the session check chose the modules', () => {
    hook.modules = undefined;
    mount();
    expect(seen.renders).toBe(0);
  });

  it('expands again a panel the viewer left expanded, and leaves a collapsed one collapsed', () => {
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: false, collapsed: false, height: 420, position: 'bottom' }));
    const { onReserve } = mount();
    expect(panel.open).toHaveBeenCalledTimes(1);
    expect(seen.props?.height).toBe(420);
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 420 });

    cleanup();
    panel.open.mockClear();
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: false, collapsed: true }));
    mount();
    expect(panel.open).not.toHaveBeenCalled();
  });

  it('starts hidden to its tab for a viewer who hid it', () => {
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: true }));
    const { onReserve } = mount();
    expect(seen.props?.options.isHidden).toBe(true);
    expect(panel.open).not.toHaveBeenCalled();
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('waits for the modules before restoring an open panel', () => {
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: false, collapsed: false }));
    hook.modules = undefined;
    mount();
    expect(panel.open).not.toHaveBeenCalled();
  });

  it('remembers what the viewer does with it', () => {
    const { onReserve } = mount();
    act(() => seen.props?.onHiddenChange(false));
    act(() => seen.props?.onHeightChange(500));
    expect(JSON.parse(localStorage.getItem(CLI_PANEL_STATE_KEY)!)).toMatchObject({ hidden: false, collapsed: false, height: 500 });
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 500 });
    act(() => seen.props?.onCollapsedChange(true));
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 48 });
    act(() => seen.props?.onCollapsedChange(false));
    act(() => seen.props?.onHiddenChange(true));
    expect(JSON.parse(localStorage.getItem(CLI_PANEL_STATE_KEY)!)).toMatchObject({ hidden: true });
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('gives back its room when it goes away', () => {
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ hidden: false, collapsed: false, height: 300 }));
    const { onReserve, unmount } = mount();
    unmount();
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('survives blocked storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    mount();
    act(() => seen.props?.onHiddenChange(false));
    expect(seen.props?.options.isHidden).toBe(false);  // held in memory for this page
    vi.restoreAllMocks();
  });

  it('reserves room on the side the panel sits on', () => {
    expect(panelReserve({ hidden: false, collapsed: false, height: 360, width: 480, position: 'right' })).toEqual({ side: 'right', px: 480 });
    expect(panelReserve({ hidden: true, collapsed: false, height: 360, width: 480, position: 'top' })).toEqual({ side: 'top', px: 0 });
  });
});

describe('useShowCliPanel', () => {
  const show = (path: string) => renderHook(() => useShowCliPanel(path)).result.current;

  it('is on for users of the terminal, on every page but the Terminal page', () => {
    expect(show('/')).toBe(true);
    expect(show('/config')).toBe(true);
    expect(show('/terminal')).toBe(false);
  });

  it('is off for users who cannot use the terminal', () => {
    nav.items = [{ path: '/events' }];
    expect(show('/')).toBe(false);
  });
});
