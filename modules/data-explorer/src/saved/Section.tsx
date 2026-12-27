import { useId, type ReactNode } from 'react';

/** One of the left pane's collapsible lists (Saved, History): a heading button that shows or hides its body. */
export default function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  const bodyId = useId();
  return (
    <section className="bg-control border border-border rounded-lg" aria-label={title}>
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => onToggle(!open)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[10px] text-subtle uppercase tracking-wider font-medium hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span>{title}</span>
          <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={open ? 'rotate-90 transition-transform' : 'transition-transform'}>
            <path d="M3 1.5L6.5 5L3 8.5" />
          </svg>
        </button>
      </h3>
      {open && <div id={bodyId} className="px-3 pb-3 space-y-2 min-w-0">{children}</div>}
    </section>
  );
}
