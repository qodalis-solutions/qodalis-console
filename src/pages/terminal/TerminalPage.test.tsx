// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import TerminalPage from './TerminalPage';
import { resolvePanelTheme } from '@qodalis/cli-core';
import { terminalTheme } from './terminalTheme';
import { I18nProvider } from '../../i18n';

const engine = { setTheme: vi.fn(), getContext: () => undefined };
const seen: { options?: { theme?: unknown } } = {};

// xterm.js needs a real browser: a stand-in that reports the options it got and hands out a fake engine
vi.mock('@qodalis/react-cli', () => ({
  CliConfigProvider: ({ options, children }: { options: { theme?: unknown }; children: ReactNode }) => {
    seen.options = options;
    return <>{children}</>;
  },
  // Ready once, like the real one
  Cli: ({ onReady }: { onReady: (e: typeof engine) => void }) => {
    useEffect(() => onReady(engine), []); // eslint-disable-line react-hooks/exhaustive-deps
    return <div>terminal</div>;
  },
}));
vi.mock('./terminalUsers', () => ({ hasUsersSession: () => Promise.resolve(false), embeddedUsersModule: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn() }) }));

const setScheme = (scheme: string) => act(() => { document.documentElement.dataset.qdTheme = scheme; });

beforeEach(() => {
  localStorage.setItem('qd_admin_locale', 'en');
  document.documentElement.dataset.qdTheme = 'light';
  engine.setTheme.mockClear();
  // the options the terminal got are read after it appeared: no leftovers of an earlier test
  delete seen.options;
});
afterEach(cleanup);

describe('TerminalPage theme', () => {
  it('opens the terminal in the dashboard\'s scheme and follows its switches live', async () => {
    render(<I18nProvider><TerminalPage /></I18nProvider>);
    await screen.findByText('terminal');
    expect(seen.options?.theme).toBe('light');
    // On light the Console's own terminal colors go over the CLI's light theme
    // onReady runs in the terminal's passive effect, which may come after the element showed up
    await vi.waitFor(() => expect(engine.setTheme).toHaveBeenCalledTimes(1));
    expect(engine.setTheme).toHaveBeenLastCalledWith(terminalTheme('light'));

    setScheme('dark');
    await vi.waitFor(() => expect(engine.setTheme).toHaveBeenLastCalledWith(terminalTheme('dark')));
    setScheme('light');
    await vi.waitFor(() => expect(engine.setTheme).toHaveBeenLastCalledWith(terminalTheme('light')));
    expect(engine.setTheme).toHaveBeenCalledTimes(3);
  });

  it('takes the light terminal colors from the Console\'s theme tokens, dark stays the CLI\'s', () => {
    const root = document.documentElement;
    root.style.setProperty('--qd-surface', 'snow');
    root.style.setProperty('--qd-text', 'navy');
    root.style.setProperty('--qd-subtle', 'slategray');
    try {
      const light = terminalTheme('light');
      expect(light.background).toBe('snow');
      expect(light.foreground).toBe('navy');
      expect(light.brightBlack).toBe('slategray');
      // A token the document does not have keeps the CLI's color
      expect(light.red).toBe(resolvePanelTheme('light', false).terminal.red);
      expect(terminalTheme('dark')).toEqual(resolvePanelTheme('dark', true).terminal);
    } finally {
      for (const name of ['surface', 'text', 'subtle']) root.style.removeProperty(`--qd-${name}`);
    }
  });

  it('opens the terminal with a monospace UI font and a contrast floor', async () => {
    render(<I18nProvider><TerminalPage /></I18nProvider>);
    await screen.findByText('terminal');
    const options = (seen.options as { terminalOptions?: { fontFamily?: string; fontSize?: number; minimumContrastRatio?: number } }).terminalOptions;
    expect(options?.fontFamily).toMatch(/^ui-monospace/);
    expect(options?.fontSize).toBe(14);
    expect(options?.minimumContrastRatio).toBe(4.5);
  });

  it('shows the CLI\'s welcome banner once per browser, not on every open', async () => {
    render(<I18nProvider><TerminalPage /></I18nProvider>);
    await screen.findByText('terminal');
    expect((seen.options as { welcome?: unknown }).welcome).toEqual({ show: 'once' });
  });

  it('falls back to the CLI\'s light and dark terminal colors without tokens', () => {
    // The CLI's own palettes (no colors written here: the Console's sources use theme tokens only)
    expect(terminalTheme('light')).toEqual(resolvePanelTheme('light', false).terminal);
    expect(terminalTheme('dark')).toEqual(resolvePanelTheme('dark', true).terminal);
    expect(terminalTheme('light').background).not.toEqual(terminalTheme('dark').background);
  });
});
