import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { firstEnabled, lastEnabled, useDismiss, usePopoverPosition, useOverlayRoot } from './overlay';
import MenuPanel, { MENU_SEPARATOR, type DropdownMenuItem, type MenuEntry } from './MenuPanel';

export type { DropdownMenuItem, MenuEntry } from './MenuPanel';

export { MENU_SEPARATOR };

interface Props {
  items: readonly MenuEntry[];
  /** The button's content (a label, an avatar, an icon). */
  children: ReactNode;
  /** Accessible name of the button (and the menu) when its content is not text. */
  label?: string;
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end';
  /** Classes of the button. */
  buttonClassName?: string;
  /** Shown above the items (e.g. who is signed in). */
  header?: ReactNode;
  /** The button cannot be used (the menu is closed and does not open). */
  disabled?: boolean;
}

/**
 * A button that opens a menu of actions (`role="menu"`): rendered at the end of the page, below the button or above it
 * when there is no room. Arrows, Home/End and type-ahead move between items, Enter or Space runs one, Escape and Tab
 * close it; so do a press outside it and scrolling the page. Focus returns to the button.
 */
export default function DropdownMenu({ items, children, label, align = 'start', buttonClassName = '', header, disabled: off = false }: Props) {
  const overlay = useOverlayRoot();
  const menuId = useId();
  const [openState, setOpen] = useState(false);
  // A menu whose button becomes disabled while it is open closes (it must not stay open and usable, nor open again when re-enabled)
  if (off && openState) setOpen(false);
  const open = openState && !off;
  const [initial, setInitial] = useState(-1);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const disabled = items.filter((i): i is DropdownMenuItem => i !== MENU_SEPARATOR).map(i => !!i.disabled);
  const position = usePopoverPosition(open, trigger, panel, align);

  const close = (focusTrigger = true) => {
    setOpen(false);
    if (focusTrigger) trigger?.focus();
  };
  useDismiss(open, () => [trigger, panel.current], () => close(false), () => close(false));

  function openAt(index: number) {
    setInitial(index);
    setOpen(true);
  }

  function onTriggerKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openAt(firstEnabled(disabled));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      openAt(lastEnabled(disabled));
    }
  }

  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        aria-label={label}
        disabled={off}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close() : openAt(-1))}
        onKeyDown={onTriggerKey}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && createPortal(
        <MenuPanel
          panelRef={panel}
          id={menuId}
          label={label}
          header={header}
          items={items}
          position={position}
          initialActive={initial}
          onRun={item => { close(); item.onSelect(); }}
          onClose={() => close()}
        />,
        overlay,
      )}
    </>
  );
}
