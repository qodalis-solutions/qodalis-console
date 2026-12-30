import type { ReactNode } from 'react';
import DropdownMenu, { type DropdownMenuItem } from './DropdownMenu';
import { useComponentText } from './componentText';
import Spinner from './Spinner';

export type ButtonGroupTone = 'default' | 'primary' | 'success' | 'warning' | 'danger';

export interface ButtonGroupItem {
  key: string;
  label: string;
  icon?: ReactNode;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Text color of the segment; `danger` for destructive actions. */
  tone?: ButtonGroupTone;
  disabled?: boolean;
  /** The segment's action is in progress: a spinner instead of the icon, and the segment is disabled. */
  loading?: boolean;
  /** A toggle: `aria-pressed` and a filled segment while on. */
  pressed?: boolean;
  /** Accessible name when it should say more than the label (e.g. "Revoke deploy-token"). */
  ariaLabel?: string;
  /** Tooltip of the segment; wins over the label tooltip. On a disabled segment it is the reason it is disabled. */
  title?: string;
}

/** When the labels are shown next to the icons; otherwise only the icon, with the label as tooltip and accessible name. */
export type ButtonGroupLabels = 'always' | 'sm' | 'xl' | 'never';

interface Props {
  items: ButtonGroupItem[];
  /** Accessible name of the group, e.g. "Actions for health-check". */
  label: string;
  labels?: ButtonGroupLabels;
  /** Less used actions, in a "⋯" menu segment at the end of the group. */
  overflow?: readonly DropdownMenuItem[];
  className?: string;
  /** No frame: the "⋯" button is a 32px icon button with no background until hovered or pressed, and keeps a 44px touch area (for phone rows). */
  ghost?: boolean;
}

const TONES: Record<ButtonGroupTone, string> = {
  default: 'text-text hover:bg-control-hover',
  primary: 'text-accent hover:bg-primary/15',
  success: 'text-success hover:bg-success/15',
  warning: 'text-warning hover:bg-warning/15',
  danger: 'text-error hover:bg-error/15',
};

const SEGMENT = 'inline-flex items-center justify-center gap-1.5 min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed';

/** The "⋯" button of a ghost group: drawn 32px, the pseudo-element extends the touch area to 44px. */
const GHOST = 'relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-text transition-colors hover:bg-control-hover active:bg-control-hover aria-expanded:bg-control-hover after:absolute after:-inset-1.5 after:content-[\'\'] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** A disabled segment is neutral and muted whatever its tone: no success/danger colour, no hover. */
const DISABLED = 'text-subtle opacity-60 bg-transparent';

/** Label visibility per mode (full class names, so Tailwind keeps them). */
const LABEL_CLASS: Record<ButtonGroupLabels, string> = {
  always: '',
  sm: 'sr-only sm:not-sr-only',
  xl: 'sr-only xl:not-sr-only',
  never: 'sr-only',
};

/**
 * Related actions as one segmented control: joined borders, rounded only at the outer ends, a divider between
 * segments. Each segment is 44px tall on phones (touch) and compact from `sm` up.
 */
export default function ButtonGroup({ items, label, labels = 'always', overflow = [], className = '', ghost = false }: Props) {
  const text = useComponentText();
  if (items.length === 0 && overflow.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={label}
      className={`inline-flex items-stretch ${ghost ? '' : 'rounded-lg border border-border bg-control divide-x divide-border overflow-hidden'} ${className}`}
    >
      {items.map(item => {
        const disabled = item.disabled || item.loading;
        return (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            disabled={disabled}
            aria-busy={item.loading || undefined}
            aria-pressed={item.pressed}
            aria-label={item.ariaLabel ?? (labels === 'always' ? undefined : item.label)}
            title={item.title ?? (labels === 'always' ? undefined : item.label)}
            className={`${SEGMENT} ${disabled ? DISABLED : TONES[item.tone ?? 'default']} ${item.pressed && !disabled ? 'bg-primary/15' : ''}`}
          >
            {item.loading ? <Spinner /> : item.icon && <span aria-hidden className="inline-flex">{item.icon}</span>}
            <span className={LABEL_CLASS[labels]}>{item.label}</span>
          </button>
        );
      })}
      {overflow.length > 0 && (
        <DropdownMenu items={overflow} label={text('moreActions')} align="end" buttonClassName={ghost ? GHOST : `${SEGMENT} ${TONES.default}`}>
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
          </svg>
        </DropdownMenu>
      )}
    </div>
  );
}
