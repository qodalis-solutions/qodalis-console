import type { ReactNode } from 'react';
import { CARD } from '../ui';

/** A card of the Overview: a title, optional controls at its right, and the content (never wider than the card). */
export function Panel({ title, actions, children, className = '' }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`${CARD} p-4 min-w-0 space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** A few buttons of which one is on (a segmented control): the range, the view. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ id: T; label: string }>; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`px-2.5 py-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${value === option.id ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The small trend line of a table row (the kit's sparkline path, scaled down). */
export function Sparkline({ path, label }: { path: string; label: string }) {
  if (!path) return <span aria-hidden className="text-subtle">—</span>;
  return (
    <svg viewBox="0 0 96 28" width={72} height={21} role="img" aria-label={label} className="text-primary">
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
