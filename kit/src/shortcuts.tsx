import { useEffect, useRef } from 'react';

export interface ShortcutBinding {
  /** `Mod+Enter`, `Alt+T`, `Mod+Shift+F`, `?`, `Escape`. `Mod` is Cmd on Apple platforms and Ctrl elsewhere. */
  keys: string;
  /** What it does, as the shortcut sheet shows it (a translated text). */
  label: string;
  run: () => void;
  /** The binding is active only while this returns true (e.g. a panel is open). */
  when?: () => boolean;
  /**
   * Also fires while a field has the focus. By default a binding fires there only with `Mod` (so typing "?" and
   * Option+E, which types an accent on a Mac, still type); set it for a binding that must work while typing.
   */
  inFields?: boolean;
}

function isApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

interface Parsed {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

function parse(keys: string): Parsed {
  // The key is the last part; a "+" key is written "Mod++"
  const plus = keys.endsWith('+');
  const parts = (plus ? keys.slice(0, -1) : keys).split('+').map(p => p.trim()).filter(Boolean);
  const key = plus ? '+' : parts.pop() ?? '';
  const mods = parts.map(p => p.toLowerCase());
  return { mod: mods.includes('mod'), alt: mods.includes('alt'), shift: mods.includes('shift'), key };
}

function keyMatches(e: KeyboardEvent, key: string): boolean {
  if (e.key.toLowerCase() === key.toLowerCase()) return true;
  // Alt (Option) types another character on a Mac: fall back to the physical key
  if (key.length === 1) {
    if (/[a-z]/i.test(key)) return e.code === `Key${key.toUpperCase()}`;
    if (/\d/.test(key)) return e.code === `Digit${key}`;
  }
  return false;
}

function matches(e: KeyboardEvent, p: Parsed, apple: boolean): boolean {
  const modPressed = apple ? e.metaKey : e.ctrlKey;
  const otherPressed = apple ? e.ctrlKey : e.metaKey;
  if (modPressed !== p.mod || otherPressed || e.altKey !== p.alt) return false;
  // Printable symbols such as "?" already include Shift in the key itself
  const symbol = p.key.length === 1 && !/[a-z0-9]/i.test(p.key);
  if (!symbol && e.shiftKey !== p.shift) return false;
  return keyMatches(e, p.key);
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof Element
    && !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
}

/**
 * Keyboard shortcuts for a page, listened for on `window`. A binding without `Mod` is ignored while a field has the
 * focus (a text input, a select, the code editor), so typing "?" or an Alt-accent still types; one with `Mod` works
 * there too, and `inFields` opts a binding in. A key a component already handled (`defaultPrevented`: the editor's run
 * keys, a menu's Escape) is left alone. A handled key has its default action prevented. `when` switches a binding off;
 * the latest bindings are always used. A key held down (`repeat`) and a key of an input method (`isComposing`) fire nothing.
 */
export function useShortcuts(bindings: readonly ShortcutBinding[]): void {
  const latest = useRef(bindings);
  useEffect(() => {
    latest.current = bindings;
  });
  useEffect(() => {
    const apple = isApple();
    const onKey = (e: KeyboardEvent) => {
      // A key already handled, one held down (Mod+Enter would run again as soon as each answer arrived) and one that belongs to an
      // input method (composing a character) are not shortcuts
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      for (const binding of latest.current) {
        const p = parse(binding.keys);
        if (!matches(e, p, apple)) continue;
        if (!p.mod && !binding.inFields && isTyping(e.target)) continue;
        if (binding.when && !binding.when()) continue;
        e.preventDefault();
        binding.run();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The keys of a binding as they are shown, one entry per key (`Mod` named after the platform). */
export function shortcutLabel(keys: string): string[] {
  const apple = isApple();
  const p = parse(keys);
  const out: string[] = [];
  if (p.mod) out.push(apple ? '⌘' : 'Ctrl');
  if (p.alt) out.push(apple ? '⌥' : 'Alt');
  if (p.shift) out.push('Shift');
  out.push(p.key.length === 1 ? p.key.toUpperCase() : p.key);
  return out;
}
