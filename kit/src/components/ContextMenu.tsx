import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import MenuPanel, { MENU_SEPARATOR, type DropdownMenuItem, type MenuEntry } from './MenuPanel';
import { firstEnabled, useOverlayRoot, useDismiss } from './overlay';

export interface ContextMenuProps {
  open: boolean;
  /** Where the menu opens (the pointer, or the item's corner for the keyboard); null while closed. */
  point: { x: number; y: number } | null;
  /** The same items as `DropdownMenu`. */
  items: readonly MenuEntry[];
  onClose: () => void;
  /** Accessible name of the menu. */
  label: string;
}

const EDGE = 8;

/**
 * A menu at a point (a right click, Shift+F10 or the ContextMenu key on an item): the `DropdownMenu` list (`role="menu"`,
 * arrows, Home/End, type-ahead, Enter, Escape) placed with its corner at the point and moved to stay inside the window.
 * The first enabled item has the focus when it opens. It closes after an item runs, on Escape and on a press or scroll
 * outside it; after an item or Escape the focus returns to the element that had it when the menu opened (not after a
 * press outside, which put it somewhere else on purpose).
 */
export default function ContextMenu({ open, point, items, onClose, label }: ContextMenuProps) {
  const overlay = useOverlayRoot();
  const panel = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  useDismiss(open, () => [panel.current], onClose, onClose);

  // Before the menu takes the focus (its own effect runs later): remember where it was
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  function giveFocusBack() {
    const el = opener.current;
    if (el?.isConnected) el.focus();
  }

  const itemsKey = items.map(i => (i === MENU_SEPARATOR ? '-' : `${i.key}:${i.label}`)).join('\n');
  const x = point?.x;
  const y = point?.y;
  useLayoutEffect(() => {
    if (!open || x === undefined || y === undefined || !panel.current) return;
    const { width, height } = panel.current.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE));
    const top = Math.max(EDGE, Math.min(y, window.innerHeight - height - EDGE));
    // Measuring needs the rendered menu, so the position is set from this effect
    setPlaced(prev => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
    // The menu is measured again when its content changes, not for every new array of the same items
  }, [open, x, y, itemsKey]);

  if (!open || !point) return null;
  return createPortal(
    <MenuPanel
      key={`${point.x},${point.y}`}
      panelRef={panel}
      label={label}
      items={items}
      position={placed ?? { left: point.x, top: point.y }}
      initialActive={firstEnabled(items.filter((i): i is DropdownMenuItem => i !== MENU_SEPARATOR).map(i => !!i.disabled))}
      onRun={item => { giveFocusBack(); onClose(); item.onSelect(); }}
      onClose={() => { giveFocusBack(); onClose(); }}
    />,
    overlay,
  );
}
