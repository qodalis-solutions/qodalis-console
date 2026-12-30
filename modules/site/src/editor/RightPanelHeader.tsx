import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { tabId } from '@qodalis/console-kit';
import { BlockIcon } from './blockIcons';

export interface RightTabItem {
  id: string;
  label: string;
  /** The tab holds something to fix: a dot, and this text names the tab for assistive technology. */
  errorLabel?: string;
}

export interface RightPanelHeaderProps {
  /** The block's type (its icon); absent for the page. */
  type?: string;
  /** The block's name, or "Page". */
  title: string;
  /** Read by assistive technology after the title (the page: "Page" is "Page settings" to them). */
  titleSuffix?: string;
  /** The block's type, or the page's name, muted under the title. */
  subtitle?: string;
  /** One muted line under the title (a block that declares a script says where it runs). */
  note?: string;
  /** "Read only" chip. */
  badge?: string;
  /** The tabs (a block); absent for the page. */
  tabs?: readonly RightTabItem[];
  active?: string;
  onChange?: (id: string) => void;
  /** Accessible name of the tab list. */
  label?: string;
  /** Prefix of the tabs' DOM ids (`tabId(idPrefix, id)`). */
  idPrefix?: string;
}

const PAGE_GLYPH: ReactNode = <path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />;

/**
 * The top of the right panel: the icon of the block in a tinted tile, its name and type, and the tabs as a segmented control.
 * Sticky: the panel (the scrolling ancestor) scrolls under it. Roving tabindex; arrows, Home and End move and select.
 */
export default function RightPanelHeader({ type, title, titleSuffix, subtitle, note, badge, tabs, active, onChange, label, idPrefix = 'edr' }: RightPanelHeaderProps) {
  const strip = useRef<HTMLDivElement>(null);
  const current = tabs?.some(tab => tab.id === active) ? active : tabs?.[0]?.id;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!tabs || !onChange) return;
    const at = Math.max(0, tabs.findIndex(tab => tab.id === current));
    const next = e.key === 'ArrowRight' ? (at + 1) % tabs.length : e.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    strip.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div data-testid="right-header" className="sticky top-0 z-10 -mx-1 space-y-2 bg-background px-1 pb-2">
      <header className="flex items-center gap-2.5">
        <span aria-hidden data-testid="right-tile" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {type ? <BlockIcon type={type} size={20} /> : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{PAGE_GLYPH}</svg>}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium leading-tight text-heading" title={title}>{title}{titleSuffix && <span className="sr-only"> {titleSuffix}</span>}</h2>
          {subtitle && <p className="truncate text-xs text-muted" data-testid="right-subtitle">{subtitle}</p>}
        </div>
        {badge && <span className="shrink-0 rounded-full bg-control px-2 py-0.5 text-[11px] text-muted" data-testid="right-badge">{badge}</span>}
      </header>
      {note && <p data-testid="right-note" className="text-xs text-muted">{note}</p>}
      {tabs && (
        <div ref={strip} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="grid w-full gap-0.5 rounded-lg bg-control p-0.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map(tab => {
            const on = tab.id === active;
            return (
              <button
                key={tab.id}
                id={tabId(idPrefix, tab.id)}
                role="tab"
                type="button"
                aria-selected={on}
                aria-label={tab.errorLabel}
                tabIndex={tab.id === current ? 0 : -1}
                onClick={() => onChange?.(tab.id)}
                className={`flex min-w-0 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'bg-primary font-medium text-on-primary' : 'text-muted hover:text-text'}`}
              >
                <span className="truncate">{tab.label}</span>
                {tab.errorLabel && <span aria-hidden data-testid={`tab-error-${tab.id}`} className="h-1.5 w-1.5 shrink-0 rounded-full bg-error" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
