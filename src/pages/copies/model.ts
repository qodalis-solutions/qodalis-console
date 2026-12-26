import type { CopiesAnswer, CopyInfo, CopyProblem } from '../../api/copies';
import { groupPath } from '../../api/events';

/** A copy's name: its host, with the start of its id when another copy has the same host (two copies on one machine). */
export function copyNames(copies: readonly CopyInfo[]): Map<string, string> {
  const hosts = new Map<string, number>();
  for (const c of copies) hosts.set(c.host, (hosts.get(c.host) ?? 0) + 1);
  return new Map(copies.map(c => {
    const short = c.instanceId.length > 12 ? c.instanceId.slice(0, 8) : c.instanceId;
    return [c.instanceId, !c.host ? short : (hosts.get(c.host) ?? 0) > 1 ? `${c.host} · ${short}` : c.host];
  }));
}

/** The copies that consume a group, by their names. */
export const consumersOf = (answer: CopiesAnswer | null, group: string): CopyInfo[] => (answer?.items ?? []).filter(c => c.runs?.groups?.includes(group));

export type Translate = (key: never, params?: Record<string, string | number>) => string;

const KINDS = ['jobs_not_run', 'flows_not_run', 'outbox_not_run', 'versions', 'plugin_sets'] as const;

/** The group a `no_consumer:<group>` problem is about. */
export const problemGroup = (p: CopyProblem): string | null => (p.kind === 'no_consumer' && p.key.startsWith('no_consumer:') ? p.key.slice('no_consumer:'.length) : null);

/** A problem in the person's language; one this Console does not know is shown as the server wrote it. */
export function problemText(p: CopyProblem, t: (key: string, params?: Record<string, string | number>) => string): { title: string; detail: string } {
  const group = problemGroup(p);
  if (group !== null) return { title: t('copies.problemNoConsumer', { group }), detail: t('copies.problemNoConsumerDetail', { group }) };
  if ((KINDS as readonly string[]).includes(p.kind)) {
    // The versions and plugin sets are lists the server wrote: kept as they are
    return { title: t(`copies.problem_${p.kind}`), detail: p.kind === 'versions' || p.kind === 'plugin_sets' ? p.detail : t(`copies.problemDetail_${p.kind}`) };
  }
  return { title: p.title, detail: p.detail };
}

/** Where a problem leads: the group's page for a group, else System → Server. */
export const problemPath = (p: CopyProblem): string => {
  const group = problemGroup(p);
  return group !== null ? groupPath(group) : '/system/server';
};

export const roleKey = (role: string): 'role_all' | 'role_web' | 'role_worker' => (role === 'web' ? 'role_web' : role === 'worker' ? 'role_worker' : 'role_all');
