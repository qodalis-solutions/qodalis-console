import { useMemo } from 'react';
import { useApi, useAsync } from '@qodalis/console-kit';
import { getAllPages, getVersions, type PageSummary, type SiteVersion } from './api';

/** What the header and the Overview say about a site: its pages (every page, a site has at most 2000), the newest version and the pages changed since the last publish. */
export interface SiteStatus {
  /** `null` while loading (or when the pages could not be read). */
  pages: PageSummary[] | null;
  /** The newest version: `undefined` while loading, `null` when there is none. */
  version: SiteVersion | null | undefined;
  /** The pages with a saved revision newer than the published one (`state` is `changed`). */
  changed: PageSummary[];
  refresh: () => void;
}

export function useSiteStatus(siteId: string): SiteStatus {
  const api = useApi();
  const pages = useAsync(() => getAllPages(api, siteId), [api, siteId]);
  const versions = useAsync(() => getVersions(api, siteId, { page: 1, size: 1 }), [api, siteId]);
  const changed = useMemo(() => (pages.data ?? []).filter(p => p.state === 'changed'), [pages.data]);
  return {
    pages: pages.data ?? null,
    version: versions.data ? (versions.data.items[0] ?? null) : undefined,
    changed,
    refresh: () => {
      void pages.refresh();
      void versions.refresh();
    },
  };
}
