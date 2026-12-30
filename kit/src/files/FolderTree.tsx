import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Tree, { type TreeNode } from '../components/Tree';
import { useStoredJson } from '../hooks/useStoredJson';
import { useTranslations } from '../i18n/translations';
import { FileIcon } from './FileIcon';
import { baseName, listDir, normalizePath, parentOf } from './api';
import messages from './messages';
import type { FsEntry, FsFetch, FsRoot } from './types';

const CHUNK = 100;

interface Level {
  items: FsEntry[];
  total: number;
  loading: boolean;
  /** The listing failed: the node shows no children and can be opened again. */
  failed?: boolean;
}

export interface FolderTreeProps {
  fetch: FsFetch;
  roots: readonly FsRoot[];
  /** The folder shown at the right (highlighted). */
  selected: string;
  onSelect: (path: string) => void;
  /** A folder to make visible: its ancestors are opened (and listed) when it changes. */
  reveal?: string;
  /** A new value lists every folder the tree has loaded again (after an upload or a server event). */
  refreshKey?: number;
  /** Where the open folders are remembered (per viewer). */
  storageKey?: string;
  onContextMenu?: (path: string, point: { x: number; y: number }) => void;
  label: string;
}

const isStringList = (value: unknown): string[] | undefined => (Array.isArray(value) && value.every(v => typeof v === 'string') ? (value as string[]) : undefined);

/** The folders from a root down to `path`, outermost first (`/a/b` → `/`, `/a`, `/a/b`). */
export function ancestorsOf(path: string): string[] {
  const out: string[] = [];
  let current = normalizePath(path);
  while (true) {
    out.unshift(current);
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return out;
}

/**
 * The folders of a server's file storage as a tree: roots as the top nodes, each level listed (folders only, 100 at a time with a
 * "more" row) when it is first opened. The open folders are remembered per viewer; `reveal` opens the way to a folder; the nodes keep
 * their identity (the path), so an open folder stays open when the tree is listed again.
 */
export function FolderTree({ fetch, roots, selected, onSelect, reveal, refreshKey = 0, storageKey = 'qd-files-open-folders', onContextMenu, label }: FolderTreeProps) {
  const { t } = useTranslations(messages);
  // null: the person never opened or closed anything, so the roots are open
  const [stored, setStored] = useStoredJson<string[] | null>(storageKey, value => (value === null ? null : isStringList(value)), null);
  const rootPaths = useMemo(() => roots.map(r => normalizePath(r.path)), [roots]);
  const open = useMemo(() => stored ?? rootPaths, [stored, rootPaths]);
  const setOpen = useCallback((update: (previous: string[]) => string[]) => setStored(prev => update(prev ?? rootPaths)), [setStored, rootPaths]);
  const [levels, setLevels] = useState<Record<string, Level>>({});
  const levelsRef = useRef(levels);
  const attempts = useRef(new Map<string, number>());
  useEffect(() => { levelsRef.current = levels; });
  const fetchRef = useRef(fetch);
  useEffect(() => { fetchRef.current = fetch; });

  /** `more`: the next chunk; `reload`: every chunk already shown, again (a folder opened with "more" keeps its length after a change). */
  const load = useCallback(async (path: string, mode: 'first' | 'more' | 'reload' = 'first') => {
    const have = levelsRef.current[path];
    if (have?.loading) return;
    const more = mode === 'more';
    const token = (attempts.current.get(path) ?? 0) + 1;
    attempts.current.set(path, token);
    setLevels(prev => ({ ...prev, [path]: { items: prev[path]?.items ?? [], total: prev[path]?.total ?? 0, loading: true } }));
    try {
      const firstPage = more && have ? Math.floor(have.items.length / CHUNK) + 1 : 1;
      const lastPage = mode === 'reload' && have ? Math.max(1, Math.ceil(have.items.length / CHUNK)) : firstPage;
      const items: FsEntry[] = [];
      let total = 0;
      for (let page = firstPage; page <= lastPage; page++) {
        const answer = await listDir(fetchRef.current, path, { page, size: CHUNK, kind: 'directory' });
        items.push(...answer.items);
        total = answer.total;
        if (answer.items.length < CHUNK) break;
      }
      if (attempts.current.get(path) !== token) return;
      setLevels(prev => ({ ...prev, [path]: { items: more ? [...(prev[path]?.items ?? []), ...items] : items, total, loading: false } }));
    } catch {
      if (attempts.current.get(path) !== token) return;
      setLevels(prev => ({ ...prev, [path]: { items: prev[path]?.items ?? [], total: prev[path]?.total ?? 0, loading: false, failed: true } }));
    }
  }, []);

  const openSet = useMemo(() => new Set(open), [open]);

  // Opened folders are listed (the remembered ones when the tree first shows, then every one the person or `reveal` opens)
  useEffect(() => {
    for (const path of open) if (!levelsRef.current[path]) void load(path);
  }, [open, load]);

  // The way to a folder
  useEffect(() => {
    if (!reveal) return;
    const way = ancestorsOf(reveal).slice(0, -1);
    const missing = way.filter(path => !openSet.has(path));
    if (missing.length) setOpen(prev => [...new Set([...prev, ...missing])]);
    // `openSet` changes with the person's own toggling: only a new `reveal` opens the way
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  // Listed again after a change: only the folders already loaded
  const seenRefresh = useRef(refreshKey);
  useEffect(() => {
    if (seenRefresh.current === refreshKey) return;
    seenRefresh.current = refreshKey;
    for (const path of Object.keys(levelsRef.current)) void load(path, 'reload');
  }, [refreshKey, load]);

  const nodes = useMemo(() => {
    const build = (path: string, name: string): TreeNode => {
      const level = levels[path];
      const children: TreeNode[] | undefined = level && (!level.loading || level.items.length > 0)
        ? [
          ...level.items.map(item => build(item.path, item.name)),
          ...(level.total > level.items.length
            ? [{ id: `more:${path}`, label: t('files.treeMore', { count: level.total - level.items.length }), data: { more: path } } satisfies TreeNode]
            : []),
        ]
        : undefined;
      return {
        id: path,
        label: name,
        icon: <span data-fs-path={path}><FileIcon kind="directory" size={16} /></span>,
        // Unknown until listed; a folder without folders inside drops its arrow
        hasChildren: !level || level.failed || level.items.length > 0 || level.total > 0,
        loading: !!level?.loading,
        children,
      };
    };
    return roots.map(root => build(normalizePath(root.path), root.name === root.path ? (root.path === '/' ? '/' : baseName(root.path)) : root.name));
  }, [roots, levels, t]);

  const expanded = openSet;

  return (
    <Tree
      label={label}
      nodes={nodes}
      expanded={expanded}
      selected={selected}
      onSelect={node => {
        const more = (node.data as { more?: string } | undefined)?.more;
        if (more) void load(more, 'more');
        else onSelect(node.id);
      }}
      onActivate={node => {
        const more = (node.data as { more?: string } | undefined)?.more;
        if (more) void load(more, 'more');
        else onSelect(node.id);
      }}
      onToggle={(node, opening) => {
        if (node.id.startsWith('more:')) return;
        setOpen(prev => (opening ? [...new Set([...prev, node.id])] : prev.filter(p => p !== node.id)));
        if (opening && (!levelsRef.current[node.id] || levelsRef.current[node.id].failed)) void load(node.id);
      }}
      onContextMenu={onContextMenu ? (node, point) => { if (!node.id.startsWith('more:')) onContextMenu(node.id, point); } : undefined}
    />
  );
}
