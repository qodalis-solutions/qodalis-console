import type { FlowDefinition, FlowRunStep, RunStatus, StepStatus } from './types';

export const FINISHED: readonly RunStatus[] = ['completed', 'failed', 'cancelled', 'timed_out'];
export const isFinished = (status: RunStatus) => FINISHED.includes(status);
/** A run that has not ended can be cancelled; a failed or timed out one can be retried (spec section 9). */
export const canCancel = (status: RunStatus) => status === 'queued' || status === 'running' || status === 'waiting';
export const canRetry = (status: RunStatus) => status === 'failed' || status === 'timed_out';

/** The newest row (highest `seq`) of each node: a node visited again, or retried, shows its latest state. */
export function latestRowByNode(rows: readonly FlowRunStep[]): Map<string, FlowRunStep> {
  const latest = new Map<string, FlowRunStep>();
  for (const row of rows) {
    const seen = latest.get(row.nodeId);
    if (!seen || row.seq > seen.seq) latest.set(row.nodeId, row);
  }
  return latest;
}

/** What colours each node on the run's graph: the status of its latest row. A node with no row did not run. */
export function statusByNode(rows: readonly FlowRunStep[]): Record<string, StepStatus> {
  const out: Record<string, StepStatus> = {};
  for (const [nodeId, row] of latestRowByNode(rows)) out[nodeId] = row.status;
  return out;
}

/**
 * The edges the run went along: from each row that left through a port, the edge of that port; and the edges out of the
 * trigger (which has no row) to a node that has one.
 */
export function takenEdges(definition: FlowDefinition, rows: readonly FlowRunStep[]): Set<string> {
  const taken = new Set<string>();
  const ran = new Set(rows.map(r => r.nodeId));
  const left = new Set(rows.filter(r => r.port).map(r => `${r.nodeId}\n${r.port}`));
  const trigger = definition.nodes.find(n => n.type.startsWith('trigger.'))?.id ?? 'trigger';
  for (const edge of definition.edges) {
    if (edge.from === trigger) {
      if (ran.has(edge.to)) taken.add(edge.id);
    } else if (left.has(`${edge.from}\n${edge.port}`)) {
      taken.add(edge.id);
    }
  }
  return taken;
}

/** Milliseconds between two ISO times; null without a start or an end (a running run has none yet). */
export function durationOf(startedAt?: string, completedAt?: string): number | null {
  if (!startedAt || !completedAt) return null;
  const ms = Date.parse(completedAt) - Date.parse(startedAt);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

/** `120 ms`, `3.5 s`, `2 m 5 s`, `1 h 3 m`. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} m ${Math.floor(seconds % 60)} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
}

export interface Shown {
  text: string;
  /** The row held only the first 4 KB (`{ truncated: true, preview }`). */
  truncated: boolean;
}

/** A step's output that the server took from the cache: `cached: true` and the step has the option `cache` (the server traces it only then). */
export const isCached = (output: unknown, config: Record<string, unknown> | undefined): boolean =>
  !!output && typeof output === 'object' && (output as { cached?: unknown }).cached === true && !!config?.cache;

/** A row's input, output or error as text: JSON, or the preview of a value the server cut. */
export function shownValue(value: unknown): Shown {
  if (value && typeof value === 'object' && (value as { truncated?: unknown }).truncated === true && typeof (value as { preview?: unknown }).preview === 'string') {
    return { text: (value as { preview: string }).preview, truncated: true };
  }
  return { text: JSON.stringify(value, null, 2) ?? '', truncated: false };
}
