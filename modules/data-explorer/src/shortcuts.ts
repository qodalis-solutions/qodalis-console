import type { ShortcutBinding } from '@qodalis/console-kit';
import type { Translate } from './i18n';

/**
 * What the shortcuts do. An action the page cannot do right now is left out (`undefined`): its binding is not made and it
 * is not in the sheet (no Explain for a source that cannot, no Save on an object tab).
 */
export interface ShortcutActions {
  run?: () => void;
  runStatement?: () => void;
  /** Only called while a query of the active tab runs (see `canCancel`). */
  cancel?: () => void;
  canCancel?: () => boolean;
  save?: () => void;
  /** Mod+S does nothing here (an object tab has nothing to save) but is still taken, so the browser's "Save page" stays away. */
  swallowSave?: boolean;
  newTab?: () => void;
  closeTab?: () => void;
  /** 1 to 9: the tab at that place, if there is one. */
  gotoTab?: (n: number) => void;
  format?: () => void;
  explain?: () => void;
  help?: () => void;
  /** Show or hide the parameters panel. */
  parameters?: () => void;
  /** Open the diagram of the active source's relations. */
  diagram?: () => void;
  /** Open the access (permissions) tab of the active source. */
  access?: () => void;
  /** Nothing fires while this is true (a dialog is open). */
  blocked?: () => boolean;
}

/** Whether the focus is in a box of its own (a filter, a search, a parameter value, a select), not in the code editor. */
export function inPlainField(): boolean {
  const el = typeof document === 'undefined' ? null : document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement;
}

/**
 * The page's shortcuts, bound once with the kit's `useShortcuts`. No binding uses Ctrl+T, Ctrl+W or Ctrl+N (the browser
 * keeps them). The editor handles Mod+Enter itself when it has the focus; the binding here covers the focus elsewhere.
 * The Alt bindings (new tab, close tab, tab by number, Explain) are off while an editable element has the focus, the code
 * editor included: on many Mac layouts Option types characters (`{`, `[`, `|`, `€`) and the page must not take them. The kit
 * matches them by the physical key (`event.code`) when the focus is elsewhere, so they work whatever Option types. Mod+Enter,
 * Mod+Shift+Enter, Mod+S and Mod+Shift+F work in fields. Escape cancels the run, but not from a box of its own, where it
 * belongs to the box.
 */
export function shortcutBindings(t: Translate, a: ShortcutActions): ShortcutBinding[] {
  const out: ShortcutBinding[] = [];
  const add = (binding: ShortcutBinding) => {
    const own = binding.when;
    out.push({ ...binding, when: () => !a.blocked?.() && (own?.() ?? true) });
  };
  if (a.run) add({ keys: 'Mod+Enter', label: t('saved.sc_run'), run: a.run, inFields: true });
  if (a.runStatement) add({ keys: 'Mod+Shift+Enter', label: t('saved.sc_runStatement'), run: a.runStatement, inFields: true });
  if (a.cancel) add({ keys: 'Escape', label: t('saved.sc_cancel'), run: a.cancel, when: () => (a.canCancel?.() ?? true) && !inPlainField(), inFields: true });
  if (a.save) add({ keys: 'Mod+S', label: t('saved.sc_save'), run: a.save, inFields: true });
  else if (a.swallowSave) add({ keys: 'Mod+S', label: '', run: () => undefined, inFields: true });
  if (a.newTab) add({ keys: 'Alt+N', label: t('saved.sc_newTab'), run: a.newTab });
  if (a.closeTab) add({ keys: 'Alt+W', label: t('saved.sc_closeTab'), run: a.closeTab });
  if (a.gotoTab) {
    const go = a.gotoTab;
    for (let n = 1; n <= 9; n++) add({ keys: `Alt+Shift+${n}`, label: t('saved.sc_gotoTab'), run: () => go(n) });
  }
  if (a.format) add({ keys: 'Mod+Shift+F', label: t('saved.sc_format'), run: a.format, inFields: true });
  if (a.explain) add({ keys: 'Alt+X', label: t('saved.sc_explain'), run: a.explain });
  if (a.parameters) add({ keys: 'Alt+P', label: t('saved.sc_parameters'), run: a.parameters });
  if (a.diagram) add({ keys: 'Alt+G', label: t('diagram.sc_diagram'), run: a.diagram });
  if (a.access) add({ keys: 'Alt+A', label: t('diagram.sc_access'), run: a.access });
  if (a.help) add({ keys: '?', label: t('saved.sc_help'), run: a.help });
  return out;
}

/** The bindings as the sheet shows them: the nine tab keys as one line (Alt+1). */
export function sheetEntries(bindings: readonly ShortcutBinding[]): Pick<ShortcutBinding, 'keys' | 'label'>[] {
  return bindings.filter(b => b.label !== '' && !/^Alt\+Shift\+[2-9]$/.test(b.keys)).map(b => ({ keys: b.keys, label: b.label }));
}
