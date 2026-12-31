import { SparkleIcon } from './icons';
import { useI18n } from './i18n';
import type { MessageContext } from './api';

/**
 * What an empty conversation shows: what the assistant is, and a few questions to start with (they only read). A starter
 * is sent as typed text would be; the first one is about the page the person is on when the page published an item.
 */
export default function EmptyState({ page, disabled, onPick }: { page?: NonNullable<MessageContext['page']>; disabled: boolean; onPick(text: string): void }) {
  const { t } = useI18n();
  const starters = [
    ...(page ? [t('starter.page', { title: page.title })] : []),
    t('starter.installed'),
    t('starter.failed'),
    t('starter.settings'),
  ];
  return (
    <div className="flex flex-col items-center gap-4 px-4 py-8 text-center">
      <SparkleIcon width={24} height={24} className="text-accent" />
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-heading">{t('empty.title')}</h2>
        <p className="text-xs text-muted">{t('empty.hint')}</p>
      </div>
      <ul className="flex w-full max-w-xs flex-col gap-2">
        {starters.map(text => (
          <li key={text}>
            <button type="button" disabled={disabled} onClick={() => onPick(text)} className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-left text-xs text-text transition-colors enabled:hover:bg-control disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
