import type { CopiesAnswer } from '../../api/copies';
import { useI18n } from '../../i18n';
import { consumersOf, copyNames } from './model';

/**
 * How many copies consume a group, and which ones (from the copies list, 29.1): the names in a tooltip and, with `list`, written under the
 * number. Without a copies list (an older server) it is the number alone.
 */
export default function ConsumerCopies({ group, consumers, copies, list = false }: { group: string; consumers: number; copies: CopiesAnswer | null; list?: boolean }) {
  const { t } = useI18n();
  const names = copyNames(copies?.items ?? []);
  const who = consumersOf(copies, group).map(c => names.get(c.instanceId) ?? c.host);
  const title = who.length > 0 ? t('copies.consumedBy', { copies: who.join(', ') }) : consumers === 0 && copies ? t('copies.consumedByNone') : undefined;
  return (
    <span className="inline-flex flex-col items-end" title={title} data-testid="consumer-copies">
      <span className="tabular-nums text-xs text-text">{consumers}</span>
      {list && who.length > 0 && <span className="flex flex-col items-end text-[11px] text-subtle">{who.map(name => <span key={name} className="max-w-[11rem] truncate" title={name}>{name}</span>)}</span>}
    </span>
  );
}
