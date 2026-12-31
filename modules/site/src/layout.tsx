import { DataTable } from '@qodalis/console-kit';
import type { ReactNode } from 'react';
import { useI18n } from './i18n';
import { relativeTime } from './timeView';
import { CARD, MobileMeta, Toolbar } from './ui';

/**
 * The one spacing system of the site screens.
 *  - `list`: lists and the Overview, at most 1200px; `form`: settings and forms, at most 880px. Left-aligned; the padding (16px on phones, 24px from `sm`) is the panel's.
 *  - A list screen is `Screen` > `ListToolbar` (button, search, filters, then one muted line) > the list, 16px apart; a form screen is cards 24px apart.
 *  - A card has 16px of padding (`Section` 20px) and a title with one line under it; a table row is at least 52px, cells 16px, centred.
 */
export const WIDTH = { list: 'max-w-[1200px]', form: 'max-w-[880px]' } as const;
export type ScreenWidth = keyof typeof WIDTH;
export const CARD_PADDING = 'p-4';
export const SETTINGS_PADDING = 'p-5';
export const ROW_MIN_HEIGHT = 'h-[52px]';

export function Screen({ width, gap, children }: { width: ScreenWidth; gap?: 'list' | 'sections'; children: ReactNode }) {
  const spacing = (gap ?? (width === 'list' ? 'list' : 'sections')) === 'list' ? 'space-y-4' : 'space-y-6';
  return <div data-screen={width} className={`w-full min-w-0 ${WIDTH[width]} ${spacing}`}>{children}</div>;
}

/** The controls above a list (the primary button first, then the search and the filters) and, under them, one muted line of help. */
export function ListToolbar({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="space-y-2">
      <Toolbar>{children}</Toolbar>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** A section's title with one muted line under it (used by the cards and by the sections that are lists). */
export function SectionHeader({ title, description, extra }: { title: string; description?: string; extra?: ReactNode }) {
  return (
    <header className="space-y-1">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {description && <p className="text-xs text-muted">{description}</p>}
      {extra}
    </header>
  );
}

/** A card of a screen: its title with one line under it, then the content. `settings` has the larger padding. */
export function Section({ title, description, settings = false, label, danger = false, children }: { title: string; description?: string; settings?: boolean; label?: string; danger?: boolean; children: ReactNode }) {
  return (
    <section aria-label={label ?? title} className={`${danger ? 'border border-error/40 rounded-xl' : CARD} ${settings ? SETTINGS_PADDING : CARD_PADDING} space-y-4`}>
      <SectionHeader title={title} description={description} />
      {children}
    </section>
  );
}

type TableProps<T> = Parameters<typeof DataTable<T>>[0];

/**
 * The kit's table as every site list shows it: a header row, rows at least 52px tall with a divider and a hover background, cells centred. The first column
 * carries the row height, so a row is never shorter than that whatever the other cells hold.
 */
export function ListTable<T>({ columns, ...rest }: TableProps<T>) {
  return (
    <DataTable<T>
      {...rest}
      rowClassName={() => 'hover:bg-control-hover transition-colors'}
      columns={columns.map((c, i) => ({ ...c, className: `${c.className ?? ''} align-middle ${i === 0 ? ROW_MIN_HEIGHT : ''}` }))}
    />
  );
}

/** The name column's cell: the name and its badges on one centred line (8px apart), then the phone's secondary line. */
export function NameCell({ children, meta }: { children: ReactNode; meta?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="inline-flex max-w-full items-center gap-2">{children}</div>
      {meta && <MobileMeta>{meta}</MobileMeta>}
    </div>
  );
}

/** "3 days ago" with the full date in a tooltip (the full date when it is older than a year). */
export function useRelative() {
  const { formatDate, locale, t } = useI18n();
  return (iso: string) => relativeTime(iso, Date.now(), locale, t('site.time.justNow')) ?? formatDate(iso);
}

/** The relative time with no fallback text: null when the date is older than a year (the caller shows the date itself). */
export function useRelativeOrNull() {
  const { locale } = useI18n();
  return (iso: string) => relativeTime(iso, Date.now(), locale);
}

export function RelTime({ iso, className = 'text-xs text-muted whitespace-nowrap' }: { iso: string; className?: string }) {
  const { formatDate } = useI18n();
  const ago = useRelative();
  return <time dateTime={iso} title={formatDate(iso)} className={className}>{ago(iso)}</time>;
}
