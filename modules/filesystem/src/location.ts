import { useCallback, useMemo } from 'react';
import { normalizePath, readStored, useConsole, useQueryParams, writeStored, type FsKind, type FsSort } from '@qodalis/console-kit';

export type FilesView = 'table' | 'grid';

/** Everything the page keeps in its address: reloading or sharing the link shows the same folder, filter, order and preview. */
export interface FilesLocation {
  folder: string;
  q: string;
  /** The filter also looks in the folders below (`/search`). */
  deep: boolean;
  sort: FsSort;
  dir: 'asc' | 'desc';
  view: FilesView;
  kind: FsKind;
  hidden: boolean;
  /** The file shown in the preview. */
  open: string;
}

const SORTS: readonly FsSort[] = ['name', 'size', 'modified', 'type'];
const KINDS: readonly FsKind[] = ['all', 'file', 'directory', 'image', 'video', 'audio', 'font', 'document'];
const VIEW_KEY = 'qd-files-view';

export function storedView(): FilesView {
  return readStored(VIEW_KEY) === 'grid' ? 'grid' : 'table';
}

export function parseLocation(params: URLSearchParams): FilesLocation {
  const sort = params.get('sort') as FsSort;
  const kind = params.get('kind') as FsKind;
  const view = params.get('view');
  return {
    folder: normalizePath(params.get('path') || '/'),
    q: params.get('q') ?? '',
    deep: params.get('deep') === '1',
    sort: SORTS.includes(sort) ? sort : 'name',
    dir: params.get('dir') === 'desc' ? 'desc' : 'asc',
    view: view === 'grid' || view === 'table' ? view : storedView(),
    kind: KINDS.includes(kind) ? kind : 'all',
    hidden: params.get('hidden') === '1',
    open: params.get('open') ?? '',
  };
}

/** The folder in the extension's path (`/?path=/reports`); the root without one. */
export function folderOf(path: string): string {
  const query = path.split('#')[0].split('?')[1] ?? '';
  return normalizePath(new URLSearchParams(query).get('path') || '/');
}

/** The address of a folder, keeping the order and the filters of the kind (the view is the person's stored choice) (the text filter, the page and the preview are left behind). */
export function folderHref(loc: FilesLocation, folder: string): string {
  const out = new URLSearchParams();
  if (folder !== '/') out.set('path', folder);
  if (loc.sort !== 'name') out.set('sort', loc.sort);
  if (loc.dir !== 'asc') out.set('dir', loc.dir);
  if (loc.kind !== 'all') out.set('kind', loc.kind);
  if (loc.hidden) out.set('hidden', '1');
  const text = out.toString();
  return text ? `/?${text}` : '/';
}

/**
 * The page's place in the URL and the ways to change it. A folder change is a new history entry (Back returns to the previous
 * folder); the rest (filter, order, view, preview) replaces the current one. Changing the filter or the order goes back to page one.
 */
export function useFilesLocation() {
  const [params, setParams] = useQueryParams();
  const { navigate } = useConsole();
  const loc = useMemo(() => parseLocation(params), [params]);

  const patch = useCallback((changes: Partial<Record<keyof FilesLocation, string | boolean | null>>, options: { keepPage?: boolean } = {}) => {
    setParams(prev => {
      const out = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(changes)) {
        const name = key === 'folder' ? 'path' : key;
        if (value === null || value === '' || value === false || (name === 'sort' && value === 'name') || (name === 'dir' && value === 'asc')
          || (name === 'kind' && value === 'all') || (name === 'path' && value === '/')) out.delete(name);
        else out.set(name, value === true ? '1' : String(value));
      }
      if (!options.keepPage) out.delete('page');
      return out;
    });
  }, [setParams]);

  const setView = useCallback((view: FilesView) => {
    writeStored(VIEW_KEY, view);
    patch({ view }, { keepPage: true });
  }, [patch]);

  const setFolder = useCallback((folder: string) => navigate(folderHref(loc, normalizePath(folder))), [navigate, loc]);

  return { loc, patch, setView, setFolder };
}
