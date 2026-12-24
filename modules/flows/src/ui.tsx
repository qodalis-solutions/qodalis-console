import { useEffect, useState, type ReactNode } from 'react';
import { ButtonGroup, type ButtonGroupItem, type DropdownMenuItem } from '@qodalis/console-kit';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control enabled:hover:bg-control-hover text-text disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const PRIMARY_BUTTON = 'px-3 py-1.5 text-xs font-medium bg-primary enabled:hover:bg-primary-hover text-on-primary disabled:bg-control disabled:text-subtle rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const INPUT = 'w-full px-3 py-1.5 text-sm bg-control border border-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary/50 aria-[invalid=true]:border-error/60';

/** Controls above a table: wraps on phones. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

/** One line of text that truncates with an ellipsis (the full text in `title`) when the cell has no room. */
export function Trunc({ text, className = '', max = 'max-w-[14rem] xl:max-w-[22rem]' }: { text: string; className?: string; max?: string }) {
  return <span title={text} className={`block truncate ${max} ${className}`}>{text}</span>;
}

const WIDE = '(min-width: 640px)';

/** Whether the viewport is Tailwind's `sm` or wider (true without `matchMedia`, as in tests). */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof matchMedia === 'undefined' || matchMedia(WIDE).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const query = matchMedia(WIDE);
    const on = () => setWide(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return wide;
}

/** A line under a name, for the cells that hold the details of the columns hidden on a phone. */
export function MobileMeta({ children }: { children: ReactNode }) {
  if (useWide()) return null;
  return <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">{children}</div>;
}

const noEvent = { stopPropagation() {}, preventDefault() {} } as unknown as React.MouseEvent<HTMLButtonElement>;

/**
 * A row's actions: the segmented buttons from `sm` up; on a phone every action sits in the "⋯" menu, so the row
 * stays narrow and the menu is always in reach.
 */
export function RowActions({ label, items, overflow = [] }: { label: string; items: ButtonGroupItem[]; overflow?: DropdownMenuItem[] }) {
  const wide = useWide();
  if (items.length === 0 && overflow.length === 0) return null;
  const menu: DropdownMenuItem[] = [
    ...items.map(item => ({ key: item.key, label: item.label, tone: item.tone === 'danger' ? ('danger' as const) : ('default' as const), disabled: item.disabled || item.loading, title: item.title, onSelect: () => item.onClick(noEvent) })),
    ...overflow,
  ];
  return wide ? <ButtonGroup label={label} items={items} overflow={overflow} /> : <ButtonGroup label={label} items={[]} overflow={menu} />;
}

/** Offers `text` as a file download (the browser's save dialog or folder). */
export function downloadText(fileName: string, text: string, type = 'text/yaml'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
