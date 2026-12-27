import type { MouseEvent, ReactNode } from 'react';
import DropdownMenu, { type MenuEntry } from './DropdownMenu';

export interface SplitButtonProps {
  /** The main action's content. */
  children: ReactNode;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  /** The other actions, in the menu of the arrow half. */
  items: readonly MenuEntry[];
  /** Accessible name of the arrow half and its menu ("More save options"). */
  menuLabel: string;
  /** Both halves are disabled together. */
  disabled?: boolean;
  /** Tooltip of the main half. */
  title?: string;
  variant?: 'default' | 'primary';
  className?: string;
}

const HALF = 'inline-flex items-center justify-center text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary';
const VARIANT = {
  default: { half: 'bg-control hover:bg-control-hover text-text', divider: 'border-border' },
  primary: { half: 'bg-primary hover:bg-primary-hover text-on-primary', divider: 'border-on-primary/30' },
} as const;

/** A downward chevron, 12px, drawn with the text colour (the same stroke style as the kit's other chevrons). */
function Chevron() {
  return (
    <svg aria-hidden width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 6l4.5 4.5L12.5 6" />
    </svg>
  );
}

/**
 * One control of two halves: the main action and an arrow that opens a menu of related ones. The halves share the outer
 * radius and the height, a thin divider sits between them, each has its own hover and focus ring, and a disabled button
 * disables both. The menu opens under the whole control, lined up with its end, outside any clipping parent.
 */
export default function SplitButton({ children, onClick, items, menuLabel, disabled = false, title, variant = 'default', className = '' }: SplitButtonProps) {
  const v = VARIANT[variant];
  return (
    <span role="group" aria-label={title ?? menuLabel} className={`inline-flex items-stretch rounded-lg overflow-hidden ${className}`}>
      <button type="button" onClick={onClick} disabled={disabled} title={title} className={`${HALF} ${v.half} px-3 py-1.5`}>
        {children}
      </button>
      <DropdownMenu
        items={items}
        label={menuLabel}
        align="end"
        disabled={disabled}
        buttonClassName={`${HALF} ${v.half} px-2 border-l ${v.divider}`}
      >
        <Chevron />
      </DropdownMenu>
    </span>
  );
}
