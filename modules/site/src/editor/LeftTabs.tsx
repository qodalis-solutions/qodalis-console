import { useRef, type KeyboardEvent } from 'react';
import { tabId } from '@qodalis/console-kit';

export interface LeftTabsProps {
  tabs: ReadonlyArray<{ id: string; label: string }>;
  active: string;
  onChange: (id: string) => void;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix of the tabs' DOM ids (`tabId(idPrefix, id)`), so the panels can name their tab. */
  idPrefix: string;
}

/**
 * The two tabs at the top of the left column (Layers, Blocks) as a small segmented control: the selected one is a raised chip.
 * Roving tabindex; Left, Right, Home and End move to a tab and select it.
 */
export default function LeftTabs({ tabs, active, onChange, label, idPrefix }: LeftTabsProps) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const go = (id: string) => {
    onChange(id);
    refs.current.get(id)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex(tab => tab.id === active);
    let next = -1;
    if (e.key === 'ArrowRight') next = (at + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    go(tabs[next].id);
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex shrink-0 gap-0.5 rounded-lg bg-control p-0.5">
      {tabs.map(tab => {
        const on = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={el => {
              if (el) refs.current.set(tab.id, el);
              else refs.current.delete(tab.id);
            }}
            id={tabId(idPrefix, tab.id)}
            role="tab"
            type="button"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`h-6 flex-1 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'bg-surface-solid font-medium text-heading shadow-sm' : 'text-muted hover:text-text'}`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
