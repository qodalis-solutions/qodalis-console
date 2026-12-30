import './styles.css';
import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import {
  ContextMenu, EmptyState, ErrorState, FolderTree, MENU_SEPARATOR, Modal, NewFolderDialog, PageHeader, Pagination, SearchBox, Select, SkeletonTable, Switch,
  DropdownMenu, baseName, createFolder, formatBytes, defineExtension, errorCode, downloadResponse, listRoots, normalizePath, parentOf, pathIn, rootOf, statEntry,
  transferFiles, useCan, useClampPage, useConfirm, useConsole, useFsListing, useIsPhone, useLiveReload, useQueryPaging, useTranslations, zipResponse,
  type DropdownMenuItem, type FsEntry, type FsRoot, type FsSort, type MenuEntry,
} from '@qodalis/console-kit';
import Breadcrumb from './Breadcrumb';
import Details from './Details';
import { DeleteDialog, DestinationDialog, NewFileDialog, RenameDialog } from './Dialogs';
import { DRAG_TYPE, FileGrid, FileTable, type ViewProps } from './FileViews';
import { fsChangeAffects } from './fsChanges';
import { BLOB_LIMIT, TooLargeToSave, saveToDisk } from './saveToDisk';
import { folderOf, useFilesLocation } from './location';
import { messages } from './messages';
import Preview from './Preview';
import { SERVER_PLUGIN } from './serverPlugin';
import UploadPanel, { ConflictDialog } from './UploadPanel';
import { filesFromDrop, filesFromInput, useUploads } from './uploads';

export { folderOf };

type Notice = { tone: 'info' | 'error'; text: string };
type Menu = { entry: FsEntry; point: { x: number; y: number } };
type Destination = { action: 'move' | 'copy'; paths: string[] };

const SMALL = 'px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const NEUTRAL = `${SMALL} bg-control hover:bg-control-hover text-text`;
const PRIMARY = `${SMALL} bg-primary/20 hover:bg-primary/30 text-accent`;

/**
 * The entry of the open path, kept while the path stays open: it comes from the page's rows or a `stat`, and a refresh, a rename or a
 * save that moves it off the page does not drop it (the preview, and the text being edited in it, stay). `gone`: the server says it is
 * not there any more (renamed or deleted by someone else).
 */
function useEntryOf(fetch: Parameters<typeof statEntry>[0], path: string, rows: readonly FsEntry[]): { entry: FsEntry | undefined; gone: boolean } {
  const [fetched, setFetched] = useState<{ path: string; entry: FsEntry | null; gone: boolean } | null>(null);
  const [kept, setKept] = useState<FsEntry | undefined>();
  const inRows = path ? rows.find(r => r.path === path) : undefined;
  useEffect(() => {
    if (!path || inRows) return;
    let stale = false;
    statEntry(fetch, path).then(
      entry => { if (!stale) setFetched({ path, entry, gone: false }); },
      error => { if (!stale) setFetched({ path, entry: null, gone: (error as { status?: number } | null)?.status === 404 }); },
    );
    return () => { stale = true; };
  }, [fetch, path, inRows]);
  const known = inRows ?? (fetched?.path === path ? fetched.entry ?? undefined : undefined);
  if (known && kept !== known) setKept(known);
  const entry = known ?? (kept?.path === path ? kept : undefined);
  return { entry, gone: !inRows && fetched?.path === path && fetched.gone };
}

