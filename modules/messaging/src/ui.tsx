import { useEffect, useState, type ReactNode } from 'react';
import { ButtonGroup, type ButtonGroupItem, type DropdownMenuItem } from '@qodalis/console-kit';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary enabled:hover:bg-primary-hover text-on-primary disabled:bg-control disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const INPUT = 'w-full px-3 py-1.5 text-sm bg-control border border-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary/50';
/** Actions column of a table: as wide as its buttons, never shrunk and pinned to the right edge while the table scrolls. */
export const ACTIONS_COL = 'w-px whitespace-nowrap sticky right-0 bg-surface';
export const TEXTAREA = `${'w-full px-3 py-1.5 text-sm bg-control border border-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary/50'} font-mono`;
export const CARD = 'bg-surface border border-border rounded-xl';
export const LINK = 'text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded';

export interface TabItem {
  id: string;
  label: string;
}

/** A row of tabs (a `tablist`); the panel is the caller's (`aria-labelledby` = `tab-<id>`). */
export function Tabs({ tabs, active, onChange, label }: { tabs: TabItem[]; active: string; onChange: (id: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border/75 px-4 sm:px-6">
      {tabs.map(tab => {
        const on = tab.id === active;
        return (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(tab.id)}
            className={`shrink-0 px-3 py-2.5 text-sm border-b-2 -mb-px transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              on ? 'border-primary text-heading font-medium' : 'border-transparent text-muted hover:text-text'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** Controls above a table: wraps on phones. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

/** One line of text that truncates with an ellipsis (the full text in `title`) when the cell has no room. */
export function Trunc({ text, className = '', max = 'max-w-[14rem] xl:max-w-[22rem]' }: { text: string; className?: string; max?: string }) {
  return <span title={text} className={`block truncate ${max} ${className}`}>{text}</span>;
}

const WIDE = '(min-width: 640px)';

/** Whether the viewport is Tailwind's `sm` or wider (true without `matchMedia`, as in tests). */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof matchMedia === 'undefined' || matchMedia(WIDE).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const query = matchMedia(WIDE);
    const on = () => setWide(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return wide;
}

/** A line under a name, for the cells that hold the details of the columns hidden on a phone. */
export function MobileMeta({ children }: { children: ReactNode }) {
  if (useWide()) return null;
  return <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">{children}</div>;
}

const noEvent = { stopPropagation() {}, preventDefault() {} } as unknown as React.MouseEvent<HTMLButtonElement>;

/**
 * A row's actions: the segmented buttons from `sm` up; on a phone every action sits in the "⋯" menu, so the row
 * stays narrow and the menu is always in reach.
 */
export function RowActions({ label, items, overflow = [] }: { label: string; items: ButtonGroupItem[]; overflow?: DropdownMenuItem[] }) {
  const wide = useWide();
  if (items.length === 0 && overflow.length === 0) return null;
  const menu: DropdownMenuItem[] = [
    ...items.map(item => ({ key: item.key, label: item.label, tone: item.tone === 'danger' ? ('danger' as const) : ('default' as const), disabled: item.disabled || item.loading, title: item.title, onSelect: () => item.onClick(noEvent) })),
    ...overflow,
  ];
  return wide ? <ButtonGroup label={label} items={items} overflow={overflow} /> : <ButtonGroup label={label} items={[]} overflow={menu} />;
}

/** A checkbox of a selection column; `label` is its accessible name (e.g. "Select web"). */
export function SelectCheckbox({ checked, onChange, label, indeterminate = false, disabled = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  indeterminate?: boolean;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={el => { if (el) el.indeterminate = indeterminate && !checked; }}
      onChange={e => onChange(e.target.checked)}
      onClick={e => e.stopPropagation()}
      className="h-4 w-4 accent-primary cursor-pointer disabled:cursor-not-allowed"
    />
  );
}

/** A labelled form field; `error` is the text under the input. The label wraps only the name and the input. */
export function Field({ label, hint, error, children, className = '' }: { label: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <div className={`text-xs space-y-1 ${className}`}>
      <label className="block text-muted space-y-1">
        <span>{label}</span>
        {children}
      </label>
      {error ? <p role="alert" className="text-error">{error}</p> : hint ? <p className="text-subtle">{hint}</p> : null}
    </div>
  );
}

/** A switch-like checkbox with its label to the right. */
export function Check({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm text-text min-h-8">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="h-4 w-4 accent-primary" />
      {label}
    </label>
  );
}

/** How long server events are gathered before the lists reload (the kit's default is 1.5 s; deliveries are quick). */
export const LIVE_DELAY = 400;

/** A search box that applies its text 300 ms after typing stops. */
export function DebouncedInput({ value, onApply, label, placeholder, className = '' }: { value: string; onApply: (value: string) => void; label: string; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onApply(text), 300);
    return () => clearTimeout(timer);
  }, [text, value, onApply]);
  return <input type="search" aria-label={label} placeholder={placeholder ?? label} value={text} onChange={e => setText(e.target.value)} className={`${INPUT} ${className}`} autoComplete="off" />;
}
