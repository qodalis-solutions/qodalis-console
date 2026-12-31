import { useI18n } from './i18n';
import { Icon } from './icons';

/** A small lock beside a sentence the server gave without its values (the person may not read flows). */
export default function MaskedMark() {
  const { t } = useI18n();
  const why = t('site.automations.masked');
  return <span role="img" aria-label={why} title={why} data-testid="masked-mark" className="inline-flex shrink-0 align-middle text-subtle"><Icon name="lock" className="h-3.5 w-3.5" /></span>;
}
