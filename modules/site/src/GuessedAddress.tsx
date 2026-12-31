import { useI18n } from './i18n';
import { LINK } from './ui';

/** A quiet hint beside an address the Console worked out itself (a domain and no public address): where it comes from, and the way to set the real one. */
export default function GuessedAddress({ onOpen, className = '' }: { onOpen: () => void; className?: string }) {
  const { t } = useI18n();
  return (
    <p data-testid="address-guessed" className={`text-xs text-subtle ${className}`}>
      {t('site.address.guessed')} <button type="button" className={`${LINK} relative z-10`} onClick={onOpen}>{t('site.address.guessed.link')}</button>
    </p>
  );
}
