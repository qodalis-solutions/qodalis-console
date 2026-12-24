import type { FlowListItem, FlowTriggerSummary, RunStatus } from './types';

/** What the viewer may do (the plugin's permissions, spec section 10). */
export interface Abilities {
  read: boolean;
  edit: boolean;
  publish: boolean;
  run: boolean;
  admin: boolean;
  /** `flows:tasks`: works on the tasks of flows. */
  tasks: boolean;
}

export function abilities(hasPermission: (permission: string) => boolean): Abilities {
  return {
    read: hasPermission('flows:read'),
    edit: hasPermission('flows:edit'),
    publish: hasPermission('flows:publish'),
    run: hasPermission('flows:run'),
    admin: hasPermission('flows:admin'),
    tasks: hasPermission('flows:tasks'),
  };
}

/** The list's state column. `missing` wins; a flow never published is `draft` whatever its `enabled`. */
export type FlowState = 'missing' | 'draft' | 'enabled' | 'disabled';

export function stateOf(flow: Pick<FlowListItem, 'missing' | 'publishedVersion' | 'enabled'>): FlowState {
  if (flow.missing) return 'missing';
  if (!flow.publishedVersion) return 'draft';
  return flow.enabled ? 'enabled' : 'disabled';
}

export type TriggerKind = 'manual' | 'event' | 'schedule' | 'other';

/** `trigger.event` (or `event`) → `event`; a trigger type the Console does not know is `other`. */
export function triggerKind(trigger: FlowTriggerSummary | undefined): TriggerKind {
  const type = (trigger?.type ?? 'manual').replace(/^trigger\./, '');
  return type === 'manual' || type === 'event' || type === 'schedule' ? type : 'other';
}

export const TRIGGER_ICON: Record<TriggerKind, string> = { manual: '▶', event: '⚡', schedule: '⏱', other: '◇' };

/** Badge colour of a run status. */
export const STATUS_VARIANT: Record<RunStatus, 'success' | 'error' | 'info' | 'neutral'> = {
  queued: 'neutral',
  running: 'info',
  waiting: 'info',
  completed: 'success',
  failed: 'error',
  cancelled: 'neutral',
  timed_out: 'error',
};
