import { Badge, tagStyle } from '@qodalis/console-kit';
import { useI18n } from './i18n';
import { dayFormat, dueDays, dueState, initials, isDateOnly, PRIORITY_VARIANT } from './taskView';
import type { Label, Person, Priority, StatusRef, Task } from './types';

/** The colored dot of a status (its own color from the server, a quiet one without). */
export function StatusDot({ color }: { color: string | null }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${color ? '' : 'bg-subtle'}`} style={color ? { backgroundColor: color } : undefined} />;
}

export function StatusText({ status }: { status: StatusRef }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <StatusDot color={status.color} />
      <span className="truncate">{status.name}</span>
    </span>
  );
}

export function PriorityBadge({ priority, showNone = false }: { priority: Priority; showNone?: boolean }) {
  const { t } = useI18n();
  const variant = PRIORITY_VARIANT[priority];
  if (!variant) return showNone ? <span className="text-xs text-subtle">{t('tasks.priority.none')}</span> : null;
  return <Badge variant={variant}>{t(`tasks.priority.${priority}` as const)}</Badge>;
}

/** A person as a round badge with their initials (the color follows the name, the same everywhere). */
export function Avatar({ person, size = 'sm' }: { person: Person; size?: 'sm' | 'md' }) {
  return (
    <span
      title={person.name}
      aria-label={person.name}
      role="img"
      style={tagStyle(person.name)}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-semibold ${size === 'sm' ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs'}`}
    >
      {initials(person.name)}
    </span>
  );
}

/** Up to `max` avatars, then "+n". */
export function AvatarStack({ people, max = 3 }: { people: Person[]; max?: number }) {
  if (people.length === 0) return null;
  return (
    <span className="inline-flex items-center -space-x-1.5">
      {people.slice(0, max).map(p => <span key={p.id} className="rounded-full ring-2 ring-surface"><Avatar person={p} /></span>)}
      {people.length > max && <span className="ml-2 pl-1.5 text-[11px] text-muted">+{people.length - max}</span>}
    </span>
  );
}

export function LabelChip({ label }: { label: Pick<Label, 'name'> }) {
  return <span style={tagStyle(label.name)} className="inline-flex max-w-[9rem] items-center truncate rounded-full border px-2 py-0.5 text-[11px] leading-4">{label.name}</span>;
}

/** The due date in relative words ("tomorrow", "3 days ago"), in the warning colors when it is near or past. */
export function DueText({ task, className = '' }: { task: Pick<Task, 'dueAt' | 'completedAt'>; className?: string }) {
  const { t, formatRelative, formatDate, locale } = useI18n();
  const state = dueState(task);
  if (!task.dueAt || !state) return null;
  const tone = state === 'overdue' ? 'text-error' : state === 'soon' || state === 'today' ? 'text-warning' : 'text-muted';
  // A day without a time reads "today", "tomorrow", "3 days ago"; a time of day reads "in 2 hours"
  const words = isDateOnly(task.dueAt) ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(dueDays(task.dueAt), 'day') : formatRelative(task.dueAt);
  return (
    <time dateTime={task.dueAt} title={formatDate(task.dueAt, dayFormat(task.dueAt))} className={`inline-flex items-center gap-1 text-[11px] ${tone} ${className}`}>
      <span aria-hidden>⏱</span>
      <span className="sr-only">{t('tasks.field.due')}: </span>
      {words}
      {state === 'overdue' && <span className="sr-only"> ({t('tasks.due.overdue')})</span>}
    </time>
  );
}
