import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { consoleUrl } from './consoleUrl';

/** Elements of a card's own content that handle their clicks themselves. */
const INTERACTIVE = 'a, button, input, select, textarea, [role="button"], [contenteditable]';

/**
 * A card that opens a page when clicked anywhere, but not when the click starts in (or on) an interactive element of
 * its content. Enter opens it from the keyboard; middle-click and Ctrl/Cmd+click open a new tab. Without `to` it is a
 * plain wrapper (a built-in card whose page the user may not open).
 */
export default function ClickableCard({ to, label, className = '', children }: {
  to?: string;
  /** The card's title: its accessible name. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  if (!to) return <div className={className}>{children}</div>;

  const insideInteractive = (e: MouseEvent<HTMLElement>) => {
    const target = e.target instanceof Element ? e.target.closest(INTERACTIVE) : null;
    return !!target && target !== e.currentTarget && e.currentTarget.contains(target);
  };
  const openInTab = () => window.open(consoleUrl(to), '_blank', 'noopener');

  // The click that ends a text selection made inside the card is not a click on it
  const endsSelection = (card: HTMLElement) => {
    const selection = window.getSelection?.();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    return card.contains(selection.anchorNode) || card.contains(selection.focusNode);
  };

  function onClick(e: MouseEvent<HTMLElement>) {
    if (e.defaultPrevented || insideInteractive(e) || endsSelection(e.currentTarget)) return;
    if (e.ctrlKey || e.metaKey) openInTab();
    else navigate(to!);
  }
  function onAuxClick(e: MouseEvent<HTMLElement>) {
    if (e.button !== 1 || insideInteractive(e)) return;
    e.preventDefault();
    openInTab();
  }
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' && e.target === e.currentTarget) navigate(to!);
  }

  return (
    <div
      role="link"
      tabIndex={0}
      aria-label={label}
      onClick={onClick}
      onAuxClick={onAuxClick}
      onKeyDown={onKeyDown}
      className={`${className} cursor-pointer rounded-xl transition-shadow hover:ring-1 hover:ring-primary/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60`}
    >
      {children}
    </div>
  );
}