/** The server's files: folders and files in a table or a grid, previews, editing, uploads, moves, copies and deletes. */
function FilesPage() {
  const { t, formatNumber } = useTranslations(messages);
  const { fetch } = useConsole();
  const phone = useIsPhone();
  const permission = useCan('files:write');
  const { confirm, dialog: confirmDialog } = useConfirm();
  const { loc, patch, setView, setFolder } = useFilesLocation();
  const paging = useQueryPaging();

  const [roots, setRoots] = useState<FsRoot[] | null>(null);
  const [rootsError, setRootsError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    listRoots(fetch).then(r => { if (!stale) { setRoots(r); setRootsError(null); } }, e => { if (!stale) setRootsError(e); });
    return () => { stale = true; };
  }, [fetch, attempt]);

  const root = roots ? rootOf(roots, loc.folder) : undefined;
  const canWrite = permission && root?.writable !== false;

  // Listing
  const [refreshKey, setRefreshKey] = useState(0);
  const [treeKey, setTreeKey] = useState(0);
  const refresh = useCallback(() => { setRefreshKey(k => k + 1); setTreeKey(k => k + 1); }, []);
  const listing = useFsListing(fetch, loc.folder, {
    page: paging.page + 1, size: paging.pageSize, q: loc.q, sort: loc.sort, dir: loc.dir, kind: loc.kind, hidden: loc.hidden,
  }, { search: loc.deep, refreshKey });
  const rows = listing.items;
  useClampPage(paging, listing.initial || listing.loading ? undefined : listing.total);
  const folderRef = useRef(loc.folder);
  useEffect(() => { folderRef.current = loc.folder; });
  // Changed by someone else (another tab, the terminal, MCP): list again, keeping the rows until the answer
  useLiveReload('fs:changed', refresh, { filter: event => fsChangeAffects(folderRef.current, event) });

  // Selection (cleared when the rows change under it: another folder, filter, page or order)
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const rowsKey = `${loc.folder}|${loc.q}|${loc.deep}|${loc.kind}|${loc.hidden}|${loc.sort}|${loc.dir}|${paging.page}|${paging.pageSize}`;
  const [seenKey, setSeenKey] = useState(rowsKey);
  if (seenKey !== rowsKey) { setSeenKey(rowsKey); setSelection(new Set()); }
  const anchor = useRef<string | null>(null);
  const [focusedPath, setFocusedPath] = useState<string | undefined>();
  const selected = rows.filter(r => selection.has(r.path));
  const targets = (entry: FsEntry) => (selection.has(entry.path) ? selected : [entry]);

  function toggle(entry: FsEntry, range: boolean) {
    // The anchor is read now: the updater runs later, after it moved to this entry
    const anchorPath = anchor.current;
    setSelection(prev => {
      const next = new Set(prev);
      const from = anchorPath ? rows.findIndex(r => r.path === anchorPath) : -1;
      const to = rows.findIndex(r => r.path === entry.path);
      if (range && from >= 0 && to >= 0) {
        for (const r of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(r.path);
      } else if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      return next;
    });
    anchor.current = entry.path;
  }
  const toggleAll = () => setSelection(prev => (rows.length > 0 && rows.every(r => prev.has(r.path)) ? new Set() : new Set(rows.map(r => r.path))));

  // Dialogs and panels
  const [notice, setNotice] = useState<Notice | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [rename, setRename] = useState<FsEntry | null>(null);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [removal, setRemoval] = useState<FsEntry[] | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [newFile, setNewFile] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [details, setDetails] = useState<FsEntry | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [reveal, setReveal] = useState<string | undefined>();
  const [dropping, setDropping] = useState(false);

  // The file whose text has unsaved changes stays open while the URL says otherwise (Back, a link): the person is asked first
  const [dirtyPath, setDirtyPath] = useState<string | null>(null);
  const openPath = loc.open || dirtyPath || '';
  const { entry: previewEntry, gone: previewGone } = useEntryOf(fetch, openPath, rows);
  const askingLeave = useRef(false);
  useEffect(() => {
    if (!dirtyPath || loc.open === dirtyPath || askingLeave.current) return;
    askingLeave.current = true;
    void confirm({ title: t('filesystem.leaveEditTitle'), message: t('filesystem.unsavedMessage', { name: baseName(dirtyPath) }), confirmLabel: t('filesystem.discard'), cancelLabel: t('filesystem.keepEditing'), tone: 'danger' }).then(discard => {
      askingLeave.current = false;
      if (discard) setDirtyPath(null);
      else patch({ open: dirtyPath }, { keepPage: true });
    });
  }, [dirtyPath, loc.open, confirm, patch, t]);

  // Uploads
  const uploads = useUploads(fetch, refresh, undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  useEffect(() => { folderInput.current?.setAttribute('webkitdirectory', ''); }, []);
  const [uploadFolder, setUploadFolder] = useState(loc.folder);
  const startUpload = (folder: string) => { setUploadFolder(folder); fileInput.current?.click(); };

  async function download(entries: readonly FsEntry[]) {
    try {
      if (entries.length === 1 && entries[0].type === 'file') await saveToDisk(() => downloadResponse(fetch, entries[0].path), entries[0].name, entries[0].size);
      else {
        const name = entries.length === 1 ? `${entries[0].name}.zip` : 'files.zip';
        await saveToDisk(() => zipResponse(fetch, entries.map(e => e.path), entries.length === 1 ? name : undefined), name);
      }
    } catch (e) {
      if (e instanceof TooLargeToSave) setNotice({ tone: 'error', text: t('filesystem.downloadTooLarge', { size: formatBytes(e.size, formatNumber), limit: formatBytes(BLOB_LIMIT, formatNumber) }) });
      else setNotice({ tone: 'error', text: t('filesystem.downloadFailed', { message: e instanceof Error ? e.message : '' }) });
    }
  }

  async function runTransfer(action: 'move' | 'copy', paths: string[], to: string) {
    let results = await transferFiles(fetch, action, paths, to);
    // A copy onto a taken name is numbered by the server (`a (2).txt`); only a move can find the name taken
    const exists = action === 'move' ? results.filter(r => r.code === 'exists').map(r => r.from ?? '') : [];
    if (exists.length > 0 && await confirm({
      title: t('filesystem.replaceTitle'), tone: 'danger', confirmLabel: t('filesystem.replace'),
      message: t('filesystem.replaceMessage', { count: formatNumber(exists.length), names: exists.map(baseName).slice(0, 5).join(', ') }),
    })) {
      const again = await transferFiles(fetch, action, exists, to, true);
      results = [...results.filter(r => r.code !== 'exists'), ...again];
    }
    const failed = results.filter(r => r.error || r.code);
    const ok = results.length - failed.length;
    setNotice(failed.length > 0
      ? { tone: 'error', text: t('filesystem.transferFailed', { count: formatNumber(failed.length), reason: failed[0].error ?? failed[0].code ?? '' }) }
      : { tone: 'info', text: t(action === 'move' ? 'filesystem.movedCount' : 'filesystem.copiedCount', { count: formatNumber(ok) }) });
    setSelection(new Set());
    refresh();
  }

  function openEntry(entry: FsEntry) {
    if (entry.type === 'directory') setFolder(entry.path);
    else patch({ open: entry.path }, { keepPage: true });
  }

  const menuFor = (entry: FsEntry): DropdownMenuItem[] => {
    const group = targets(entry);
    const many = group.length > 1;
    const isFolder = entry.type === 'directory';
    const items: DropdownMenuItem[] = [
      { key: 'open', label: isFolder ? t('filesystem.open') : t('filesystem.preview', { name: entry.name }), onSelect: () => openEntry(entry) },
      { key: 'download', label: many || isFolder ? t('filesystem.downloadZip') : t('filesystem.download'), onSelect: () => void download(group) },
      { key: 'details', label: t('filesystem.details'), disabled: many, onSelect: () => setDetails(entry) },
      { key: 'reveal', label: t('filesystem.reveal'), onSelect: () => { setReveal(isFolder ? entry.path : parentOf(entry.path)); if (phone) setDrawer(true); else if (loc.deep && loc.q) setFolder(parentOf(entry.path)); } },
    ];
    if (canWrite) {
      items.push(
        { key: 'rename', label: t('filesystem.rename'), disabled: many, onSelect: () => setRename(entry) },
        { key: 'move', label: many ? t('filesystem.moveMany', { count: formatNumber(group.length) }) : t('filesystem.moveTo'), onSelect: () => setDestination({ action: 'move', paths: group.map(g => g.path) }) },
        { key: 'copy', label: many ? t('filesystem.copyMany', { count: formatNumber(group.length) }) : t('filesystem.copyTo'), onSelect: () => setDestination({ action: 'copy', paths: group.map(g => g.path) }) },
        { key: 'delete', label: many ? t('filesystem.deleteMany', { count: formatNumber(group.length) }) : t('filesystem.delete'), tone: 'danger', onSelect: () => setRemoval(group) },
      );
    }
    return items;
  };
  const withSeparators = (items: DropdownMenuItem[]): MenuEntry[] => {
    const out: MenuEntry[] = [];
    items.forEach((item, i) => {
      if (['rename', 'delete'].includes(item.key) && i > 0 && (item.key === 'rename' || items[i - 1].tone !== 'danger')) {
        if (item.key === 'rename' || item.key === 'delete') out.push(MENU_SEPARATOR);
      }
      out.push(item);
    });
    return out.filter((entry, i, all) => !(entry === MENU_SEPARATOR && all[i - 1] === MENU_SEPARATOR));
  };

  function onKey(entry: FsEntry, e: KeyboardEvent): boolean {
    if (e.key === 'Enter') { openEntry(entry); return true; }
    if (e.key === ' ') { toggle(entry, e.shiftKey); return true; }
    if (e.key === 'F2' && canWrite) { setRename(entry); return true; }
    if (e.key === 'Delete' && canWrite) { setRemoval(targets(entry)); return true; }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ entry, point: { x: box.left + 24, y: box.bottom - 8 } });
      return true;
    }
    return false;
  }

  function onDragStart(entry: FsEntry, e: DragEvent) {
    const paths = targets(entry).map(x => x.path);
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(paths));
    e.dataTransfer.setData('text/plain', paths.join('\n'));
    e.dataTransfer.effectAllowed = 'copyMove';
  }
  function dropOn(folderPath: string, e: DragEvent) {
    let dragged: string[];
    try { dragged = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as string[]; } catch { return; }
    const paths = dragged.filter(p => p !== folderPath && !folderPath.startsWith(`${p}/`) && parentOf(p) !== folderPath);
    if (paths.length === 0) return;
    void runTransfer(e.altKey ? 'copy' : 'move', paths, folderPath).catch(err => setNotice({ tone: 'error', text: err instanceof Error ? err.message : t('filesystem.actionFailed') }));
  }
  const treeFolderAt = (e: DragEvent): string | null => {
    const item = (e.target as HTMLElement).closest('[role="treeitem"]');
    return item?.querySelector<HTMLElement>('[data-fs-path]')?.dataset.fsPath ?? null;
  };

  // Files dropped from the computer anywhere on the page go into the open folder
  const dragCount = useRef(0);
  const externalDrag = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  const pageDrag = canWrite ? {
    onDragEnter: (e: DragEvent) => { if (externalDrag(e)) { dragCount.current++; setDropping(true); } },
    onDragOver: (e: DragEvent) => { if (externalDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e: DragEvent) => { if (externalDrag(e) && --dragCount.current <= 0) { dragCount.current = 0; setDropping(false); } },
    onDrop: (e: DragEvent) => {
      if (!externalDrag(e)) return;
      e.preventDefault();
      dragCount.current = 0;
      setDropping(false);
      void filesFromDrop(e.dataTransfer).then(files => uploads.add(files, loc.folder));
    },
  } : {};

  const showFolder = loc.deep && !!loc.q;
  const sortValue = loc.sort;
  const view: ViewProps = {
    rows, fetch, selection, sort: loc.sort, dir: loc.dir,
    onSort: (s: FsSort) => patch(s === loc.sort ? { dir: loc.dir === 'asc' ? 'desc' : 'asc' } : { sort: s, dir: 'asc' }),
    onOpen: openEntry, onToggle: toggle, onToggleAll: toggleAll,
    onContext: (entry, point) => setMenu({ entry, point }),
    menuFor, showFolder, canMove: canWrite, onDragStart, onDropOnFolder: (folder, e) => dropOn(folder.path, e),
    stale: listing.loading && !listing.initial, focusedPath, onFocusPath: setFocusedPath, onKey,
  };

  const writeHint = root && !canWrite ? <span className="text-xs text-subtle px-2 py-0.5 rounded-full border border-border" title={permission ? t('filesystem.readOnlyRoot') : t('filesystem.readOnlyPermission')}>{t('filesystem.readOnly')}</span> : null;
  const sortOptions = (['name', 'size', 'modified', 'type'] as const).map(value => ({ value, label: t(`filesystem.sort_${value}` as 'filesystem.sort_name') }));
  const kindOptions = (['all', 'directory', 'image', 'video', 'audio', 'document', 'font'] as const).map(value => ({ value, label: t(`filesystem.kind_${value}` as 'filesystem.kind_all') }));

  const tree = roots && (
    <div
      onDragOver={canWrite ? (e => { const f = treeFolderAt(e); if (f && e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move'; } }) : undefined}
      onDrop={canWrite ? (e => { const f = treeFolderAt(e); if (f && e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.stopPropagation(); dropOn(f, e); } }) : undefined}
    >
      <FolderTree
        fetch={fetch} roots={roots} selected={loc.folder} reveal={reveal ?? loc.folder} refreshKey={treeKey} label={t('filesystem.folders')}
        onSelect={path => { setFolder(path); setDrawer(false); }}
        onContextMenu={(path, point) => setMenu({ point, entry: { name: baseName(path), path, type: 'directory', size: 0, modified: '' } })}
      />
    </div>
  );

  const header = (
    <PageHeader
      title={t('filesystem.title')}
      subtitle={t('filesystem.subtitle')}
      actions={canWrite ? (
        <>
          <button type="button" className={NEUTRAL} onClick={() => setNewFolder(true)}>{t('filesystem.newFolder')}</button>
          <button type="button" className={NEUTRAL} onClick={() => setNewFile(true)}>{t('filesystem.newFile')}</button>
          <DropdownMenu
            label={t('filesystem.upload')}
            align="end"
            buttonClassName={PRIMARY}
            items={[
              { key: 'files', label: t('filesystem.uploadFiles'), onSelect: () => startUpload(loc.folder) },
              { key: 'folder', label: t('filesystem.uploadFolder'), onSelect: () => { setUploadFolder(loc.folder); folderInput.current?.click(); } },
            ]}
          >{t('filesystem.upload')} ▾</DropdownMenu>
        </>
      ) : undefined}
    />
  );

  let content: React.ReactNode;
  if (rootsError) content = <ErrorState title={t('filesystem.listFailed')} error={rootsError} onRetry={() => setAttempt(n => n + 1)} />;
  else if (!roots || listing.initial) content = <SkeletonTable rows={8} columns={4} label={t('filesystem.loading')} />;
  else if (listing.error) {
    const gone = errorCode(listing.error) === 'not_found' || (listing.error as { status?: number }).status === 404;
    content = <ErrorState title={gone ? t('filesystem.folderGone') : t('filesystem.listFailed')} error={listing.error} onRetry={gone ? () => setFolder('/') : listing.reload} />;
  } else if (rows.length === 0) {
    content = (
      <EmptyState
        message={loc.q ? t('filesystem.noMatches', { query: loc.q }) : loc.kind !== 'all' ? t('filesystem.noneOfKind') : t('filesystem.emptyFolder')}
        detail={canWrite && !loc.q ? t('filesystem.emptyHint') : undefined}
        action={canWrite && !loc.q ? <button type="button" className={PRIMARY} onClick={() => startUpload(loc.folder)}>{t('filesystem.uploadFiles')}</button> : undefined}
      />
    );
  } else content = (
    <>
      {listing.truncated && <p className="text-xs text-warning mb-2" role="note">{t('filesystem.searchTruncated')}</p>}
      {loc.view === 'grid' ? <FileGrid {...view} /> : <FileTable {...view} />}
    </>
  );

  return (
    <div {...pageDrag} onKeyDown={e => { if (e.key === 'Escape' && selection.size > 0 && !(e.target as HTMLElement).closest('[role="dialog"],[role="menu"]')) setSelection(new Set()); }}>
      {header}
      <div className="flex min-h-[28rem]">
        {!phone && roots && (
          <aside className="w-60 shrink-0 border-r border-border self-stretch" aria-label={t('filesystem.folders')}>
            <div className="p-2 overflow-y-auto max-h-[calc(100vh-9rem)] sticky top-0">{tree}</div>
          </aside>
        )}
        <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-3">
          <div className="bg-surface border border-border rounded-xl px-4 py-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {phone && <button type="button" className={NEUTRAL} onClick={() => setDrawer(true)}>{t('filesystem.folders')}</button>}
              <div className="min-w-0 flex-1"><Breadcrumb path={loc.folder} onNavigate={setFolder} /></div>
              {writeHint}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <SearchBox value={loc.q} onApply={q => patch({ q })} label={t('filesystem.search')} className="w-full sm:w-64" />
              <Switch checked={loc.deep} onChange={deep => patch({ deep })} label={t('filesystem.subfolders')} className="text-xs" />
              <Select label={t('filesystem.kind')} size="sm" width="auto" options={kindOptions} value={loc.kind} onChange={kind => patch({ kind })} />
              <Switch checked={loc.hidden} onChange={hidden => patch({ hidden })} label={t('filesystem.hidden')} className="text-xs" />
              <div className="ml-auto flex items-center gap-2">
                {loc.view === 'grid' && (
                  <>
                    <Select label={t('filesystem.sortBy')} size="sm" width="auto" options={sortOptions} value={sortValue} onChange={sort => patch({ sort })} />
                    <button type="button" className={NEUTRAL} onClick={() => patch({ dir: loc.dir === 'asc' ? 'desc' : 'asc' })} aria-label={loc.dir === 'asc' ? t('filesystem.sortAsc') : t('filesystem.sortDesc')} title={loc.dir === 'asc' ? t('filesystem.sortAsc') : t('filesystem.sortDesc')}>{loc.dir === 'asc' ? '↑' : '↓'}</button>
                  </>
                )}
                <div role="group" aria-label={t('filesystem.view')} className="inline-flex rounded-lg overflow-hidden border border-border">
                  {(['table', 'grid'] as const).map(v => (
                    <button key={v} type="button" aria-pressed={loc.view === v} onClick={() => setView(v)} className={`px-2.5 py-1.5 text-xs ${loc.view === v ? 'bg-primary/20 text-accent' : 'bg-control text-text hover:bg-control-hover'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary`}>
                      {t(v === 'table' ? 'filesystem.viewTable' : 'filesystem.viewGrid')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {notice && (
            <div role={notice.tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 text-sm p-3 rounded-lg border ${notice.tone === 'error' ? 'text-error bg-error/10 border-error/20' : 'text-text bg-surface border-border'}`}>
              <span className="flex-1">{notice.text}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label={t('filesystem.dismiss')} className="text-muted hover:text-text">✕</button>
            </div>
          )}

          {selection.size > 0 && (
            <div role="region" aria-label={t('filesystem.selectionBar')} className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-primary/10 border border-primary/30">
              <span className="text-sm text-heading font-medium mr-auto" aria-live="polite">{t('filesystem.selected', { count: formatNumber(selection.size) })}</span>
              <button type="button" className={NEUTRAL} onClick={() => void download(selected)}>{selected.length === 1 && selected[0].type === 'file' ? t('filesystem.download') : t('filesystem.downloadZip')}</button>
              {canWrite && <button type="button" className={NEUTRAL} onClick={() => setDestination({ action: 'move', paths: selected.map(s => s.path) })}>{t('filesystem.moveTo')}</button>}
              {canWrite && <button type="button" className={NEUTRAL} onClick={() => setDestination({ action: 'copy', paths: selected.map(s => s.path) })}>{t('filesystem.copyTo')}</button>}
              {canWrite && <button type="button" className={`${SMALL} bg-error/20 hover:bg-error/30 text-error`} onClick={() => setRemoval(selected)}>{t('filesystem.delete')}</button>}
              <button type="button" className={NEUTRAL} onClick={() => setSelection(new Set())}>{t('filesystem.clearSelection')}</button>
            </div>
          )}

          {content}
          {roots && !listing.error && <Pagination page={paging.page} pageSize={paging.pageSize} total={listing.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}
        </div>
      </div>

      {dropping && canWrite && (
        <div className="pointer-events-none fixed inset-0 z-40 bg-primary/10 border-4 border-dashed border-primary/60 flex items-center justify-center" aria-hidden>
          <span className="px-4 py-2 rounded-xl bg-popover text-heading text-sm shadow-xl">{t('filesystem.dropHere', { folder: loc.folder })}</span>
        </div>
      )}

      <input ref={fileInput} type="file" multiple hidden aria-label={t('filesystem.uploadFiles')} onChange={e => { uploads.add(filesFromInput(e.target.files), uploadFolder); e.target.value = ''; }} />
      <input ref={folderInput} type="file" multiple hidden aria-label={t('filesystem.uploadFolder')} onChange={e => { uploads.add(filesFromInput(e.target.files), uploadFolder); e.target.value = ''; }} />
      <UploadPanel jobs={uploads.jobs} onCancel={uploads.cancel} onCancelAll={uploads.cancelAll} onClear={uploads.clearFinished} />
      {uploads.prompt && <ConflictDialog prompt={uploads.prompt} />}

      <ContextMenu open={menu !== null} point={menu?.point ?? null} items={menu ? withSeparators(menuFor(menu.entry)) : []} onClose={() => setMenu(null)} label={menu ? t('filesystem.rowActions', { name: menu.entry.name }) : ''} />

      {phone && drawer && roots && (
        <Modal open onClose={() => setDrawer(false)} title={t('filesystem.folders')} size="md">{tree}</Modal>
      )}

      {previewEntry && previewEntry.type === 'file' && (
        <Preview
          key={previewEntry.path === created ? `new-${previewEntry.path}` : undefined}
          entry={previewEntry}
          siblings={rows.filter(r => r.type === 'file')}
          fetch={fetch}
          canWrite={canWrite}
          startEditing={created === previewEntry.path}
          onClose={() => { setCreated(null); setDirtyPath(null); patch({ open: null }, { keepPage: true }); }}
          onSelect={entry => patch({ open: entry.path }, { keepPage: true })}
          onDownload={entry => void download([entry])}
          onChanged={refresh}
          gone={previewGone}
          onDirtyChange={dirty => setDirtyPath(dirty ? previewEntry.path : null)}
          onSavedAs={path => patch({ open: path }, { keepPage: true })}
        />
      )}
      {details && <Details entry={details} fetch={fetch} onClose={() => setDetails(null)} />}

      {newFolder && <NewFolderDialog onClose={() => setNewFolder(false)} onCreate={async name => { await createFolder(fetch, pathIn(loc.folder, name)); setNewFolder(false); refresh(); }} />}
      {newFile && (
        <NewFileDialog fetch={fetch} folder={loc.folder} onClose={() => setNewFile(false)} onDone={path => { setNewFile(false); setCreated(path); refresh(); patch({ open: path }, { keepPage: true }); }} />
      )}
      {rename && <RenameDialog fetch={fetch} path={rename.path} name={rename.name} onClose={() => setRename(null)} onDone={() => { setRename(null); setSelection(new Set()); refresh(); }} />}
      {destination && roots && (
        <DestinationDialog
          fetch={fetch} roots={roots} action={destination.action} paths={destination.paths} start={loc.folder}
          onClose={() => setDestination(null)}
          onChoose={async folder => { await runTransfer(destination.action, destination.paths, normalizePath(folder)); setDestination(null); }}
        />
      )}
      {removal && (
        <DeleteDialog
          fetch={fetch} paths={removal.map(r => r.path)} names={removal.map(r => r.name)} hasFolder={removal.some(r => r.type === 'directory')}
          onClose={() => setRemoval(null)}
          onDone={deleted => { if (deleted.length > 0) { setSelection(new Set()); refresh(); if (deleted.includes(loc.open)) patch({ open: null }, { keepPage: true }); } }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

export default defineExtension(FilesPage, { serverPlugin: SERVER_PLUGIN });
