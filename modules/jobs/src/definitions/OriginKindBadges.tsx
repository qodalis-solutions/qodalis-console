import { Badge } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import type { JobDto } from '../types';
import { originOf } from './api';

/** Where a job comes from (code, a file, made in the Console) and, for a runtime job, what it does. */
export default function OriginKindBadges({ job }: { job: Pick<JobDto, 'origin' | 'kind'> }) {
  const { t } = useI18n();
  const origin = originOf(job);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <Badge variant={origin === 'code' ? 'neutral' : origin === 'file' ? 'info' : 'success'}>{t(`definitions.origin.${origin}`)}</Badge>
      {job.kind && <Badge variant="neutral">{['command', 'http', 'flow'].includes(job.kind) ? t(`definitions.kind.${job.kind}` as never) : t('definitions.kind.badge', { kind: job.kind })}</Badge>}
    </div>
  );
}
