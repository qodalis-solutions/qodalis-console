import { useEffect, useState } from 'react';
import { RUN_FILTER_JOB_STATE, RUN_FILTER_RUN_STATUS, getJobFilterSupport, supportsJobFilters } from './api';

let announced: Promise<string[]> | null = null;

/** Asked once per page load; the answer does not change while the server runs. */
function loadAnnounced(): Promise<string[]> {
  announced ??= getJobFilterSupport();
  return announced;
}

/** Forgets the answer (tests; a server that restarted with another version). */
export function resetJobFilterSupport(): void {
  announced = null;
}

/** What the server announces under `jobs.filters`; null until it has answered. */
export interface JobAnnouncements {
  /** Applies the job filters (search, status, tag, group) itself. */
  filters: boolean;
  /** Reads `runStatus` on the executions list. */
  runStatus: boolean;
  /** Reads `jobState` on the executions list. */
  jobState: boolean;
}

export function useJobAnnouncements(): JobAnnouncements | null {
  const [announcements, setAnnouncements] = useState<JobAnnouncements | null>(null);
  useEffect(() => {
    let live = true;
    void loadAnnounced().then(names => {
      if (live) setAnnouncements({ filters: supportsJobFilters(names), runStatus: names.includes(RUN_FILTER_RUN_STATUS), jobState: names.includes(RUN_FILTER_JOB_STATE) });
    });
    return () => {
      live = false;
    };
  }, []);
  return announcements;
}

/** Whether the server applies the job filters (search, status, tag, group) itself; null until it has answered. */
export function useJobFilterSupportState(): boolean | null {
  return useJobAnnouncements()?.filters ?? null;
}

/** Whether the server applies the job filters itself; false until it has answered. */
export function useJobFilterSupport(): boolean {
  return useJobFilterSupportState() === true;
}
