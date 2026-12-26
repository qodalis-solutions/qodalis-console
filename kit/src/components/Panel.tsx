import type { ReactNode } from 'react';

/** The card look of the overview pages: surface, border, rounded corners. */
export const CARD_CLASS = 'bg-surface border border-border rounded-xl';

/** A card with a title, controls at its right and content that never grows wider than the card. */
export default function Panel({ title, actions, children, className = '' }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
    return (
        <section aria-label={title} className={`${CARD_CLASS} p-4 min-w-0 space-y-3 ${className}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-heading">{title}</h3>
                {actions}
            </div>
            {children}
        </section>
    );
}
