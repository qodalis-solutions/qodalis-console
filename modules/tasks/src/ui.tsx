import type { ReactNode } from 'react';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary enabled:hover:bg-primary-hover text-on-primary disabled:bg-control disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const INPUT = 'w-full px-3 py-1.5 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error';

export const DANGER_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-error/15 enabled:hover:bg-error/25 text-error border border-error/30 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/50';

export interface TabItem {
  id: string;
  label: string;
  /** A count shown after the label (a number of things waiting). */
  count?: number;
}

/** A row of tabs (a `tablist`); the panel is the caller's (`aria-labelledby` = `tab-<id>`). */
export function Tabs({ tabs, active, onChange, label }: { tabs: TabItem[]; active: string; onChange: (id: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border">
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
            className={`shrink-0 px-3 py-2.5 text-sm border-b-2 -mb-px transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${on ? 'border-primary text-heading font-medium' : 'border-transparent text-muted hover:text-text'}`}
          >
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-on-primary tabular-nums">{tab.count > 99 ? '99+' : tab.count}</span>}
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
