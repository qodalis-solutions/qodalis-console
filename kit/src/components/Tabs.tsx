import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useComponentText } from './componentText';

export interface TabsItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shows a close button; a middle click and Delete close it too. */
  closable?: boolean;
  /** Unsaved changes: a dot after the label. */
  dirty?: boolean;
}

/** The DOM id of a tab: `<prefix>-tab-<id>` (a panel names its tab with `aria-labelledby={tabId(prefix, id)}`). */
export function tabId(prefix: string, id: string): string {
  return `${prefix}-tab-${id}`;
}

export interface TabsProps {
  tabs: readonly TabsItem[];
  /** The id of the selected tab. */
  active: string;
  onChange: (id: string) => void;
  onClose?: (id: string) => void;
  /** A double click or F2 turns the label into a field; Enter commits the new title (the focus returns to the tab). */
  onRename?: (id: string, title: string) => void;
  /** The id of the tab being renamed, to start the rename from outside (a tab's menu); `null` for none. Without it the strip keeps the state itself. */
  renaming?: string | null;
  /** The rename started (`id`, by a double click, F2 or the caller) or ended (`null`: committed or cancelled). */
  onRenamingChange?: (id: string | null) => void;
  /** Shows a "+" button after the tabs. */
  onAdd?: () => void;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix of the tabs' DOM ids (`tabId(idPrefix, id)`); unique per strip by default (`useId`), give one when a panel needs `aria-labelledby`. */
  idPrefix?: string;
}

/**
 * A strip of tabs (`role="tablist"`; each tab's DOM id is `tabId(idPrefix, id)`, the caller renders the panel with
 * `aria-labelledby`). Roving tabindex: Left, Right, Home and End move to a tab and select it. Closable tabs close with
 * their button, a middle click or Delete; the focus then moves to the tab that becomes active. A double click or F2
 * renames a tab when `onRename` is given (`renaming` / `onRenamingChange` let a menu start it); the focus returns to
 * the tab afterwards. The strip scrolls sideways when the tabs do not fit.
 */
