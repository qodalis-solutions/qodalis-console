import { useId } from 'react';

export interface SegmentedProps<V extends string> {
  label: string;
  options: readonly { value: V; label: string; title?: string }[];
  value: V;
  onChange: (value: V) => void;
}

/** A small choice of one among a few (a radio group drawn as joined buttons): arrow keys move and choose. */
export default function Segmented<V extends string>({ label, options, value, onChange }: SegmentedProps<V>) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-border bg-control overflow-hidden">
      {options.map((option, i) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            id={`${id}-${option.value}`}
            type="button"
            role="radio"
            aria-checked={on}
            title={option.title}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={e => {
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = options[(i + step + options.length) % options.length];
              onChange(next.value);
              document.getElementById(`${id}-${next.value}`)?.focus();
            }}
            className={`px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${on ? 'bg-primary/20 text-heading font-medium' : 'text-muted hover:text-text hover:bg-control-hover'}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
