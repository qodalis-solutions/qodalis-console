import { apiFetch, ApiError } from './client';

export type CopyRole = 'all' | 'web' | 'worker';

/** One copy of the server as `GET /status/copies` lists it (contract 29.1). */
export interface CopyInfo {
  instanceId: string;
  /** The copy that answered. */
  self: boolean;
  role: CopyRole;
  version: string;
  startedAt: string;
  host: string;
  /** Seconds since the last heartbeat (0 for the copy that answered). */
  heartbeatAge: number;
  /** `id@version`. */
  plugins: string[];
  /** `null`: the plugin is not mounted in that copy. */
  runs: { jobs: boolean | null; flows: boolean | null; outbox: boolean | null; groups: string[] };
  /** The entries failing in that copy. */
  health?: Array<{ id: string; name: string; error?: string }>;
  /** CPU in percent of ONE core (it can exceed 100), the cores it is a share of (absent on an older copy) and memory in MB; `null` when the copy did not say. */
  status: { cpu: number | null; memory: number | null; cores?: number | null };
}

export type CopyProblemKind = 'no_consumer' | 'jobs_not_run' | 'flows_not_run' | 'outbox_not_run' | 'versions' | 'plugin_sets';

/** A problem the copies report together; `key` is `no_consumer:<group>` for a group, else the kind. */
export interface CopyProblem {
  kind: CopyProblemKind | string;
  key: string;
  title: string;
  detail: string;
  since: string;
}

export interface CopiesAnswer {
  instanceId: string;
  transport: string;
  heartbeatSeconds: number;
  keptSeconds: number;
  droppedHeartbeats: number;
  items: CopyInfo[];
  problems: CopyProblem[];
}

/** The copies, or `null` on a server without the route (404, 405, 501): its section is then absent. Other failures are thrown. */
export async function getCopies(): Promise<CopiesAnswer | null> {
  try {
    const answer = await apiFetch<Partial<CopiesAnswer>>('/api/v1/qcli/status/copies');
    if (!answer || !Array.isArray(answer.items)) return null;
    return { instanceId: '', transport: '', heartbeatSeconds: 15, keptSeconds: 120, droppedHeartbeats: 0, ...answer, items: answer.items, problems: Array.isArray(answer.problems) ? answer.problems : [] };
  } catch (err) {
    if (err instanceof ApiError && [404, 405, 501].includes(err.status)) return null;
    throw err;
  }
}

/** Like `getCopies`, but a person or a server that cannot answer (403, 5xx, network) leaves it absent too: the pages that only add copy names must still work. */
export const getCopiesQuietly = (): Promise<CopiesAnswer | null> => getCopies().catch(() => null);
