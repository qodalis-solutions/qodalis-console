import { Badge } from '@qodalis/console-kit';
import { useI18n, type Translate } from '../i18n';
import type { FlowActors, FlowTask, TaskPerson } from '../types';

export const personName = (person: TaskPerson | undefined): string | undefined => (typeof person === 'string' ? person : person?.name ?? person?.id);

/** Whether `person` is the signed-in user (by id or name). */
export const isMe = (person: TaskPerson | undefined, me: { id?: string; name?: string } | undefined) => {
  if (!person || !me) return false;
  if (typeof person === 'string') return person === me.id || person === me.name;
  return (!!person.id && person.id === me.id) || (!!person.name && person.name === me.name);
};

/** The actors as short lines: `Users: ann, bob`, `Groups: finance`, `Permission: x`; null when none is named. */
export function actorLines(actors: FlowActors | undefined, t: Translate): string[] | null {
  const lines = [
    ...(actors?.users?.length ? [t('flows.tasks.actors.users', { list: actors.users.join(', ') })] : []),
    ...(actors?.groups?.length ? [t('flows.tasks.actors.groups', { list: actors.groups.join(', ') })] : []),
    ...(actors?.permission ? [t('flows.tasks.actors.permission', { permission: actors.permission })] : []),
  ];
  return lines.length > 0 ? lines : null;
}

/** `open` becomes `claimed` while somebody holds it. */
export const stateKey = (task: Pick<FlowTask, 'status' | 'claimedBy'>) => (task.status === 'open' && task.claimedBy ? 'claimed' : task.status);

const VARIANT = { open: 'info', claimed: 'warning', completed: 'success', cancelled: 'neutral', expired: 'error' } as const;

export function TaskStateBadge({ task }: { task: Pick<FlowTask, 'status' | 'claimedBy'> }) {
  const { t } = useI18n();
  const key = stateKey(task);
  return <Badge variant={VARIANT[key]}>{t(`flows.tasks.status.${key}` as const)}</Badge>;
}
