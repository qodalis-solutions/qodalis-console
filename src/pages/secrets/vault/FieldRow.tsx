import { useI18n } from '../../../i18n';

const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';
export const MASK = '••••••••';

/**
 * One value, masked: with Reveal and Copy for those who may, and while it is revealed the value, a countdown (`role=timer`)
 * and Hide. `label` names the row (`Reveal password`); `shown` is the revealed value or undefined.
 */
export function FieldRow({ label, shown, canReveal, onReveal, onCopy, onHide }: {
  label: string;
  shown?: { value: string; left: number };
  canReveal: boolean;
  onReveal: () => void;
  onCopy: () => void;
  onHide: () => void;
}) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={label} className="rounded-lg border border-border px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-24 shrink-0 text-xs text-muted break-words">{label}</span>
        {shown ? (
          <code className="flex-1 min-w-0 break-all font-mono text-xs text-heading bg-control border border-border rounded px-2 py-1 select-all whitespace-pre-wrap">{shown.value}</code>
        ) : (
          <span className="flex-1 min-w-0 font-mono text-xs text-subtle">{MASK}</span>
        )}
        {canReveal && (
          <span className="inline-flex gap-1.5 shrink-0">
            {shown
              ? <button type="button" className={SMALL} aria-label={t('vault.hideNamed', { name: label })} onClick={onHide}>{t('vault.hide')}</button>
              : <button type="button" className={SMALL} aria-label={t('vault.revealNamed', { name: label })} onClick={onReveal}>{t('secrets.reveal')}</button>}
            <button type="button" className={SMALL} aria-label={t('vault.copyNamed', { name: label })} onClick={onCopy}>{t('secrets.copy')}</button>
          </span>
        )}
      </div>
      {shown && <p role="timer" className="text-[11px] text-subtle">{t('vault.hiddenIn', { count: shown.left })}</p>}
    </div>
  );
}
