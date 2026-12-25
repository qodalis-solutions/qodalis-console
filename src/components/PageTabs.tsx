import type { KeyboardEvent } from 'react';

export interface PageTab<T extends string> {
  id: T;
  label: string;
}

/**
 * The tablist of a page (the tab itself is kept by the page, in the URL): arrow keys move between the tabs. `idPrefix`
 * names the tab and panel ids (`<prefix>-tab-<id>`, `<prefix>-panel-<id>`).
 */
export default function PageTabs<T extends string>({ tabs, active, label, idPrefix, onSelect }: { tabs: readonly PageTab<T>[]; active: T; label: string; idPrefix: string; onSelect: (id: T) => void }) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : tabs.length - 1;
    const next = tabs[(tabs.findIndex(x => x.id === active) + step) % tabs.length].id;
    onSelect(next);
    document.getElementById(`${idPrefix}-tab-${next}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 border-b border-border overflow-x-auto overscroll-x-contain" onKeyDown={onKey}>
      {tabs.map(item => (
        <button
          key={item.id}
          id={`${idPrefix}-tab-${item.id}`}
          type="button"
          role="tab"
          aria-selected={active === item.id}
          aria-controls={`${idPrefix}-panel-${item.id}`}
          tabIndex={active === item.id ? 0 : -1}
          onClick={() => onSelect(item.id)}
          className={`-mb-px shrink-0 whitespace-nowrap inline-flex items-center px-3 py-2 text-sm border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            active === item.id ? 'border-primary text-heading font-medium' : 'border-transparent text-muted hover:text-text'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
