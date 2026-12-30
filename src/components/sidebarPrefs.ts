import { useCallback, useEffect, useSyncExternalStore } from 'react';

/** Whether the desktop sidebar is collapsed to its icon rail, kept in this browser ('1' collapsed, '0' expanded). */
export const SIDEBAR_COLLAPSED_KEY = 'qd_admin_sidebar_collapsed';

const CHANGED = 'qd-sidebar-collapsed';

/** What was chosen while storage is blocked (the choice then lasts until the page is closed). */
let memory = false;

/** The saved choice (expanded by default, also when storage is blocked and nothing was chosen yet). */
export function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return memory;
  }
}

export function setSidebarCollapsed(collapsed: boolean): void {
  memory = collapsed;
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage blocked: the choice only lasts until the page closes
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function toggleSidebarCollapsed(): void {
  setSidebarCollapsed(!readSidebarCollapsed());
}

function subscribe(notify: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === SIDEBAR_COLLAPSED_KEY) notify(); };
  window.addEventListener(CHANGED, notify);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener('storage', onStorage);
  };
}

/** The sidebar's state shared by everything that shows or changes it; follows other tabs too. */
export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, readSidebarCollapsed, () => false);
  const set = useCallback((value: boolean) => setSidebarCollapsed(value), []);
  return [collapsed, set];
}

/** ⌘B on Apple devices, Ctrl B elsewhere (Ctrl+K is the command palette). */
export function sidebarShortcutLabel(): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘B' : 'Ctrl B';
}

/** Where Ctrl+B belongs to something else: text fields, and the terminal (xterm: cursor back) and its panel. */
const OWN_KEYS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], .xterm, [class*="cli-panel"]';

/** Ctrl+B / ⌘B toggles the sidebar while `enabled` (the desktop layout), except where the key means something else. */
export function useSidebarShortcut(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b' || e.repeat) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(OWN_KEYS)) return;
      e.preventDefault();
      toggleSidebarCollapsed();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