export default function Tabs({ tabs, active, onChange, onClose, onRename, renaming: renamingProp, onRenamingChange, onAdd, label, idPrefix }: TabsProps) {
  const text = useComponentText();
  const generated = useId();
  const prefix = idPrefix ?? generated;
  const strip = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const [ownRenaming, setOwnRenaming] = useState<string | null>(null);
  const renaming = renamingProp !== undefined ? renamingProp : ownRenaming;
  // The tab that is tabbable: the selected one, or the first when the selection is not among the tabs
  const current = tabs.some(t => t.id === active) ? active : tabs[0]?.id;
  // Where the focus goes once the render it waits for is done: a tab that is back after a rename, or the active tab after a close
  const pending = useRef<{ kind: 'tab'; id: string } | { kind: 'closed'; id: string } | null>(null);

  // The selected tab is kept in view, whole (with its close button), when the strip scrolls: a new tab at the far end, a tab picked by shortcut
  useEffect(() => {
    const el = current ? refs.current.get(current) : undefined;
    const box = strip.current;
    if (!el || !box) return;
    const holder = el.parentElement ?? el;
    const left = holder.offsetLeft;
    const right = left + holder.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left - 8);
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth + 8;
  }, [current, tabs.length]);

  // Which ends have more tabs hidden: a fade and an arrow show there
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const box = strip.current;
    if (!box) return;
    const start = box.scrollLeft > 1;
    const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
    setEdges(prev => (prev.start === start && prev.end === end ? prev : { start, end }));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const box = strip.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const scrollBy = (direction: -1 | 1) => strip.current?.scrollBy?.({ left: direction * Math.max(120, (strip.current?.clientWidth ?? 0) * 0.6), behavior: 'smooth' });

  useLayoutEffect(() => {
    const wait = pending.current;
    if (!wait) return;
    if (wait.kind === 'tab') {
      const el = refs.current.get(wait.id);
      if (!el) return;
      el.focus();
      pending.current = null;
    } else if (!tabs.some(t => t.id === wait.id)) {
      pending.current = null;
      if (current) refs.current.get(current)?.focus();
    } else if (document.activeElement && document.activeElement !== document.body) {
      // The close was not carried out (a confirmation, say) and the focus is somewhere on purpose
      pending.current = null;
    }
  });

  function setRenaming(id: string | null) {
    if (renamingProp === undefined) setOwnRenaming(id);
    onRenamingChange?.(id);
  }

  function close(id: string) {
    pending.current = strip.current?.contains(document.activeElement) ? { kind: 'closed', id } : null;
    onClose?.(id);
  }

  function go(id: string) {
    onChange(id);
    refs.current.get(id)?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const tab = tabs[index];
    let target = -1;
    if (e.key === 'ArrowRight') target = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') target = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = tabs.length - 1;
    else if (e.key === 'Delete' && tab.closable && onClose) {
      e.preventDefault();
      close(tab.id);
      return;
    } else if (e.key === 'F2' && onRename) {
      e.preventDefault();
      setRenaming(tab.id);
      return;
    }
    if (target < 0) return;
    e.preventDefault();
    go(tabs[target].id);
  }

  function startRename(tab: TabsItem) {
    if (onRename) setRenaming(tab.id);
  }

  // `refocus`: the rename ended with a key, so the tab gets the focus back (not when the focus left on its own)
  function finish(tab: TabsItem, title: string | null, refocus: boolean) {
    const next = title?.trim();
    if (refocus) pending.current = { kind: 'tab', id: tab.id };
    setRenaming(null);
    if (next && next !== tab.label) onRename?.(tab.id, next);
  }

  const arrow = 'absolute top-0 bottom-0 z-10 w-7 inline-flex items-center justify-center text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary';
  return (
    <div className="relative min-w-0">
    {edges.start && (
      <>
        <span aria-hidden className="pointer-events-none absolute left-0 top-0 bottom-0 w-10 z-[5] bg-gradient-to-r from-background to-transparent" />
        <button type="button" tabIndex={-1} aria-label={text('tabsScrollLeft')} title={text('tabsScrollLeft')} onClick={() => scrollBy(-1)} className={`${arrow} left-0`}><span aria-hidden>‹</span></button>
      </>
    )}
    {edges.end && (
      <>
        <span aria-hidden className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 z-[5] bg-gradient-to-l from-background to-transparent" />
        <button type="button" tabIndex={-1} aria-label={text('tabsScrollRight')} title={text('tabsScrollRight')} onClick={() => scrollBy(1)} className={`${arrow} right-0`}><span aria-hidden>›</span></button>
      </>
    )}
    <div ref={strip} onScroll={measure} role="tablist" aria-label={label} className="flex items-stretch gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab, index) => {
        const on = tab.id === active;
        const showClose = tab.closable && onClose;
        return (
          <div
            key={tab.id}
            className={`group shrink-0 inline-flex items-center border-b-2 -mb-px ${on ? 'border-primary' : 'border-transparent'}`}
          >
            {renaming === tab.id ? (
              <RenameField
                initial={tab.label}
                label={tab.label}
                onCommit={(title, refocus) => finish(tab, title, refocus)}
                onCancel={() => finish(tab, null, true)}
              />
            ) : (
              <button
                ref={el => { if (el) refs.current.set(tab.id, el); else refs.current.delete(tab.id); }}
                id={tabId(prefix, tab.id)}
                role="tab"
                type="button"
                aria-selected={on}
                tabIndex={tab.id === current ? 0 : -1}
                onClick={() => onChange(tab.id)}
                onDoubleClick={() => startRename(tab)}
                onAuxClick={e => { if (e.button === 1 && showClose) { e.preventDefault(); close(tab.id); } }}
                onMouseDown={e => { if (e.button === 1 && showClose) e.preventDefault(); }}
                onKeyDown={e => onKeyDown(e, index)}
                className={`inline-flex items-center gap-1.5 max-w-[14rem] ${showClose ? 'pl-3 pr-1' : 'px-3'} py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  on ? 'text-heading font-medium' : 'text-muted hover:text-text'
                }`}
              >
                {tab.icon && <span aria-hidden className="inline-flex shrink-0">{tab.icon}</span>}
                <span className="truncate">{tab.label}</span>
                {tab.dirty && (
                  <>
                    <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                    <span className="sr-only">{text('tabUnsaved')}</span>
                  </>
                )}
              </button>
            )}
            {showClose && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={text('tabClose', { name: tab.label })}
                title={text('tabClose', { name: tab.label })}
                onClick={() => close(tab.id)}
                className="mr-1 w-6 h-6 shrink-0 inline-flex items-center justify-center rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <svg aria-hidden width="10" height="10" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d="M2 2l8 8M10 2l-8 8" />
                </svg>
              </button>
            )}
          </div>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label={text('tabNew')}
          title={text('tabNew')}
          className="shrink-0 self-center mx-1 w-7 h-7 inline-flex items-center justify-center rounded text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M6 1.5v9M1.5 6h9" />
          </svg>
        </button>
      )}
    </div>
    </div>
  );
}

function RenameField({ initial, label, onCommit, onCancel }: {
  initial: string;
  label: string;
  /** `refocus` is false when the field lost the focus by itself. */
  onCommit: (title: string, refocus: boolean) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const [draft, setDraft] = useState(initial);
  useEffect(() => { input.current?.select(); }, []);
  const finish = (fn: () => void) => { if (!done.current) { done.current = true; fn(); } };
  return (
    <input
      ref={input}
      autoFocus
      aria-label={label}
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => finish(() => onCommit(draft, false))}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); finish(() => onCommit(draft, true)); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(onCancel); }
      }}
      className="mx-2 my-1 w-32 px-1.5 py-0.5 text-sm rounded border border-border bg-control text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    />
  );
}
