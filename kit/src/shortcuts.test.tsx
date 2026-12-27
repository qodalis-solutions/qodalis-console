// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { shortcutLabel, useShortcuts } from './shortcuts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function press(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function platform(name: string) {
  vi.stubGlobal('navigator', { platform: name, userAgent: name });
}

describe('useShortcuts', () => {
  it('skips a key a component already handled (defaultPrevented)', () => {
    platform('Linux x86_64');
    const run = vi.fn();
    renderHook(() => useShortcuts([{ keys: 'Mod+Enter', label: 'Run', run }]));
    const field = document.createElement('div');
    document.body.appendChild(field);
    field.addEventListener('keydown', e => e.preventDefault());
    press(field, { key: 'Enter', ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    press(window, { key: 'Enter', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs a binding, prevents the default and ignores other keys', () => {
    platform('Linux x86_64');
    const run = vi.fn();
    renderHook(() => useShortcuts([{ keys: 'Mod+Enter', label: 'Run', run }]));
    expect(press(window, { key: 'Enter' }).defaultPrevented).toBe(false);
    expect(press(window, { key: 'Enter', metaKey: true }).defaultPrevented).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(press(window, { key: 'Enter', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('uses Meta as Mod on Apple platforms', () => {
    platform('MacIntel');
    const run = vi.fn();
    renderHook(() => useShortcuts([{ keys: 'Mod+Enter', label: 'Run', run }]));
    press(window, { key: 'Enter', ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    press(window, { key: 'Enter', metaKey: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('matches Alt+letter through the key code (Alt types another character on a Mac), and is case-insensitive', () => {
    platform('MacIntel');
    const t = vi.fn();
    const n = vi.fn();
    renderHook(() => useShortcuts([{ keys: 'Alt+T', label: 'New tab', run: t }, { keys: 'Mod+Shift+N', label: 'N', run: n }]));
    press(window, { key: '†', code: 'KeyT', altKey: true });
    expect(t).toHaveBeenCalledTimes(1);
    press(window, { key: 'N', code: 'KeyN', metaKey: true, shiftKey: true });
    expect(n).toHaveBeenCalledTimes(1);
    press(window, { key: 'n', code: 'KeyN', metaKey: true });
    expect(n).toHaveBeenCalledTimes(1);
  });

  it('matches "?" whatever the shift state and Escape', () => {
    const help = vi.fn();
    const esc = vi.fn();
    renderHook(() => useShortcuts([{ keys: '?', label: 'Help', run: help }, { keys: 'Escape', label: 'Close', run: esc }]));
    press(window, { key: '?', shiftKey: true });
    press(window, { key: '?' });
    press(window, { key: 'Escape' });
    expect(help).toHaveBeenCalledTimes(2);
    expect(esc).toHaveBeenCalledTimes(1);
  });

  it('ignores bindings without a modifier while typing in a field, but not those with one', () => {
    platform('Linux');
    const help = vi.fn();
    const run = vi.fn();
    renderHook(() => useShortcuts([{ keys: '?', label: 'Help', run: help }, { keys: 'Mod+Enter', label: 'Run', run }]));
    const input = document.body.appendChild(document.createElement('input'));
    const area = document.body.appendChild(document.createElement('textarea'));
    const select = document.body.appendChild(document.createElement('select'));
    const editor = document.body.appendChild(document.createElement('div'));
    editor.setAttribute('contenteditable', 'true');
    const inner = editor.appendChild(document.createElement('span'));
    for (const el of [input, area, select, inner]) press(el, { key: '?', shiftKey: true });
    expect(help).not.toHaveBeenCalled();
    press(inner, { key: 'Enter', ctrlKey: true });
    press(input, { key: 'Enter', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(2);
    press(document.body, { key: '?', shiftKey: true });
    expect(help).toHaveBeenCalledTimes(1);
  });

  it('ignores Alt bindings while typing in a field (Option+E types an accent on a Mac), unless inFields is set', () => {
    platform('Linux');
    const explain = vi.fn();
    const anywhere = vi.fn();
    renderHook(() => useShortcuts([
      { keys: 'Alt+E', label: 'Explain', run: explain },
      { keys: 'Alt+R', label: 'Anywhere', run: anywhere, inFields: true },
    ]));
    const input = document.body.appendChild(document.createElement('input'));
    expect(press(input, { key: 'e', code: 'KeyE', altKey: true }).defaultPrevented).toBe(false);
    expect(explain).not.toHaveBeenCalled();
    press(input, { key: 'r', code: 'KeyR', altKey: true });
    expect(anywhere).toHaveBeenCalledTimes(1);
    press(document.body, { key: 'e', code: 'KeyE', altKey: true });
    expect(explain).toHaveBeenCalledTimes(1);
  });

  it('skips a binding whose `when` is false and uses the latest bindings', () => {
    let enabled = false;
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ run }: { run: () => void }) => useShortcuts([{ keys: 'Escape', label: 'Close', run, when: () => enabled }]), {
      initialProps: { run: first },
    });
    expect(press(window, { key: 'Escape' }).defaultPrevented).toBe(false);
    expect(first).not.toHaveBeenCalled();
    enabled = true;
    rerender({ run: second });
    press(window, { key: 'Escape' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('ignores a key held down (repeat) and a key of an input method (composing)', () => {
    platform('Win32');
    const run = vi.fn();
    renderHook(() => useShortcuts([{ keys: 'Mod+Enter', label: 'Run', run, inFields: true }]));
    expect(press(window, { key: 'Enter', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(press(window, { key: 'Enter', ctrlKey: true, repeat: true }).defaultPrevented).toBe(false);
    expect(press(window, { key: 'Enter', ctrlKey: true, isComposing: true }).defaultPrevented).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stops listening on unmount', () => {
    const run = vi.fn();
    const { unmount } = renderHook(() => useShortcuts([{ keys: 'Escape', label: 'Close', run }]));
    unmount();
    press(window, { key: 'Escape' });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('shortcutLabel', () => {
  it('names Mod after the platform', () => {
    platform('MacIntel');
    expect(shortcutLabel('Mod+Shift+F')).toEqual(['⌘', 'Shift', 'F']);
    platform('Win32');
    expect(shortcutLabel('Mod+Shift+F')).toEqual(['Ctrl', 'Shift', 'F']);
  });
});
