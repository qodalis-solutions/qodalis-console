import type { ReactNode } from 'react';
import { Pagination, pageSlice } from '@qodalis/console-kit';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';

/**
 * A list the Console already holds (installed plugins, updates, dependencies), shown a page at a time under the
 * shared pager: page and size live in the URL under `prefix` (`modpage`, `modsize`) so several lists of a tab stay
 * apart. Nothing shows under a list that fits one page. `children` receives the rows of the page.
 */
export default function PagedList<T>({ rows, prefix, children }: { rows: readonly T[]; prefix: string; children: (page: T[]) => ReactNode }) {
  const paging = useSearchPaging({ prefix });
  useClampSearchPage(paging, rows.length);
  return (
    <>
      {children(pageSlice(rows, paging.page, paging.pageSize))}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={rows.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </>
  );
}
