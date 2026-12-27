import { Badge, tagStyle } from '@qodalis/console-kit';
import { flowIdOf, flowNameOf, isFlowPerson, personText } from './flowActor';
import { useI18n } from './i18n';
import { consoleHref, DUE_FORMAT, dueState, dueWords, initials, PRIORITY_VARIANT } from './taskView';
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

/** The mark of a flow (a branching path) wherever a flow stands for a person. */
export function FlowIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  const { t } = useI18n();
  return (
    <svg role="img" aria-label={t('tasks.flow.icon')} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-accent ${className}`}>
      <circle cx="3.5" cy="3.5" r="1.75" /><circle cx="12.5" cy="12.5" r="1.75" /><circle cx="12.5" cy="3.5" r="1.75" />
      <path d="M3.5 5.25v2.5a2 2 0 0 0 2 2h5M12.5 5.25v5.5" />
    </svg>
  );
}

/** A person's name; a flow as "Flow: <name>" with the flow icon and a link to the flow (no link once the flow is deleted). */
export function PersonName({ person, className = '' }: { person: Person; className?: string }) {
  const { t } = useI18n();
  if (!isFlowPerson(person)) return <span className={className}>{person.name}</span>;
  const name = flowNameOf(person);
  const text = personText(person, t);
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${className}`}>
      <FlowIcon />
      {name === undefined ? <span className="truncate">{text}</span> : <a className="truncate text-accent underline" href={consoleHref(`/x/flows/${encodeURIComponent(flowIdOf(person))}`)}>{text}</a>}
    </span>
  );
}

/** A person as a round badge with their initials (the color follows the name, the same everywhere); a flow has the flow icon. */
export function Avatar({ person, size = 'sm' }: { person: Person; size?: 'sm' | 'md' }) {
  if (isFlowPerson(person)) {
    return (
      <span title={person.name} className={`inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-control ${size === 'sm' ? 'h-6 w-6' : 'h-8 w-8'}`}>
        <FlowIcon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </span>
    );
  }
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

/** The due day in whole-day words ("today", "tomorrow", "3 days ago"), in the warning colors when it is near or past; the title is the date. */
export function DueText({ task, className = '' }: { task: Pick<Task, 'dueAt' | 'completedAt'> & { status?: { category: string } }; className?: string }) {
  const { t, formatDate, locale } = useI18n();
  const state = dueState(task);
  if (!task.dueAt || !state) return null;
  const tone = state === 'overdue' ? 'text-error' : state === 'soon' || state === 'today' ? 'text-warning' : 'text-muted';
  const words = dueWords(task.dueAt, locale);
  return (
    <time dateTime={task.dueAt} title={t('tasks.due.on', { date: formatDate(task.dueAt, DUE_FORMAT) })} className={`inline-flex items-center gap-1 text-[11px] ${tone} ${className}`}>
      <span aria-hidden>⏱</span>
      <span className="sr-only">{t('tasks.field.due')}: </span>
      {words}
      {state === 'overdue' && <span className="sr-only"> ({t('tasks.due.overdue')})</span>}
    </time>
  );
}
