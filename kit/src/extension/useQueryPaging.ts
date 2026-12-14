import { useEffect } from 'react';
import { API_PAGE_SIZES, DEFAULT_PAGE_SIZE, clampPage } from '../components/paging';
import { useQueryParams } from './useQueryParams';

/**
 * A list's page and page size kept in the page's query (`?page=3&size=50`, 1-based `page`; a prefix keeps several
 * lists on one page apart: `revpage`, `revsize`), so a link or a reload shows the same rows. `page` is 0-based, as
 * `Pagination` takes it. A missing or invalid value is the first page and the default size; the default size and the
 * first page are left out of the URL. Changing the size goes back to the first page. Filters should drop `page` from
 * the query when they change.
 */
export function useQueryPaging({ prefix = '', sizes = API_PAGE_SIZES }: { prefix?: string; sizes?: readonly number[] } = {}) {
  const [params, setParams] = useQueryParams();
  const defaultSize = sizes.includes(DEFAULT_PAGE_SIZE) ? DEFAULT_PAGE_SIZE : sizes[0];
  const pageKey = `${prefix}page`;
  const sizeKey = `${prefix}size`;
  const rawPage = Number(params.get(pageKey));
  const rawSize = Number(params.get(sizeKey));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage - 1 : 0;
  const pageSize = sizes.includes(rawSize) ? rawSize : defaultSize;

  const setPage = (next: number) =>
    setParams(prev => {
      const out = new URLSearchParams(prev);
      if (next > 0) out.set(pageKey, String(next + 1));
      else out.delete(pageKey);
      return out;
    });
  const setPageSize = (size: number) =>
    setParams(prev => {
      const out = new URLSearchParams(prev);
      out.delete(pageKey);
      if (size !== defaultSize && sizes.includes(size)) out.set(sizeKey, String(size));
      else out.delete(sizeKey);
      return out;
    });
  return { page, pageSize, setPage, setPageSize, sizes };
}

/**
 * Moves a list back onto its last page when the rows shrank under the page in the URL (rows deleted, a link to a page
 * that is gone): call with the `total` of the loaded page, `undefined` while it loads.
 */
export function useClampPage(paging: { page: number; pageSize: number; setPage: (page: number) => void }, total: number | undefined) {
  const { page, pageSize, setPage } = paging;
  useEffect(() => {
    if (total === undefined || page === 0) return;
    const last = clampPage(page, total, pageSize);
    if (last !== page) setPage(last);
  }, [total, page, pageSize, setPage]);
}
