import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { API_PAGE_SIZES, DEFAULT_PAGE_SIZE, clampPage } from '@qodalis/console-kit';

/**
 * `useQueryPaging` of the kit for the Console's own pages, on react-router's search params: a list's page and size
 * live in the URL (`?page=3&size=50`, 1-based `page`; a `prefix` keeps several lists on one page apart). `page` is
 * 0-based, as `Pagination` takes it; the first page and the default size are left out of the URL. Changing the size
 * goes back to the first page; filters call `resetPage` (or drop `page` themselves) when they change.
 */
export function useSearchPaging({ prefix = '', sizes = API_PAGE_SIZES }: { prefix?: string; sizes?: readonly number[] } = {}) {
  const [params, setParams] = useSearchParams();
  const defaultSize = sizes.includes(DEFAULT_PAGE_SIZE) ? DEFAULT_PAGE_SIZE : sizes[0];
  const pageKey = `${prefix}page`;
  const sizeKey = `${prefix}size`;
  const rawPage = Number(params.get(pageKey));
  const rawSize = Number(params.get(sizeKey));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage - 1 : 0;
  const pageSize = sizes.includes(rawSize) ? rawSize : defaultSize;

  const setPage = (next: number) => setParams(prev => {
    const out = new URLSearchParams(prev);
    if (next > 0) out.set(pageKey, String(next + 1));
    else out.delete(pageKey);
    return out;
  }, { replace: true });
  const setPageSize = (size: number) => setParams(prev => {
    const out = new URLSearchParams(prev);
    out.delete(pageKey);
    if (size !== defaultSize && sizes.includes(size)) out.set(sizeKey, String(size));
    else out.delete(sizeKey);
    return out;
  }, { replace: true });
  return { page, pageSize, setPage, setPageSize, pageKey, sizes };
}

/** Moves a list back onto its last page when the rows shrank under the page in the URL; `total` is undefined while loading. */
export function useClampSearchPage(paging: { page: number; pageSize: number; setPage: (page: number) => void }, total: number | undefined) {
  const { page, pageSize, setPage } = paging;
  useEffect(() => {
    if (total === undefined || page === 0) return;
    const last = clampPage(page, total, pageSize);
    if (last !== page) setPage(last);
    // setPage is recreated on every render: the page, size and total decide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, page, pageSize]);
}
