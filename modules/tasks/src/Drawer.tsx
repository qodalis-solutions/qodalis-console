import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { focusableIn, isSwipeLeft, useOverlayRoot, trapFocusTarget, useBodyScrollLock } from '@qodalis/console-kit';
import { useI18n } from './i18n';

/**
 * A panel from the right edge (a full-screen sheet on a phone) over the page: focus moves into it and stays there (Tab
 * cycles), Escape and a click on the backdrop close it, and focus returns to what had it. A dialog or menu opened from
 * inside it answers Escape and Tab first (they call preventDefault).
 */
export default function Drawer({ title, onClose, children, label }: { title: ReactNode; onClose: () => void; children: ReactNode; label: string }) {
  const overlay = useOverlayRoot();
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const latest = useRef(onClose);
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    latest.current = onClose;
  });
  useBodyScrollLock(true);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = focusableIn(panel.current).find(el => el.dataset.drawerClose === undefined) ?? panel.current;
    first?.focus({ preventScroll: true });
    // On `window`: the kit's dialogs listen on `document`, so they see the key first and mark it handled
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        latest.current();
      } else if (e.key === 'Tab') {
        const target = trapFocusTarget(focusableIn(panel.current), document.activeElement, e.shiftKey);
        if (target) {
          e.preventDefault();
          target.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end bg-overlay" onMouseDown={e => { if (e.target === e.currentTarget) latest.current(); }}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={titleId}
        tabIndex={-1}
        onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={e => {
          const start = touch.current;
          touch.current = null;
          // A swipe from the edge of the sheet closes it; text and scrolling inside do not
          if (start && start.x < 24 && isSwipeLeft({ x: start.x, y: start.y }, { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY })) latest.current();
        }}
        className="tasks-drawer-panel relative flex h-[100dvh] w-full flex-col border-border bg-popover shadow-2xl focus:outline-none sm:w-[min(56rem,92vw)] sm:border-l pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-start gap-3 border-b border-border px-4 py-3 sm:px-6">
          <h2 id={titleId} className="min-w-0 flex-1 text-sm font-medium text-muted">{title}</h2>
          <button
            type="button"
            data-drawer-close=""
            onClick={() => latest.current()}
            aria-label={t('tasks.close')}
            title={t('tasks.close')}
            className="-my-1 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-control-hover hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8 sm:w-8"
          >
            <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2 2l8 8M10 2l-8 8" /></svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    overlay,
  );
}
