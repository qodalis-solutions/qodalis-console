import { useEffect, useState } from 'react';
import { getJobFilterSupport, supportsJobFilters } from './api';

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

/** Whether the server applies the job filters (search, status, tag, group) itself; null until it has answered. */
export function useJobFilterSupportState(): boolean | null {
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void loadAnnounced().then(filters => {
      if (live) setSupported(supportsJobFilters(filters));
    });
    return () => {
      live = false;
    };
  }, []);
  return supported;
}

/** Whether the server applies the job filters itself; false until it has answered. */
export function useJobFilterSupport(): boolean {
  return useJobFilterSupportState() === true;
}
