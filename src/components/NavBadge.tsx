import { useMenuBadge } from '../hooks/useMenuBadges';
import { useI18n } from '../i18n';

/**
 * A menu entry's text with the count of what waits in its module (`menuBadge`): a small pill, and for a screen reader the
 * whole sentence ("Tasks, 3 waiting"). 0 shows the text alone.
 */
export function NavEntryText({ path, text }: { path: string; text: string }) {
  const n = useMenuBadge(path);
  const { t } = useI18n();
  if (n <= 0) return <>{text}</>;
  return (
    <>
      <span aria-hidden>{text}</span>
      <span className="sr-only">{t('nav.badgeLabel', { title: text, count: n })}</span>
      <span aria-hidden className="ml-auto min-w-5 rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none text-on-primary tabular-nums">{n > 99 ? '99+' : n}</span>
    </>
  );
}
