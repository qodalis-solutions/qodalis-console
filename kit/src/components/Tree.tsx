import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useComponentText } from './componentText';
import { isTypeaheadKey, useTypeahead } from './overlay';
import Spinner from './Spinner';

export interface TreeNode {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  /** Cells at the right end of the row, after everything else (the row's label takes the free space, so the cells of every row line up). */
  columns?: ReactNode;
  /** Dimmed text after the label (a row count, a type). */
  detail?: string;
  /** The node can be opened although `children` is not loaded yet: `onToggle` asks for them. */
  hasChildren?: boolean;
  children?: TreeNode[];
  /** The children are being fetched: an expanded node without `children` shows a loading row. */
  loading?: boolean;
  data?: unknown;
}

export interface TreeProps {
  nodes: readonly TreeNode[];
  /** The ids of the open nodes. */
  expanded: ReadonlySet<string>;
  /** A node was opened (`open` true) or closed; load its children when it has none yet. */
  onToggle: (node: TreeNode, open: boolean) => void;
  /** Enter or a double click. */
  onActivate: (node: TreeNode) => void;
  /** A right click, Shift+F10 or the ContextMenu key; `point` is where to open the menu. */
  onContextMenu?: (node: TreeNode, point: { x: number; y: number }) => void;
  /** The id of the selected node. */
  selected?: string;
  /** A click or Space. */
  onSelect?: (node: TreeNode) => void;
  /**
   * A control at the end of a row (a "⋯" menu), for the pointer: it sits next to the row's `treeitem`, not inside it
   * (so it is not part of the item's name), and its focusable elements are taken out of the Tab order. The keyboard
   * path to a node's actions is `onContextMenu` (Shift+F10, the ContextMenu key). Clicks on it do not select or activate the row.
   */
  renderActions?: (node: TreeNode) => ReactNode;
  /** With `renderActions`: a text every row is described by for screen readers (`aria-describedby`), e.g. "Shift+F10 opens the actions". */
  actionsLabel?: string;
  /** Accessible name of the tree. */
  label: string;
  /**
   * `list` makes the rows those of a table: at least 52px tall, a 1px divider between rows, 16px side padding, and an actions cell of a fixed width
   * (`sm:w-36`, right-aligned and centred) so a header row above can line its columns up. Default `compact` (object browsers).
   */
  variant?: 'compact' | 'list';
}

interface Row {
  node: TreeNode;
  level: number;
  parent: number;
  setSize: number;
  position: number;
  open: boolean;
  expandable: boolean;
}

const INDENT = 16;

const isExpandable = (node: TreeNode) => !!node.hasChildren || (node.children?.length ?? 0) > 0;

/**
 * A tree (`role="tree"`) for object browsers. Lazy: a node with `hasChildren` and no `children` is opened through
 * `onToggle`, which fetches them (set `loading` meanwhile). One item is tabbable; Up and Down move, Right opens a node
 * or goes to its first child, Left closes it or goes to its parent, Home and End jump, typing jumps by name, Enter
 * activates, Space selects. The context menu opens from a right click, Shift+F10 and the ContextMenu key. Node ids must
 * be unique in the whole tree (keys, focus and `expanded` all go by id). When the focused row disappears (its parent is
 * closed, `nodes` is replaced) the focus moves to the closest remaining row.
 */
