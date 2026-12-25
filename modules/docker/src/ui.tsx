import { useEffect, useState, type ReactNode } from 'react';
import { ButtonGroup, type ButtonGroupItem, type DropdownMenuItem } from '@qodalis/console-kit';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
export const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary enabled:hover:bg-primary-hover text-on-primary disabled:bg-control disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
export const INPUT = 'w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';
/** Actions column of a table: as wide as its buttons, never shrunk and pinned to the right edge while the table scrolls. */
export const ACTIONS_COL = 'w-px whitespace-nowrap sticky right-0 bg-surface-solid';
export const CARD = 'bg-surface border border-border rounded-xl';
export const LINK = 'text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded';

export interface TabItem {
  id: string;
  label: string;
}

/** A row of tabs (a `tablist`); the panel is the caller's (`aria-labelledby` = `tab-<id>`). */
export function Tabs({ tabs, active, onChange, label }: { tabs: TabItem[]; active: string; onChange: (id: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border px-4 sm:px-6">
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
            className={`shrink-0 px-3 py-2.5 text-sm border-b-2 -mb-px transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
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

/** A thin progress bar (`value` 0-100, null: indeterminate). */
export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      className="h-1.5 w-full rounded-full bg-control overflow-hidden"
    >
      <div className={`h-full bg-primary ${value === null ? 'w-1/3 animate-pulse' : ''}`} style={value === null ? undefined : { width: `${value}%` }} />
    </div>
  );
}

/** A label and a value, for the summary panels. */
export function KeyValue({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-subtle">{k}</dt>
          <dd className="text-text break-all min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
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

/** An action's state with the reason it is unavailable (`why` is an i18n key; see `rules.ts`). */
export type { Rule } from './rules';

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
