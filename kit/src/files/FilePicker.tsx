import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import Modal from '../components/Modal';
import Pagination from '../components/Pagination';
import SearchBox from '../components/SearchBox';
import { Select } from '../components/Select';
import { EmptyState, ErrorState } from '../components/States';
import { Skeleton } from '../components/Skeleton';
import { useIsPhone } from '../components/select/useIsPhone';
import { useCan } from '../connections/useKitApi';
import { BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from '../form/styles';
import { formatBytes } from '../format';
import { useStoredState } from '../hooks/useStoredState';
import { useTranslations } from '../i18n/translations';
import { FileIcon } from './FileIcon';
import { FolderTree } from './FolderTree';
import { NewFolderDialog } from './NewFolderDialog';
import { Thumbnail } from './Thumbnail';
import { baseName, createDir, listRoots, normalizePath, parentOf, pathIn, statEntry, uploadOne } from './api';
import { acceptSet, acceptsName, matchesKind, serverKind, type PickerKind } from './kinds';
import messages from './messages';
import { useFsFetch, useFsUpload } from './useFsFetch';
import { useFsListing } from './useFsListing';
import type { FsEntry, FsFetch, FsUpload, FsRoot, FsSort, PickedFile } from './types';

export interface FilePickerProps {
  open: boolean;
  onClose: () => void;
  /** The chosen files (one with `multiple` off). */
  onPick: (files: PickedFile[]) => void;
  /** The kind of file to choose: others are shown dimmed and cannot be chosen (folders always can be opened). Default `any`. */
  kind?: PickerKind;
  /** Extensions to accept (`['.png', 'jpg']`), on top of `kind`. */
  accept?: readonly string[];
  multiple?: boolean;
  /** The folder to open first (default: the folder of the first `value`, else the first root). */
  startPath?: string;
  /** Files already chosen: they start selected. */
  value?: readonly string[];
  /** Replaces the title ("Choose a file"). */
  title?: string;
  /** The server's `fetch`; inside a Console extension the Console's is used. */
  fetch?: FsFetch;
  /** Overrides how forms are sent (default: the Console's `upload` with the bytes sent, else `fetch`). */
  upload?: FsUpload;
  /** Overrides the check of the `files:write` permission (for who may upload and create folders). */
  canWrite?: boolean;
  /** A line shown above the files, before anything is confirmed (what choosing a file here will do). */
  notice?: ReactNode;
}

const SIZES = [24, 48, 96] as const;
const SORTS: FsSort[] = ['name', 'modified', 'size', 'type'];

function toPicked(entry: FsEntry): PickedFile {
  return { path: entry.path, name: entry.name, size: entry.size, mime: entry.mime ?? 'application/octet-stream', etag: entry.etag ?? '' };
}

/** The root holding a path: the longest root path that is a prefix of it. */
export function rootOf(roots: readonly FsRoot[], path: string): FsRoot | undefined {
  const normalized = normalizePath(path);
  return [...roots]
    .sort((a, b) => b.path.length - a.path.length)
    .find(root => {
      const base = normalizePath(root.path);
      return base === '/' || normalized === base || normalized.startsWith(`${base}/`);
    });
}

/**
 * Choose files from the server's file storage: a dialog with the folder tree (roots at the top) beside a grid (thumbnails
 * for pictures) or a list of the open folder, search, sort, paging, upload by button or by dropping files into the open folder, and
 * "New folder". Files that do not fit `kind` or `accept` are dimmed. Without `files:write` (or in a read-only root) people can choose but
 * not upload. Keyboard: arrows move, Enter opens a folder or chooses, Space selects, Escape closes; focus stays inside and goes back
 * to what opened it.
 */
export function FilePicker(props: FilePickerProps) {
  if (!props.open) return null;
  return <PickerDialog {...props} />;
}

function PickerDialog({ onClose, onPick, kind = 'any', accept, multiple = false, startPath, value, title, fetch: override, upload: uploadOverride, canWrite, notice }: FilePickerProps) {
  const { t, formatNumber, formatRelative } = useTranslations(messages);
  const fetch = useFsFetch(override);
  const defaultUpload = useFsUpload(fetch, !!override);
  const sendForm = uploadOverride ?? defaultUpload;
  const mayWrite = useCan('files:write', canWrite);
  const phone = useIsPhone();
  const [roots, setRoots] = useState<FsRoot[] | null>(null);
  const [rootsError, setRootsError] = useState<unknown>(null);
  const [rootsAttempt, setRootsAttempt] = useState(0);
  const [folder, setFolder] = useState<string | null>(startPath ? normalizePath(startPath) : value?.[0] ? parentOf(value[0]) : null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<FsSort>('name');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [view, setView] = useStoredState<'grid' | 'list'>('qd-files-picker-view', s => (s === 'list' || s === 'grid' ? s : null), () => 'grid');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(SIZES[0]);
  const [selection, setSelection] = useState<Map<string, PickedFile>>(new Map());
  const [refreshKey, setRefreshKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [upload, setUpload] = useState<{ total: number; done: number; failed: string[]; busy: boolean; current?: { name: string; loaded: number; size: number } } | null>(null);
  const cancelUpload = useRef<AbortController | null>(null);
  // Closing the picker (or leaving the page) stops the upload on its way
  useEffect(() => () => cancelUpload.current?.abort(), []);
  const [focusIndex, setFocusIndex] = useState(0);
  const cells = useRef<Array<HTMLElement | null>>([]);
  const dragDepth = useRef(0);
  const accepted = useMemo(() => acceptSet(accept), [accept]);

  // The roots, and the folder to start in
  useEffect(() => {
    let stale = false;
    listRoots(fetch).then(
      found => {
        if (stale) return;
        setRoots(found);
        setFolder(current => current ?? normalizePath(found[0]?.path ?? '/'));
      },
      error => { if (!stale) setRootsError(error); },
    );
    return () => { stale = true; };
  }, [fetch, rootsAttempt]);

  // The files already chosen start selected (their details come from the server)
  const initial = useRef(value);
  useEffect(() => {
    const paths = initial.current ?? [];
    if (!paths.length) return;
    let stale = false;
    void Promise.allSettled(paths.map(path => statEntry(fetch, path))).then(results => {
      if (stale) return;
      const found = results.flatMap(r => (r.status === 'fulfilled' && r.value.type === 'file' ? [toPicked(r.value)] : []));
      setSelection(new Map(found.map(f => [f.path, f])));
    });
    return () => { stale = true; };
  }, [fetch]);

  const root = roots && folder ? rootOf(roots, folder) : undefined;
  const writable = mayWrite && !!root?.writable;
  const searching = q.trim() !== '';
  const listing = useFsListing(
    fetch, folder ?? '/',
    { page: page + 1, size, q, sort, dir, kind: serverKind(kind) },
    { search: true, refreshKey },
  );
  const ready = roots !== null && folder !== null;

  const rows = ready ? listing.items : [];
  const usable = useCallback((entry: FsEntry) => entry.type === 'directory' || (matchesKind(entry, kind) && acceptsName(entry.name, accepted)), [kind, accepted]);

  function go(path: string) {
    setFolder(normalizePath(path));
    setQ('');
    setPage(0);
    setFocusIndex(0);
    setFoldersOpen(false);
  }

  function toggle(entry: FsEntry) {
    if (entry.type !== 'file' || !usable(entry)) return;
    setSelection(prev => {
      const next = new Map(prev);
      if (next.has(entry.path)) next.delete(entry.path);
      else {
        if (!multiple) next.clear();
        next.set(entry.path, toPicked(entry));
      }
      return next;
    });
  }

  function pickNow(entry: FsEntry) {
    if (!usable(entry) || entry.type !== 'file') return;
    onPick([toPicked(entry)]);
  }

  function activate(entry: FsEntry) {
    if (entry.type === 'directory') go(entry.path);
    else if (!multiple) pickNow(entry);
    else toggle(entry);
  }

  function columns(): number {
    if (view === 'list') return 1;
    const first = cells.current[0];
    if (!first) return 1;
    const top = first.offsetTop;
    let count = 0;
    for (const cell of cells.current) {
      if (!cell || cell.offsetTop !== top) break;
      count++;
    }
    return count >= rows.length ? 1 : Math.max(1, count);
  }

  function moveFocus(index: number) {
    const next = Math.min(Math.max(index, 0), rows.length - 1);
    setFocusIndex(next);
    cells.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const entry = rows[index];
    const step = columns();
    switch (event.key) {
      case 'ArrowRight': moveFocus(index + 1); break;
      case 'ArrowLeft': moveFocus(index - 1); break;
      case 'ArrowDown': moveFocus(index + step); break;
      case 'ArrowUp': moveFocus(index - step); break;
      case 'Home': moveFocus(0); break;
      case 'End': moveFocus(rows.length - 1); break;
      case 'Enter': activate(entry); break;
      case ' ': toggle(entry); break;
      case 'Backspace': if (folder && parentOf(folder) !== folder && !searching) go(parentOf(folder)); break;
      default: return;
    }
    event.preventDefault();
  }

  async function uploadFiles(files: File[]) {
    if (!writable || !folder || files.length === 0 || upload?.busy) return;
    const here = folder;
    const refused = files.filter(file => !(acceptsName(file.name, accepted) && matchesKind({ name: file.name, type: 'file', mime: file.type || undefined }, kind)));
    const todo = files.filter(file => !refused.includes(file));
    const failed = refused.map(file => t('files.uploadTypeRefused', { name: file.name }));
    setUpload({ total: files.length, done: refused.length, failed, busy: todo.length > 0 });
    const added: string[] = [];
    let cancelAll = false;
    for (const file of todo) {
      try {
        // A name that is taken is not an error here: the picker never overwrites a file, it keeps both
        const controller = new AbortController();
        cancelUpload.current = controller;
        setUpload(prev => (prev ? { ...prev, current: { name: file.name, loaded: 0, size: file.size } } : prev));
        const result = await uploadOne(fetch, here, file, {
          conflict: 'rename', upload: sendForm, signal: controller.signal,
          onProgress: (loaded, total) => setUpload(prev => (prev?.current ? { ...prev, current: { ...prev.current, loaded, size: total || file.size } } : prev)),
        });
        added.push(result.path ?? pathIn(here, file.name));
      } catch (error) {
        const cancelled = cancelUpload.current?.signal.aborted;
        failed.push(cancelled ? `${file.name}: ${t('files.uploadCancelled')}` : t('files.uploadFailedItem', { name: file.name, message: error instanceof Error ? error.message : String(error) }));
        if (cancelled) cancelAll = true;
      }
      cancelUpload.current = null;
      setUpload(prev => (prev ? { ...prev, done: prev.done + 1, failed: [...failed], current: undefined } : prev));
      if (cancelAll) break;
    }
    setUpload(prev => (prev ? { ...prev, busy: false, done: files.length, failed } : prev));
    setRefreshKey(n => n + 1);
    const stats = await Promise.allSettled(added.map(path => statEntry(fetch, path)));
    const found = stats.flatMap(r => (r.status === 'fulfilled' && r.value.type === 'file' ? [toPicked(r.value)] : []));
    setSelection(prev => {
      const next = multiple ? new Map(prev) : new Map<string, PickedFile>();
      for (const file of multiple ? found : found.slice(-1)) next.set(file.path, file);
      return next;
    });
  }

  function onDrag(event: DragEvent, entering: boolean | null) {
    if (!writable || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (entering === true) dragDepth.current++;
    if (entering === false) dragDepth.current = Math.max(0, dragDepth.current - 1);
    setDropping(dragDepth.current > 0);
  }

  const chosen = [...selection.values()];
  const title0 = title ?? (multiple ? t('files.pickerTitleMany') : t('files.pickerTitleOne'));

  const sortOptions = SORTS.map(s => ({ value: s, label: t(`files.sort${s[0].toUpperCase()}${s.slice(1)}` as 'files.sortName') }));
  const crumbs = folder ? breadcrumb(folder, roots ?? []) : [];

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="full"
        title={title0}
        actions={
          <>
            {chosen.length > 0 && <span className="mr-auto self-center text-xs text-muted" aria-live="polite">{t('files.selectedCount', { count: chosen.length })}</span>}
            {chosen.length > 0 && multiple && <button type="button" className={BUTTON_CLASS} onClick={() => setSelection(new Map())}>{t('files.clearSelection')}</button>}
            <button type="button" className={BUTTON_CLASS} onClick={onClose}>{t('files.cancel')}</button>
            <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={chosen.length === 0} onClick={() => onPick(chosen)}>
              {multiple && chosen.length > 0 ? t('files.chooseCount', { count: chosen.length }) : t('files.choose')}
            </button>
          </>
        }
      >
        {notice && <p role="note" data-testid="file-picker-notice" className="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{notice}</p>}
        {rootsError ? (
          <ErrorState title={t('files.listFailed')} error={rootsError} onRetry={() => { setRootsError(null); setRootsAttempt(n => n + 1); }} />
        ) : !ready ? (
          <div aria-busy="true" className="grid sm:grid-cols-[14rem_1fr] gap-4"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-4 h-full min-h-[24rem]">
            {(!phone || foldersOpen) && (
              <aside className="sm:w-56 shrink-0 sm:border-r sm:border-border sm:pr-3 overflow-y-auto max-h-48 sm:max-h-none">
                <FolderTree fetch={fetch} roots={roots} selected={folder} onSelect={go} reveal={folder} refreshKey={refreshKey} label={t('files.treeLabel')} storageKey="qd-files-picker-open-folders" />
              </aside>
            )}
            <section
              className="relative flex-1 min-w-0 flex flex-col gap-3"
              onDragEnter={e => onDrag(e, true)}
              onDragOver={e => onDrag(e, null)}
              onDragLeave={e => onDrag(e, false)}
              onDrop={e => {
                onDrag(e, null);
                dragDepth.current = 0;
                setDropping(false);
                if (writable) void uploadFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                {phone && (
                  <button type="button" className={BUTTON_CLASS} aria-expanded={foldersOpen} onClick={() => setFoldersOpen(o => !o)}>{t('files.foldersToggle')}</button>
                )}
                <nav aria-label={t('files.pickerLocation')} className="flex flex-wrap items-center gap-1 text-xs min-w-0 mr-auto">
                  {folder !== crumbs[0]?.path && parentOf(folder) !== folder && (
                    <button type="button" className={`${BUTTON_CLASS} !px-2`} aria-label={t('files.upOneLevel')} title={t('files.upOneLevel')} onClick={() => go(parentOf(folder))}>↑</button>
                  )}
                  {crumbs.map((crumb, i) => (
                    <span key={crumb.path} className="inline-flex items-center gap-1">
                      {i > 0 && crumbs[i - 1].label !== '/' && <span aria-hidden className="text-subtle">/</span>}
                      <button
                        type="button"
                        aria-current={i === crumbs.length - 1 ? 'location' : undefined}
                        onClick={() => go(crumb.path)}
                        className={`rounded px-1 py-0.5 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${i === crumbs.length - 1 ? 'text-heading font-medium' : 'text-muted'}`}
                      >{crumb.label}</button>
                    </span>
                  ))}
                </nav>
                <SearchBox value={q} onApply={value => { setQ(value); setPage(0); }} label={t('files.searchPlaceholder')} className="sm:w-60" />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  label={t('files.sortBy')} size="sm" width="auto" options={sortOptions} value={sort}
                  onChange={value => { setSort(value); setPage(0); }}
                />
                <button
                  type="button"
                  className={`${BUTTON_CLASS} !px-2`}
                  aria-label={dir === 'asc' ? t('files.sortAsc') : t('files.sortDesc')}
                  title={dir === 'asc' ? t('files.sortAsc') : t('files.sortDesc')}
                  onClick={() => { setDir(d => (d === 'asc' ? 'desc' : 'asc')); setPage(0); }}
                >{dir === 'asc' ? '↑' : '↓'}</button>
                <div role="group" aria-label={t('files.viewLabel')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
                  {(['grid', 'list'] as const).map(v => (
                    <button
                      key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                      className={`px-2.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${view === v ? 'bg-primary/15 text-heading' : 'text-muted hover:bg-control-hover'}`}
                    >{v === 'grid' ? t('files.viewGrid') : t('files.viewList')}</button>
                  ))}
                </div>
                <span className="ml-auto inline-flex gap-2">
                  {writable && (
                    <>
                      <button type="button" className={BUTTON_CLASS} onClick={() => setCreating(true)}>{t('files.newFolder')}</button>
                      <label className={`${BUTTON_CLASS} cursor-pointer focus-within:ring-2 focus-within:ring-primary`}>
                        {t('files.upload')}
                        <input
                          type="file" multiple={multiple} className="sr-only"
                          accept={accept?.length ? accept.map(a => (a.startsWith('.') ? a : `.${a}`)).join(',') : kindAccept(kind)}
                          onChange={e => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
                        />
                      </label>
                    </>
                  )}
                </span>
              </div>

              {!writable && <p className="text-xs text-subtle">{t('files.readOnlyFolder')}</p>}
              {upload && (
                <div role="status" aria-live="polite" className="text-xs rounded-lg border border-border bg-control px-3 py-2 space-y-1">
                  {upload.busy
                    ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <p>{t('files.uploadingN', { done: upload.done, total: upload.total })}</p>
                          <button type="button" onClick={() => cancelUpload.current?.abort()} className="text-muted hover:text-text underline">{t('files.uploadCancel')}</button>
                        </div>
                        {upload.current && (
                          <div>
                            <p className="truncate text-subtle">{upload.current.name} · {formatBytes(upload.current.loaded, formatNumber)} / {formatBytes(upload.current.size, formatNumber)}</p>
                            <div className="h-1 mt-1 rounded bg-control overflow-hidden" role="progressbar" aria-label={upload.current.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.current.size ? Math.round((upload.current.loaded / upload.current.size) * 100) : 0}>
                              <div className="h-full bg-primary rounded" style={{ width: `${upload.current.size ? Math.min(100, (upload.current.loaded / upload.current.size) * 100) : 0}%` }} />
                            </div>
                          </div>
                        )}
                      </>
                    )
                    : <p>{t('files.uploaded', { count: upload.total - upload.failed.length })}</p>}
                  {upload.failed.map((line, i) => <p key={i} className="text-error break-words">{line}</p>)}
                </div>
              )}

              <div className="relative flex-1 min-h-[12rem]" aria-busy={listing.loading}>
                {listing.error ? (
                  <ErrorState title={t('files.listFailed')} error={listing.error} onRetry={listing.reload} />
                ) : listing.initial ? (
                  <Skeleton className="h-48 w-full" />
                ) : rows.length === 0 && !listing.loading ? (
                  <EmptyState message={searching ? t('files.emptySearch', { q: q.trim() }) : kind !== 'any' ? t('files.emptyKind') : t('files.emptyFolder')} />
                ) : (
                  <div
                    role="listbox"
                    aria-label={t('files.fileList')}
                    aria-multiselectable={multiple}
                    className={`${listing.loading ? 'opacity-60' : ''} transition-opacity ${view === 'grid' ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3' : 'divide-y divide-border border border-border rounded-lg'}`}
                  >
                    {rows.map((entry, index) => {
                      const isDir = entry.type === 'directory';
                      const on = selection.has(entry.path);
                      const ok = usable(entry);
                      const common = {
                        ref: (el: HTMLElement | null) => { cells.current[index] = el; },
                        role: 'option' as const,
                        'aria-selected': isDir ? undefined : on,
                        'aria-disabled': ok ? undefined : true,
                        'aria-label': isDir ? t('files.openFolder', { name: entry.name }) : t('files.sizeOf', { name: entry.name, size: formatBytes(entry.size, formatNumber) }),
                        tabIndex: index === Math.min(focusIndex, rows.length - 1) ? 0 : -1,
                        onFocus: () => setFocusIndex(index),
                        onKeyDown: (e: KeyboardEvent) => onKeyDown(e, index),
                        onClick: () => (isDir ? go(entry.path) : toggle(entry)),
                        onDoubleClick: () => activate(entry),
                        title: ok ? undefined : t('files.notAccepted'),
                      };
                      const where = searching ? t('files.inFolder', { folder: parentOf(entry.path) }) : '';
                      return view === 'grid' ? (
                        <div
                          key={entry.path}
                          {...common}
                          className={`group relative rounded-lg border p-2 text-left cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? 'border-primary bg-primary/10' : 'border-border hover:bg-control-hover'} ${ok ? '' : 'opacity-40 cursor-not-allowed'}`}
                        >
                          <div className="aspect-[4/3] rounded-md overflow-hidden">
                            {isDir
                              ? <div className="w-full h-full flex items-center justify-center bg-control"><FileIcon kind="directory" size={36} /></div>
                              : <Thumbnail entry={entry} fetch={fetch} className="w-full h-full" />}
                          </div>
                          <div className="mt-1.5 text-xs truncate text-text" title={entry.name}>{entry.name}</div>
                          <div className="text-[11px] text-subtle truncate">{where || (isDir ? '' : formatBytes(entry.size, formatNumber))}</div>
                          {on && <span aria-hidden className="absolute top-3 right-3 w-5 h-5 rounded-full bg-primary text-on-primary text-[11px] flex items-center justify-center">✓</span>}
                        </div>
                      ) : (
                        <div
                          key={entry.path}
                          {...common}
                          className={`flex items-center gap-3 px-3 py-2 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${on ? 'bg-primary/10' : 'hover:bg-control-hover'} ${ok ? '' : 'opacity-40 cursor-not-allowed'}`}
                        >
                          {isDir ? <FileIcon kind="directory" /> : <Thumbnail entry={entry} fetch={fetch} className="w-9 h-9 rounded shrink-0" iconSize={18} />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-text">{entry.name}</span>
                            {where && <span className="block truncate text-[11px] text-subtle">{where}</span>}
                          </span>
                          <span className="hidden sm:block w-20 text-right text-xs text-muted tabular-nums">{isDir ? '' : formatBytes(entry.size, formatNumber)}</span>
                          <span className="hidden sm:block w-28 text-right text-xs text-subtle">{formatRelative(entry.modified)}</span>
                          <span aria-hidden className={`w-5 text-center text-primary ${on ? '' : 'invisible'}`}>✓</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {listing.truncated && <p className="text-xs text-warning">{t('files.searchTruncated')}</p>}
              <Pagination page={page} pageSize={size} total={listing.total} onPage={setPage} onPageSize={s => { setSize(s); setPage(0); }} sizes={SIZES} />

              {dropping && (
                <div aria-hidden className="absolute inset-0 z-10 rounded-lg border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px] flex items-center justify-center text-sm font-medium text-heading pointer-events-none">
                  {t('files.dropHere', { folder: baseName(folder) })}
                </div>
              )}
            </section>
          </div>
        )}
      </Modal>
      {creating && folder && (
        <NewFolderDialog
          onClose={() => setCreating(false)}
          onCreate={async name => {
            await createDir(fetch, pathIn(folder, name));
            setRefreshKey(n => n + 1);
            setCreating(false);
          }}
        />
      )}
    </>
  );
}

/** The `accept` attribute of the file dialog for a picker kind (the browser only filters; the checks are ours). */
function kindAccept(kind: PickerKind): string | undefined {
  switch (kind) {
    case 'image': return 'image/*';
    case 'video': return 'video/*';
    case 'audio': return 'audio/*';
    case 'font': return '.woff,.woff2,.ttf,.otf';
    default: return undefined;
  }
}

/** The folders from the root of `folder` down to it, for the location bar. */
function breadcrumb(folder: string, roots: readonly FsRoot[]): Array<{ path: string; label: string }> {
  const root = rootOf(roots, folder);
  const base = root ? normalizePath(root.path) : '/';
  const rootLabel = root ? (root.name === root.path && base !== '/' ? baseName(base) : root.name) : '/';
  const out = [{ path: base, label: rootLabel }];
  const rest = folder === base ? '' : folder.slice(base === '/' ? 1 : base.length + 1);
  let current = base;
  for (const part of rest.split('/').filter(Boolean)) {
    current = pathIn(current, part);
    out.push({ path: current, label: part });
  }
  return out;
}

