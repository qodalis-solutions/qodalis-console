import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Tooltip, copyText, useConsole } from '@qodalis/console-kit';
import { Icon } from './icons';

/** A small square button with an icon (its `label` is the accessible name and the tooltip). */
export const ICON_BUTTON = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition-colors enabled:hover:bg-control-hover enabled:hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** Copies `text` to the clipboard: an icon button with a tooltip that says "Copied" for two seconds after, and a toast when it fails. */
export function CopyButton({ text, label, done, failed }: { text: string; label: string; done: string; failed: string }) {
  const { notify } = useConsole();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const ok = await copyText(text);
    if (!ok) return void notify(failed, 'error');
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Tooltip content={() => <span>{copied ? done : label}</span>}>
      {describedBy => (
        <button type="button" aria-label={label} aria-describedby={describedBy} className={`${ICON_BUTTON} ${copied ? 'text-success' : ''}`} onClick={() => void copy()}>
          <Icon name={copied ? 'check' : 'copy'} />
          <span role="status" className="sr-only">{copied ? done : ''}</span>
        </button>
      )}
    </Tooltip>
  );
}

/** A disclosure row: a button with a chevron that turns, and the content under it while open (replaces the unstyled native one). */
export function Collapsible({ title, hint, open, onToggle, children }: { title: string; hint?: string; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-text transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="font-medium">{title}</span>
        {hint && <span className="ml-auto truncate text-xs text-muted">{hint}</span>}
      </button>
      {open && <div className="border-t border-border p-3">{children}</div>}
    </div>
  );
}
