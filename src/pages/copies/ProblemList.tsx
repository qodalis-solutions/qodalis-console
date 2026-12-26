import { Link } from 'react-router';
import Badge from '../../components/Badge';
import type { CopyProblem } from '../../api/copies';
import { useI18n } from '../../i18n';
import { problemPath, problemText } from './model';

/** The problems the copies report, each in words with a link to the group's page or to System → Server. */
export default function ProblemList({ problems, linkToSystem = true }: { problems: readonly CopyProblem[]; linkToSystem?: boolean }) {
  const { t, formatRelative } = useI18n();
  return (
    <ul className="divide-y divide-border" aria-label={t('copies.problems')}>
      {problems.map(p => {
        const text = problemText(p, t as never);
        const to = problemPath(p);
        const isGroup = to !== '/system/server';
        return (
          <li key={p.key} className="py-2 text-sm space-y-0.5" data-problem={p.key}>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Badge variant={p.kind === 'no_consumer' ? 'error' : 'warning'}>{p.kind === 'no_consumer' ? t('copies.levelError') : t('copies.levelWarning')}</Badge>
              <span className="text-text font-medium break-words">{text.title}</span>
              <span className="text-[11px] text-subtle">{t('copies.since', { time: formatRelative(p.since) })}</span>
            </div>
            {text.detail && <p className="text-xs text-muted break-words">{text.detail}</p>}
            {(isGroup || linkToSystem) && <Link to={to} className="inline-block text-xs text-accent hover:underline">{isGroup ? t('copies.openGroup') : t('copies.openSystem')}</Link>}
          </li>
        );
      })}
    </ul>
  );
}