export default function Tree({ nodes, expanded, onToggle, onActivate, onContextMenu, selected, onSelect, renderActions, actionsLabel, label, variant = 'compact' }: TreeProps) {
  const text = useComponentText();
  const typeahead = useTypeahead();
  const refs = useRef(new Map<string, HTMLDivElement>());
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const describedBy = useId();
  const actionHosts = useRef(new Map<string, HTMLSpanElement>());
  // The tree had the focus when it last moved (cleared when the focus went to another element on purpose)
  const hadFocus = useRef(false);
  const previous = useRef<{ id: string; parent: number }[]>([]);

  // Visible rows, in order; a loading row stands in for the children of an open node still being fetched
  const { rows, loadingAfter } = useMemo(() => {
    const out: Row[] = [];
    const loading = new Map<string, number>();
    const walk = (list: readonly TreeNode[], level: number, parent: number) => {
      list.forEach((node, i) => {
        const open = expanded.has(node.id);
        const at = out.push({ node, level, parent, setSize: list.length, position: i + 1, open, expandable: isExpandable(node) }) - 1;
        if (!open) return;
        if (node.children?.length) walk(node.children, level + 1, at);
        else if (node.hasChildren && node.loading) loading.set(node.id, level + 1);
      });
    };
    walk(nodes, 1, -1);
    return { rows: out, loadingAfter: loading };
  }, [nodes, expanded]);

  // Actions are pointer targets: none of their controls is a Tab stop
  useLayoutEffect(() => {
    actionHosts.current.forEach(host => {
      host.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]').forEach(el => {
        if (el.tabIndex !== -1) el.tabIndex = -1;
      });
    });
  });

  // The focused row is gone: the focus goes to its closest remaining ancestor, else to the row now at its place
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = rows.map(r => ({ id: r.node.id, parent: r.parent >= 0 ? r.parent : -1 }));
    if (!focused || rows.some(r => r.node.id === focused)) return;
    const at = old.findIndex(r => r.id === focused);
    let target: string | undefined;
    for (let p = at >= 0 ? old[at].parent : -1; p >= 0; p = old[p].parent) {
      if (rows.some(r => r.node.id === old[p].id)) { target = old[p].id; break; }
    }
    if (!target) target = rows[Math.min(Math.max(at, 0), rows.length - 1)]?.node.id;
    setFocused(target);
    if (target && hadFocus.current && (!document.activeElement || document.activeElement === document.body)) {
      refs.current.get(target)?.focus();
    }
  }, [rows, focused]);

  const tabbable = rows.find(r => r.node.id === focused)?.node.id ?? rows.find(r => r.node.id === selected)?.node.id ?? rows[0]?.node.id;

  function focusRow(index: number) {
    const row = rows[index];
    if (!row) return;
    setFocused(row.node.id);
    refs.current.get(row.node.id)?.focus();
  }

  function menuPoint(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    return { x: r.left + 16, y: r.bottom };
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, index: number) {
    if (e.target !== e.currentTarget) return;
    const row = rows[index];
    const { node } = row;
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      if (!onContextMenu) return;
      e.preventDefault();
      onContextMenu(node, menuPoint(e.currentTarget));
      return;
    }
    switch (e.key) {
      case 'ArrowDown': focusRow(Math.min(rows.length - 1, index + 1)); break;
      case 'ArrowUp': focusRow(Math.max(0, index - 1)); break;
      case 'Home': focusRow(0); break;
      case 'End': focusRow(rows.length - 1); break;
      case 'ArrowRight':
        if (row.expandable && !row.open) onToggle(node, true);
        else if (row.open && rows[index + 1]?.parent === index) focusRow(index + 1);
        break;
      case 'ArrowLeft':
        if (row.expandable && row.open) onToggle(node, false);
        else if (row.parent >= 0) focusRow(row.parent);
        break;
      case 'Enter': onActivate(node); break;
      case ' ': onSelect?.(node); break;
      default:
        if (isTypeaheadKey(e)) {
          const next = typeahead(e.key, rows.map(r => r.node.label), rows.map(() => false), index);
          if (next !== index) focusRow(next);
        }
        return;
    }
    e.preventDefault();
  }

  const selectable = onSelect !== undefined || selected !== undefined;
  const hasActions = !!renderActions;
  const list = variant === 'list';
  return (
    <>
      <div role="tree" aria-label={label} className="text-sm text-text">
        {rows.map((row, index) => {
          const { node } = row;
          return (
            <div key={node.id} className={list ? 'border-b border-border last:border-b-0' : undefined}>
              <div
                className={`group flex items-center hover:bg-control-hover ${list ? 'min-h-[52px] px-4' : 'rounded-md'} ${selected === node.id ? 'bg-control-hover text-heading' : ''}`}
              >
                <div
                  ref={el => { if (el) refs.current.set(node.id, el); else refs.current.delete(node.id); }}
                  role="treeitem"
                  aria-level={row.level}
                  aria-setsize={row.setSize}
                  aria-posinset={row.position}
                  aria-expanded={row.expandable ? row.open : undefined}
                  aria-selected={selectable ? selected === node.id : undefined}
                  aria-describedby={hasActions && actionsLabel ? describedBy : undefined}
                  tabIndex={node.id === tabbable ? 0 : -1}
                  onFocus={e => { if (e.target === e.currentTarget) { hadFocus.current = true; setFocused(node.id); } }}
                  onBlur={e => { if (e.relatedTarget) hadFocus.current = false; }}
                  onKeyDown={e => onKeyDown(e, index)}
                  onClick={() => { setFocused(node.id); onSelect?.(node); }}
                  onDoubleClick={() => onActivate(node)}
                  onContextMenu={e => {
                    if (!onContextMenu) return;
                    e.preventDefault();
                    onContextMenu(node, { x: e.clientX, y: e.clientY });
                  }}
                  style={{ paddingLeft: (row.level - 1) * INDENT + (list ? 0 : 4) }}
                  className={`flex flex-1 min-w-0 items-center gap-1.5 ${list ? 'min-h-[52px]' : 'min-h-8'} pr-2 rounded-md cursor-default select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${node.columns ? 'flex-wrap py-1 sm:flex-nowrap sm:py-0' : ''}`}
                >
                  <span
                    aria-hidden
                    data-chevron=""
                    onClick={e => { if (row.expandable) { e.stopPropagation(); onToggle(node, !row.open); } }}
                    onDoubleClick={e => e.stopPropagation()}
                    className="inline-flex w-5 h-5 shrink-0 items-center justify-center text-muted"
                  >
                    {row.expandable && (
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform motion-reduce:transition-none ${row.open ? 'rotate-90' : ''}`}>
                        <path d="M3.5 1.5L7 5L3.5 8.5" />
                      </svg>
                    )}
                  </span>
                  {node.icon && <span aria-hidden className="inline-flex shrink-0 text-muted">{node.icon}</span>}
                  <span className={`truncate ${node.columns ? 'min-w-0' : ''}`}>{node.label}</span>
                  {node.badge}
                  {node.detail && <span className={`ml-1 text-xs text-subtle truncate ${list && node.columns ? 'hidden sm:inline' : ''}`}>{node.detail}</span>}
                  {node.columns && <span className="flex w-full min-w-0 shrink-0 items-center gap-3 pl-[26px] sm:ml-auto sm:w-auto sm:pl-0">{node.columns}</span>}
                </div>
                {renderActions && (
                  <span
                    ref={el => { if (el) actionHosts.current.set(node.id, el); else actionHosts.current.delete(node.id); }}
                    className={list ? 'flex shrink-0 items-center justify-end sm:w-36' : 'shrink-0 pl-1 pr-2'}
                  >
                    {renderActions(node)}
                  </span>
                )}
              </div>
              {loadingAfter.has(node.id) && (
                <div
                  role="treeitem"
                  aria-level={loadingAfter.get(node.id)}
                  aria-disabled
                  style={{ paddingLeft: (loadingAfter.get(node.id)! - 1) * INDENT + 4 + 20 }}
                  className="flex items-center gap-2 min-h-8 text-xs text-muted"
                >
                  <Spinner size={12} />
                  {text('treeLoading')}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {hasActions && actionsLabel && <span id={describedBy} className="sr-only">{actionsLabel}</span>}
    </>
  );
}
