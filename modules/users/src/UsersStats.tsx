import { ErrorState, SkeletonStatCards, StatCard, type AsyncResult } from '@qodalis/console-kit';
import { errorMessage, type Group, type User } from './api';
import { useI18n } from './i18n';
import type { UserStats } from './stats';

/** What the users page loads once: the figures of its cards, the groups for the user dialog, and (only without `/users/stats`) every user. */
export interface UsersData {
  /** The figures of the cards: from the server's `/users/stats`, or counted over every row for servers without it. */
  stats: UserStats;
  /** Every group (the user dialog's checklist, the group filter); null: they could not be read. */
  groups: Group[] | null;
  /** Every user, only for servers without `/users/stats`: the groups' member counts are counted from them. */
  users: User[] | null;
}

const GRID = 'grid grid-cols-2 lg:grid-cols-4 gap-4';

/**
 * The users page's statistics: users (disabled), active in 7 days (never signed in), signed in now (`sessions:read`) or
 * new in 30 days, and groups (custom). The cards stay while the data refreshes; a failure shows a compact error with
 * Retry, unless `hideError` (the users tab shows it already).
 */
export default function UsersStats({ source, hideError = false }: { source: AsyncResult<UsersData>; hideError?: boolean }) {
  const { t, formatNumber } = useI18n();
  const { data, loading, error, refetch } = source;

  if (!data) {
    if (loading) {
      return (
        <div className={GRID}>
          <SkeletonStatCards count={4} inRow label={t('users.statsLoading')} />
        </div>
      );
    }
    if (error && !hideError) {
      return <ErrorState compact title={t('users.statsError', { message: errorMessage(new Error(error)) })} onRetry={refetch} />;
    }
    return null;
  }

  const s = data.stats;
  return (
    <section aria-label={t('users.statistics')} className={GRID}>
      <StatCard label={t('users.tabUsers')} value={formatNumber(s.users)} sub={t('users.statDisabled', { count: s.disabled })} />
      <StatCard label={t('users.statActive')} value={formatNumber(s.active)} sub={t('users.statNeverSignedIn', { count: s.neverSignedIn })} />
      {s.sessions ? (
        <StatCard label={t('users.statSignedIn')} value={formatNumber(s.sessions.total)} sub={t('users.count', { count: s.sessions.users })} />
      ) : (
        <StatCard
          label={t('users.statNew')}
          value={formatNumber(s.created)}
          sub={t('users.statMustChange', { count: s.mustChangePassword })}
          subColor={s.mustChangePassword > 0 ? 'text-warning' : undefined}
        />
      )}
      {s.groups && (
        <StatCard label={t('users.tabGroups')} value={formatNumber(s.groups.total)} sub={t('users.statCustomGroups', { count: s.groups.custom })} />
      )}
    </section>
  );
}
