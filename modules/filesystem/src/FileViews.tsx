import { useRef, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import {
  DropdownMenu, FileIcon, Thumbnail, formatBytes, kindOf, parentOf, useTranslations, fileMessages,
  type DropdownMenuItem, type FsEntry, type FsFetch, type FsSort,
} from '@qodalis/console-kit';
import { messages } from './messages';
import { SelectCheckbox } from './ui';

export const DRAG_TYPE = 'application/x-qd-files';

export interface ViewProps {
  rows: readonly FsEntry[];
  fetch: FsFetch;
  /** The paths selected. */
  selection: ReadonlySet<string>;
  sort: FsSort;
  dir: 'asc' | 'desc';
  onSort: (sort: FsSort) => void;
  /** A click on a name, or Enter: a folder opens, a file previews. */
  onOpen: (entry: FsEntry) => void;
  /** The checkbox or a click while something is selected; `range` extends from the last one. */
  onToggle: (entry: FsEntry, range: boolean) => void;
  onToggleAll: () => void;
  onContext: (entry: FsEntry, point: { x: number; y: number }) => void;
  /** The items of the ⋯ menu of a row. */
  menuFor: (entry: FsEntry) => DropdownMenuItem[];
  /** Search results: show where each one is. */
  showFolder: boolean;
  /** Dragging rows onto a folder moves them. */
  canMove: boolean;
  onDragStart: (entry: FsEntry, event: DragEvent) => void;
  onDropOnFolder: (folder: FsEntry, event: DragEvent) => void;
  /** Dim while the next page loads. */
  stale: boolean;
  focusedPath: string | undefined;
  onFocusPath: (path: string) => void;
  onKey: (entry: FsEntry, event: KeyboardEvent) => boolean;
}

function useRowFocus(rows: readonly FsEntry[], props: Pick<ViewProps, 'onFocusPath' | 'onKey' | 'focusedPath'>, columns: () => number) {
  const refs = useRef(new Map<string, HTMLElement>());
  const tabbable = rows.some(r => r.path === props.focusedPath) ? props.focusedPath : rows[0]?.path;
  const move = (index: number) => {
    const next = rows[Math.min(Math.max(index, 0), rows.length - 1)];
    if (!next) return;
    props.onFocusPath(next.path);
    refs.current.get(next.path)?.focus();
  };
  const onKeyDown = (entry: FsEntry, index: number) => (event: KeyboardEvent) => {
    // A control inside the row (a button, the checkbox) keeps its own keys
    if (event.target !== event.currentTarget) return;
    if (props.onKey(entry, event)) { event.preventDefault(); return; }
    const step = columns();
    const target = ({ ArrowDown: index + step, ArrowUp: index - step, ArrowRight: step > 1 ? index + 1 : null, ArrowLeft: step > 1 ? index - 1 : null, Home: 0, End: rows.length - 1 } as Record<string, number | null>)[event.key];
    if (target === undefined || target === null) return;
    event.preventDefault();
    move(target);
  };
  return { refs, tabbable, onKeyDown };
}

function dragHandlers(entry: FsEntry, p: Pick<ViewProps, 'canMove' | 'onDragStart' | 'onDropOnFolder'>) {
  const isFolder = entry.type === 'directory';
  return {
    draggable: p.canMove,
    onDragStart: p.canMove ? (e: DragEvent) => p.onDragStart(entry, e) : undefined,
    onDragOver: p.canMove && isFolder ? (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move'; } } : undefined,
    onDrop: p.canMove && isFolder ? (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.stopPropagation(); p.onDropOnFolder(entry, e); } } : undefined,
  };
}

const ROW_BASE = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary';

function SortHeader({ column, label, sort, dir, onSort, className = '' }: { column: FsSort; label: string; sort: FsSort; dir: 'asc' | 'desc'; onSort: (s: FsSort) => void; className?: string }) {
  const active = sort === column;
  return (
    <th aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={`px-3 py-2.5 text-left text-xs text-subtle font-medium uppercase tracking-wide ${className}`}>
      <button type="button" onClick={() => onSort(column)} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-text rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${active ? 'text-text' : ''}`}>
        {label}
        <span aria-hidden className={`text-[9px] ${active ? '' : 'opacity-30'}`}>{active && dir === 'desc' ? '▼' : '▲'}</span>
      </button>
    </th>
  );
}

/** The folder's rows as a table: a checkbox, the type icon and name, size, modified and a ⋯ menu; sortable by the server. */
export function FileTable(props: ViewProps) {
  const { t, formatNumber, formatRelative } = useTranslations(messages);
  const { t: tk } = useTranslations(fileMessages);
  const { rows, selection } = props;
  const { refs, tabbable, onKeyDown } = useRowFocus(rows, props, () => 1);
  const all = rows.length > 0 && rows.every(r => selection.has(r.path));
  const some = !all && rows.some(r => selection.has(r.path));

  return (
    <div className={`relative bg-surface border border-border rounded-xl overflow-x-auto transition-opacity ${props.stale ? 'opacity-60' : ''}`}>
      <table className="w-full text-sm" aria-label={t('filesystem.list')} aria-rowcount={rows.length + 1}>
        <thead>
          <tr className="border-b border-border">
            <th className="w-10 pl-3 py-2.5">
              <SelectCheckbox checked={all} indeterminate={some} onToggle={props.onToggleAll} label={t('filesystem.selectAll')} />
            </th>
            <SortHeader column="name" label={tk('files.sortName')} {...props} />
            <SortHeader column="size" label={tk('files.sortSize')} className="hidden sm:table-cell w-28 text-right" {...props} />
            <SortHeader column="type" label={tk('files.sortType')} className="hidden lg:table-cell w-32" {...props} />
            <SortHeader column="modified" label={tk('files.sortModified')} className="hidden md:table-cell w-40" {...props} />
            <th className="w-12"><span className="sr-only">{t('filesystem.actionsColumn')}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((entry, index) => {
            const on = selection.has(entry.path);
            const isFolder = entry.type === 'directory';
            const kind = kindOf(entry);
            return (
              <tr
                key={entry.path}
                ref={el => { if (el) refs.current.set(entry.path, el); else refs.current.delete(entry.path); }}
                tabIndex={entry.path === tabbable ? 0 : -1}
                aria-selected={on}
                onFocus={e => { if (e.target === e.currentTarget) props.onFocusPath(entry.path); }}
                onKeyDown={onKeyDown(entry, index)}
                onClick={(e: MouseEvent) => { if (selection.size > 0 && !(e.target as HTMLElement).closest('button,a,input,label')) props.onToggle(entry, e.shiftKey); }}
                onDoubleClick={() => props.onOpen(entry)}
                onContextMenu={e => { e.preventDefault(); props.onContext(entry, { x: e.clientX, y: e.clientY }); }}
                {...dragHandlers(entry, props)}
                className={`group border-b border-border last:border-0 ${ROW_BASE} ${on ? 'bg-primary/10' : 'hover:bg-control/60'}`}
              >
                <td className="pl-3 py-1.5">
                  <SelectCheckbox checked={on} onToggle={range => props.onToggle(entry, range)} label={t('filesystem.selectRow', { name: entry.name })} />
                </td>
                <td className="px-3 py-1.5 max-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {kind === 'image' ? <Thumbnail entry={entry} fetch={props.fetch} className="w-8 h-8 rounded shrink-0" iconSize={16} /> : <span className="w-8 h-8 flex items-center justify-center shrink-0"><FileIcon kind={kind} /></span>}
                    <div className="min-w-0">
                      <button type="button" onClick={() => props.onOpen(entry)} title={entry.name}
                        className={`block max-w-full truncate text-left text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isFolder ? 'text-accent font-medium' : 'text-text'} hover:underline`}>
                        {entry.name}
                      </button>
                      {props.showFolder
                        ? <span className="block truncate text-[11px] text-subtle">{t('filesystem.inFolder', { folder: parentOf(entry.path) })}</span>
                        : !isFolder && <span className="sm:hidden block text-[11px] text-subtle font-mono">{formatBytes(entry.size, formatNumber)}</span>}
                    </div>
                  </div>
                </td>
                <td className="hidden sm:table-cell px-3 py-1.5 text-right text-xs text-muted font-mono tabular-nums">{isFolder ? '—' : formatBytes(entry.size, formatNumber)}</td>
                <td className="hidden lg:table-cell px-3 py-1.5 text-xs text-muted truncate">{isFolder ? t('filesystem.folder') : (entry.mime ?? '—')}</td>
                <td className="hidden md:table-cell px-3 py-1.5 text-xs text-muted whitespace-nowrap">{formatRelative(entry.modified)}</td>
                <td className="pr-2 py-1.5 text-right">
                  <DropdownMenu items={props.menuFor(entry)} label={t('filesystem.rowActions', { name: entry.name })} align="end"
                    buttonClassName="w-8 h-8 inline-flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <span aria-hidden>⋯</span>
                  </DropdownMenu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The folder's rows as tiles for folders of pictures: a square thumbnail, the name and the size, a corner checkbox. */
export function FileGrid(props: ViewProps) {
  const { t, formatNumber } = useTranslations(messages);
  const { rows, selection } = props;
  const grid = useRef<HTMLDivElement>(null);
  const columns = () => {
    const tiles = grid.current?.children;
    if (!tiles || tiles.length === 0) return 1;
    const top = (tiles[0] as HTMLElement).offsetTop;
    let count = 0;
    for (const tile of Array.from(tiles)) {
      if ((tile as HTMLElement).offsetTop !== top) break;
      count++;
    }
    return count >= rows.length ? 1 : Math.max(1, count);
  };
  const { refs, tabbable, onKeyDown } = useRowFocus(rows, props, columns);
  const selecting = selection.size > 0;

  return (
    <div
      ref={grid}
      role="list"
      aria-label={t('filesystem.list')}
      className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8 gap-3 transition-opacity ${props.stale ? 'opacity-60' : ''}`}
    >
      {rows.map((entry, index) => {
        const on = selection.has(entry.path);
        const isFolder = entry.type === 'directory';
        const kind = kindOf(entry);
        return (
          <div
            key={entry.path}
            role="listitem"
            ref={el => { if (el) refs.current.set(entry.path, el); else refs.current.delete(entry.path); }}
            tabIndex={entry.path === tabbable ? 0 : -1}
            aria-selected={on}
            aria-label={entry.name}
            onFocus={e => { if (e.target === e.currentTarget) props.onFocusPath(entry.path); }}
            onKeyDown={onKeyDown(entry, index)}
            onClick={(e: MouseEvent) => { if (selecting && !(e.target as HTMLElement).closest('button,a,input,label')) props.onToggle(entry, e.shiftKey); }}
            onDoubleClick={() => props.onOpen(entry)}
            onContextMenu={e => { e.preventDefault(); props.onContext(entry, { x: e.clientX, y: e.clientY }); }}
            {...dragHandlers(entry, props)}
            className={`group relative rounded-xl border p-2 bg-surface ${ROW_BASE} focus-visible:ring-inset ${on ? 'border-primary ring-1 ring-primary bg-primary/10' : 'border-border hover:border-border-strong hover:bg-control/50'}`}
          >
            <button type="button" onClick={() => props.onOpen(entry)} aria-label={isFolder ? t('filesystem.openFolder', { name: entry.name }) : t('filesystem.preview', { name: entry.name })} className="block w-full rounded-lg overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              <div className="aspect-square w-full">
                {isFolder
                  ? <div className="w-full h-full flex items-center justify-center bg-control/50"><FileIcon kind="directory" size={44} /></div>
                  : <Thumbnail entry={entry} fetch={props.fetch} className="w-full h-full" iconSize={36} />}
              </div>
            </button>
            <div className="mt-1.5 flex items-start gap-1 min-w-0">
              <div className="min-w-0 flex-1">
                <div className={`text-xs truncate ${isFolder ? 'text-accent font-medium' : 'text-text'}`} title={entry.name}>{entry.name}</div>
                <div className="text-[11px] text-subtle truncate">
                  {props.showFolder ? t('filesystem.inFolder', { folder: parentOf(entry.path) }) : isFolder ? t('filesystem.folder') : `${formatBytes(entry.size, formatNumber)}${kind === 'image' ? '' : ''}`}
                </div>
              </div>
              <DropdownMenu items={props.menuFor(entry)} label={t('filesystem.rowActions', { name: entry.name })} align="end"
                buttonClassName="w-7 h-7 -mr-1 inline-flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <span aria-hidden>⋯</span>
              </DropdownMenu>
            </div>
            <div className={`absolute top-3 left-3 rounded-md bg-popover/90 backdrop-blur-sm p-0.5 ${on || selecting ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'}`}>
              <SelectCheckbox checked={on} onToggle={range => props.onToggle(entry, range)} label={t('filesystem.selectRow', { name: entry.name })} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
