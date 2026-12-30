import { useMenuBadge } from '../hooks/useMenuBadges';
import { useI18n } from '../i18n';

/**
 * A menu entry's text with the count of what waits in its module (`menuBadge`): a small pill, and for a screen reader the
 * whole sentence ("Tasks, 3 waiting"). 0 shows the text alone. `compact` (the sidebar's icon rail): the count sits on the icon.
 */
export function NavEntryText({ path, text, compact = false }: { path: string; text: string; compact?: boolean }) {
  const n = useMenuBadge(path);
  const { t } = useI18n();
  // The icon rail: the text only for a screen reader, the count a small pill on the icon (its link is `relative`)
  if (compact) {
    return (
      <>
        <span className="sr-only">{n > 0 ? t('nav.badgeLabel', { title: text, count: n }) : text}</span>
        {n > 0 && (
          <span aria-hidden className="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-primary px-1 py-px text-center text-[9px] font-semibold leading-none text-on-primary tabular-nums">{n > 99 ? '99+' : n}</span>
        )}
      </>
    );
  }
  if (n <= 0) return <>{text}</>;
  return (
    <>
      <span aria-hidden>{text}</span>
      <span className="sr-only">{t('nav.badgeLabel', { title: text, count: n })}</span>
      <span aria-hidden className="ml-auto min-w-5 rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none text-on-primary tabular-nums">{n > 99 ? '99+' : n}</span>
    </>
  );
}
