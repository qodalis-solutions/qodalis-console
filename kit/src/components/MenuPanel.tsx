import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { firstEnabled, isTypeaheadKey, lastEnabled, nextEnabled, useTypeahead } from './overlay';

export interface DropdownMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  /** `danger` for destructive actions. */
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** Tooltip of the item; on a disabled item it is the reason it is disabled. */
  title?: string;
}

/** A line between groups of items. */
export const MENU_SEPARATOR = 'separator' as const;

/** An item of a menu or a line between groups. */
export type MenuEntry = DropdownMenuItem | typeof MENU_SEPARATOR;

interface MenuPanelProps {
  panelRef: RefObject<HTMLDivElement>;
  id?: string;
  label?: string;
  header?: ReactNode;
  items: readonly MenuEntry[];
  /** Where the panel goes (null while it is being measured: hidden). */
  position: { left: number; top: number; maxHeight?: number; placement?: string } | null;
  /** The item that has focus when the menu opens (-1: the menu itself, so the keys work). */
  initialActive?: number;
  /** An enabled item was chosen. */
  onRun: (item: DropdownMenuItem) => void;
  /** Escape or Tab. */
  onClose: () => void;
}

/**
 * The popup of `DropdownMenu` and `ContextMenu` (`role="menu"`): roving focus over the items with the arrows, Home and
 * End, type-ahead, Enter or Space to run one, Escape and Tab to close. Mount it only while the menu is open.
 */
export default function MenuPanel({ panelRef, id, label, header, items, position, initialActive = -1, onRun, onClose }: MenuPanelProps) {
  const [active, setActive] = useState(initialActive);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeahead = useTypeahead();
  const actions = items.filter((i): i is DropdownMenuItem => i !== MENU_SEPARATOR);
  const disabled = actions.map(i => !!i.disabled);

  // The active item has focus (roving focus inside the menu)
  useEffect(() => {
    if (active >= 0) itemRefs.current[active]?.focus();
    else panelRef.current?.focus();
  }, [active, panelRef]);

  function run(item: DropdownMenuItem) {
    if (!item.disabled) onRun(item);
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive(a => { const n = nextEnabled(disabled, a, 1); return n === a ? firstEnabled(disabled) : n; });
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive(a => { const n = nextEnabled(disabled, a, -1); return n === a ? lastEnabled(disabled) : n; });
        break;
      case 'Home':
        e.preventDefault();
        setActive(firstEnabled(disabled));
        break;
      case 'End':
        e.preventDefault();
        setActive(lastEnabled(disabled));
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onClose();
        break;
      case 'Tab':
        e.preventDefault();
        onClose();
        break;
      default:
        if (isTypeaheadKey(e)) setActive(a => typeahead(e.key, actions.map(i => i.label), disabled, a));
    }
  }

  let index = -1;
  return (
    <div
      ref={panelRef}
      id={id}
      role="menu"
      aria-label={label}
      data-placement={position?.placement}
      onKeyDown={onMenuKey}
      // A menu opened by a click has no active item yet: focus the menu itself so the keys work
      tabIndex={-1}
      style={position
        ? { left: position.left, top: position.top, maxHeight: position.maxHeight }
        : { left: 0, top: 0, visibility: 'hidden' }}
      className="fixed z-[60] min-w-[11rem] max-w-[min(20rem,calc(100vw-1rem))] overflow-y-auto p-1 rounded-lg border border-border bg-popover shadow-xl focus:outline-none motion-safe:animate-pop-in"
    >
      {header && <div className="px-2.5 py-2 mb-1 border-b border-border text-xs text-muted">{header}</div>}
      {items.map((item, i) => {
        if (item === MENU_SEPARATOR) return <div key={`sep-${i}`} role="separator" className="my-1 h-px bg-border" />;
        const at = ++index;
        return (
          <button
            key={item.key}
            ref={el => { itemRefs.current[at] = el; }}
            type="button"
            role="menuitem"
            title={item.title}
            tabIndex={at === active ? 0 : -1}
            aria-disabled={item.disabled || undefined}
            onClick={() => run(item)}
            onMouseMove={() => { if (!item.disabled && active !== at) setActive(at); }}
            className={`w-full flex items-center gap-2 min-h-11 sm:min-h-8 px-2.5 py-1 rounded-md text-sm sm:text-xs text-left focus:outline-none focus:bg-control-hover ${
              item.disabled ? 'text-subtle opacity-60 cursor-not-allowed' : `hover:bg-control-hover ${item.tone === 'danger' ? 'text-error' : 'text-text'}`
            }`}
          >
            {item.icon && <span aria-hidden className="inline-flex w-4 justify-center shrink-0">{item.icon}</span>}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
