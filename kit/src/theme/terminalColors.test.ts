// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { TERMINAL_FONT, terminalTokenColors } from './terminalColors';
import { THEME_TOKENS } from './tokens';

const names = THEME_TOKENS.map(t => t.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`));
const set = (el: HTMLElement, values: Record<string, string>) => {
  for (const [k, v] of Object.entries(values)) el.style.setProperty(`--qcli-${k}`, v);
};

afterEach(() => {
  for (const n of names) document.documentElement.style.removeProperty(`--qcli-${n}`);
});

describe('terminalTokenColors', () => {
  const tokens = Object.fromEntries(names.map((n, i) => [n, `#0000${(10 + i).toString(16)}`]));

  it('maps the tokens to the light scheme', () => {
    set(document.documentElement, tokens);
    const c = terminalTokenColors('light');
    expect(c.background).toBe(tokens.surface);
    expect(c.cursorAccent).toBe(tokens.surface);
    expect(c.black).toBe(tokens.text);
    expect(c.brightBlack).toBe(tokens.subtle);
    expect(c.white).toBe(tokens.muted);
    expect(c.cyan).toBe(tokens.info);
    expect(c.brightBlue).toBe(tokens['primary-hover']);
  });

  it('maps the tokens to the dark scheme', () => {
    set(document.documentElement, tokens);
    const c = terminalTokenColors('dark');
    expect(c.background).toBe(tokens.background);
    expect(c.black).toBe(tokens.subtle);
    expect(c.white).toBe(tokens.text);
    expect(c.foreground).toBe(tokens.text);
    expect(c.brightWhite).toBe(tokens.heading);
  });

  it('leaves out a color whose variable is empty, with no fallback', () => {
    set(document.documentElement, { text: '#111111' });
    const c = terminalTokenColors('dark');
    expect(c).toEqual({ foreground: '#111111', white: '#111111' });
    expect(terminalTokenColors('light')).toEqual({ foreground: '#111111', black: '#111111' });
  });

  it('reads from the given element', () => {
    const el = document.createElement('div');
    document.body.append(el);
    set(el, { error: '#ff0000' });
    expect(terminalTokenColors('dark', el).red).toBe('#ff0000');
    expect(terminalTokenColors('dark').red).toBeUndefined();
    el.remove();
  });

  it('adds the selection as the primary color at 30% alpha, for hex and rgba tokens', () => {
    set(document.documentElement, { primary: '#4a41e0' });
    expect(terminalTokenColors('light').selectionBackground).toBe('rgba(74, 65, 224, 0.3)');
    set(document.documentElement, { primary: 'rgba(10, 20, 30, 0.5)' });
    expect(terminalTokenColors('light').selectionBackground).toBe('rgba(10, 20, 30, 0.15)');
  });

  it('exports a monospace font', () => {
    expect(TERMINAL_FONT).toMatch(/^ui-monospace/);
  });
});
