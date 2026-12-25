import Badge from '../../../components/Badge';
import type { EventGroup } from '../../../api/events';
import { useI18n } from '../../../i18n';

/** The state of a group as a badge that says it in words (Paused has its own mark besides the color). */
export function StateBadge({ state }: { state: EventGroup['state'] }) {
  const { t } = useI18n();
  return state === 'paused'
    ? <Badge variant="warning"><span aria-hidden>⏸ </span>{t('eventsQueues.statePaused')}</Badge>
    : <Badge variant="success">{t('eventsQueues.stateRunning')}</Badge>;
}
