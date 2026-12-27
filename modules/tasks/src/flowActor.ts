import type { Translate } from './i18n';
import type { Person } from './types';

/** The server names a flow in the people of a task `flow:<id>`, its name `Flow: <name>` (`Flow: (deleted)` when it is gone). */
const PREFIX = 'flow:';
const NAME_PREFIX = /^Flow:\s*/i;
const DELETED = '(deleted)';

export const isFlowPerson = (person: Pick<Person, 'id'> | null | undefined): boolean => !!person && person.id.startsWith(PREFIX);

/** The id of the flow behind a flow actor. */
export const flowIdOf = (person: Pick<Person, 'id'>): string => person.id.slice(PREFIX.length);

/** The flow's own name, without the server's English "Flow: " (undefined when the flow is deleted). */
export function flowNameOf(person: Pick<Person, 'name'>): string | undefined {
  const name = person.name.replace(NAME_PREFIX, '').trim();
  return name === '' || name === DELETED ? undefined : name;
}

/** "Flow: <name>" in the Console's language, "Flow (deleted)" for a flow that is gone; a person's own name otherwise. */
export function personText(person: Person, t: Translate): string {
  if (!isFlowPerson(person)) return person.name;
  const name = flowNameOf(person);
  return name === undefined ? t('tasks.flow.deleted') : t('tasks.flow.name', { name });
}
