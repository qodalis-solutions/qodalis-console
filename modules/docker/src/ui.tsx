import type { ReactNode } from 'react';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const INPUT = 'w-full px-3 py-1.5 text-sm bg-control border border-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary/50';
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
