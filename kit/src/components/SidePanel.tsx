import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useComponentText } from './componentText';
import Modal from './Modal';
import { useOverlayRoot } from './overlay';
import { useIsPhone } from './select/useIsPhone';

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  /** Heading of the panel and its accessible name. */
  title: ReactNode;
  children: ReactNode;
  /** `md` (24rem, default) or `lg` (36rem). */
  width?: 'md' | 'lg';
  /** Buttons in the footer. */
  actions?: ReactNode;
}

const WIDTH = { md: 'w-[24rem]', lg: 'w-[36rem]' } as const;

/**
 * Details beside the page. On a wide screen: a panel fixed to the right edge (`role="complementary"`, named by its
 * title), not modal, so the page behind it stays usable; Escape inside it and its close button close it. On a phone:
 * a full-screen `Modal`.
 */
export default function SidePanel({ open, onClose, title, children, width = 'md', actions }: SidePanelProps) {
  const phone = useIsPhone();
  if (!open) return null;
  if (phone) return <Modal open onClose={onClose} title={title} size="full" actions={actions}>{children}</Modal>;
  return <Aside onClose={onClose} title={title} width={width} actions={actions}>{children}</Aside>;
}

function Aside({ onClose, title, width, actions, children }: Omit<SidePanelProps, 'open'> & { width: 'md' | 'lg' }) {
  const overlay = useOverlayRoot();
  const text = useComponentText();
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);

  // Focus moves into the panel when it opens and goes back to where it was when it closes
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    onClose();
  }

  return createPortal(
    <aside
      ref={panel}
      role="complementary"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`fixed top-0 right-0 bottom-0 z-40 flex flex-col max-w-full ${WIDTH[width]} bg-popover border-l border-border shadow-2xl focus:outline-none motion-safe:animate-fade-in`}
    >
      <div className="flex items-start gap-3 px-4 py-3 border-b border-border">
        <h2 id={titleId} className="flex-1 min-w-0 text-base font-semibold text-heading break-words">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={text('dialogClose')}
          title={text('dialogClose')}
          className="-mr-2 -my-1 w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 text-sm text-text">{children}</div>
      {actions && <div className="px-4 py-3 border-t border-border flex flex-wrap justify-end gap-2">{actions}</div>}
    </aside>,
    overlay,
  );
}
