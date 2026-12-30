import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragMoveEvent,
} from '@dnd-kit/core';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { ButtonGroup, EmptyState, type DropdownMenuItem } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import { DEVICES, type Device, type FlatRow } from './model';
import { hiddenDevices } from './styleModel';
import { visibleRows } from './layoutModel';
import { planDrop, rowInfo, summaryOf, type DropPlan, type DropZone, type RowInfo } from './outlineModel';

/** What the outline does to the blocks; every function is stable (the rows are memoised). */
export interface OutlineActions {
  select: (id: string) => void;
  /** Enter on a row, double click: go to the block's form. */
  edit: (id: string) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  moveBy: (id: string, delta: number) => void;
  nest: (id: string) => void;
  unnest: (id: string) => void;
  toggleHide: (id: string, device: Device) => void;
  copy: (id: string) => void;
  paste: () => void;
  /** Puts the focus in the block library with `id` selected (the new block goes inside it). */
  addInside: (id: string) => void;
  drop: (activeId: string, plan: DropPlan) => void;
  /** The pointer is over the row of this block (`null`: it left): the canvas shows the block's hover outline. */
  hover?: (id: string | null) => void;
}

export interface OutlineProps {
  doc: PageDocument;
  rows: FlatRow[];
  catalog: Catalog;
  selectedId: string | null;
  /** Ids of the blocks that have validation errors. */
  errored: ReadonlySet<string>;
  readOnly: boolean;
  canPaste: boolean;
  actions: OutlineActions;
  /** The folded blocks (their children are not listed). */
  collapsed?: ReadonlySet<string>;
  onToggleCollapse?: (id: string, fold: boolean) => void;
  /** The block the pointer is over in the canvas: its row is highlighted. */
  hoveredId?: string | null;
  /** The device chosen in the top bar: the eye of a row hides the block on it. */
  device?: Device;
  /** Called every time a row renders (tests count them). */
  onRowRender?: (id: string) => void;
}

const NONE: ReadonlySet<string> = new Set();

interface RowProps {
  id: string;
  title: string;
  summary: string;
  depth: number;
  container: boolean;
  hidden: string;
  selected: boolean;
  focusable: boolean;
  errored: boolean;
  readOnly: boolean;
  canPaste: boolean;
  /** A container with blocks inside: it can be folded. */
  foldable: boolean;
  folded: boolean;
  /** The block is hidden on the device chosen in the top bar. */
  hiddenHere: boolean;
  device: Device;
  /** The pointer is over the block in the canvas. */
  linked: boolean;
  onToggle?: (id: string, fold: boolean) => void;
  /** The drop indicator when this row is under the dragged block. */
  drop: { zone: DropZone; valid: boolean } | null;
  info: RowInfo | null;
  actions: OutlineActions;
  onRender?: (id: string) => void;
}


const Eye = ({ off }: { off: boolean }) => (
  <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M3 3l18 18" />}
  </svg>
);

const Row = memo(function Row({ id, title, summary, depth, container, hidden, selected, focusable, errored, readOnly, canPaste, foldable, folded, hiddenHere, device, linked, onToggle, drop, info, actions, onRender }: RowProps) {
  const { t } = useI18n();
  onRender?.(id);
  const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({ id, disabled: readOnly });
  const { setNodeRef: setDropRef } = useDroppable({ id, disabled: readOnly });
  const setRef = useCallback((el: HTMLDivElement | null) => {
    setDragRef(el);
    setDropRef(el);
  }, [setDragRef, setDropRef]);
  const hiddenOn = hidden ? (hidden.split(',') as Device[]) : [];
  const label = summary ? `${title}: ${summary}` : title;

  let menu: React.ReactNode = null;
  if (selected && info) {
    const hideItems: DropdownMenuItem[] = DEVICES.map(device => ({
      key: `hide-${device}`,
      label: hiddenOn.includes(device) ? t('site.outline.showOn', { device: t(`site.form.device.${device}`) }) : t('site.outline.hideOn', { device: t(`site.form.device.${device}`) }),
      onSelect: () => actions.toggleHide(id, device),
    }));
    const overflow: DropdownMenuItem[] = [
      ...(readOnly ? [] : [
        { key: 'nest', label: t('site.outline.nest'), disabled: !info.canNest, title: info.canNest ? undefined : t('site.outline.nestOff'), onSelect: () => actions.nest(id) },
        { key: 'unnest', label: t('site.outline.unnest'), disabled: !info.canUnnest, title: info.canUnnest ? undefined : t('site.outline.unnestOff'), onSelect: () => actions.unnest(id) },
        ...hideItems,
        ...(container ? [{ key: 'addInside', label: t('site.outline.addInside'), onSelect: () => actions.addInside(id) }] : []),
      ]),
      { key: 'copy', label: t('site.outline.copy'), onSelect: () => actions.copy(id) },
      ...(readOnly ? [] : [{ key: 'paste', label: t('site.outline.paste'), disabled: !canPaste, title: canPaste ? undefined : t('site.outline.pasteOff'), onSelect: () => actions.paste() }]),
    ];
    menu = (
      <div className="flex items-center gap-2 pb-1 pt-0.5">
        <ButtonGroup
          label={t('site.outline.actionsFor', { name: title })}
          labels="never"
          items={readOnly ? [] : [
            { key: 'duplicate', label: t('site.outline.duplicate'), icon: <span aria-hidden>⧉</span>, onClick: () => actions.duplicate(id) },
            { key: 'up', label: t('site.outline.moveUp'), icon: <span aria-hidden>↑</span>, disabled: info.first, onClick: () => actions.moveBy(id, -1) },
            { key: 'down', label: t('site.outline.moveDown'), icon: <span aria-hidden>↓</span>, disabled: info.last, onClick: () => actions.moveBy(id, 1) },
            { key: 'delete', label: t('site.outline.delete'), icon: <span aria-hidden>✕</span>, tone: 'danger', onClick: () => actions.remove(id) },
          ]}
          overflow={overflow}
        />
      </div>
    );
  }

  const line = drop ? (drop.valid ? 'bg-primary' : 'bg-error') : '';
  return (
    <div
      ref={setRef}
      role="treeitem"
      aria-level={depth}
      aria-selected={selected}
      aria-expanded={foldable ? !folded : undefined}
      aria-label={label}
      aria-invalid={errored || undefined}
      tabIndex={focusable ? 0 : -1}
      data-row-id={id}
      data-hovered={linked || undefined}
      onMouseEnter={() => actions.hover?.(id)}
      onMouseLeave={() => actions.hover?.(null)}
      onClick={e => {
        if ((e.target as HTMLElement).closest('button, [role="menu"]')) return;
        actions.select(id);
      }}
      onDoubleClick={e => {
        if (!(e.target as HTMLElement).closest('button')) actions.edit(id);
      }}
      style={{ paddingLeft: `${(depth - 1) * 16 + 4}px` }}
      className={`relative rounded-lg text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? 'bg-primary/10' : linked ? 'bg-control-hover' : 'hover:bg-control-hover'} ${linked && !selected ? 'ring-1 ring-primary/50' : ''} ${isDragging ? 'opacity-40' : ''} ${drop?.zone === 'inside' ? (drop.valid ? 'ring-2 ring-primary' : 'ring-2 ring-error') : ''}`}
    >
      {drop && drop.zone !== 'inside' && <span aria-hidden className={`pointer-events-none absolute left-1 right-1 h-0.5 rounded ${line} ${drop.zone === 'before' ? 'top-0' : 'bottom-0'}`} />}
      <div className="flex min-h-9 items-center gap-1 pr-1">
        {!readOnly && (
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...listeners}
            {...attributes}
            tabIndex={-1}
            aria-label={t('site.outline.drag', { name: title })}
            title={t('site.outline.dragHint')}
            className="shrink-0 cursor-grab touch-none rounded px-1 text-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span aria-hidden>⠿</span>
          </button>
        )}
        {foldable ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={folded ? t('site.canvas.layers.expand', { name: title }) : t('site.canvas.layers.collapse', { name: title })}
            onClick={() => onToggle?.(id, !folded)}
            className="shrink-0 rounded px-0.5 text-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span aria-hidden className={`inline-block text-[10px] transition-transform motion-reduce:transition-none ${folded ? '' : 'rotate-90'}`}>▶</span>
          </button>
        ) : (
          <span aria-hidden className="w-3 shrink-0" />
        )}
        <span className={`min-w-0 flex-1 truncate ${hiddenHere ? 'opacity-60' : ''}`}>
          <span className={`font-medium ${selected ? 'text-heading' : 'text-text'}`}>{title}</span>
          {summary && <span className="ml-2 text-xs text-muted">{summary}</span>}
        </span>
        {hiddenOn.length > 0 && (
          <span className="shrink-0 text-xs text-subtle" title={t('site.outline.hiddenOn', { devices: hiddenOn.map(d => t(`site.form.device.${d}`)).join(', ') })} role="img" aria-label={t('site.outline.hiddenOn', { devices: hiddenOn.map(d => t(`site.form.device.${d}`)).join(', ') })}>
            <span aria-hidden>⊘</span>
          </span>
        )}
        {!readOnly && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={hiddenHere ? t('site.canvas.layers.show', { name: title, device: t(`site.form.device.${device}`) }) : t('site.canvas.layers.hide', { name: title, device: t(`site.form.device.${device}`) })}
            onClick={() => actions.toggleHide(id, device)}
            className={`shrink-0 rounded px-0.5 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${hiddenHere ? 'text-warning' : 'text-subtle'}`}
          >
            <Eye off={hiddenHere} />
          </button>
        )}
        {errored && <span role="img" aria-label={t('site.outline.hasErrors')} title={t('site.outline.hasErrors')} className="h-2 w-2 shrink-0 rounded-full bg-error" />}
      </div>
      {menu}
    </div>
  );
});

/** A stable object: a new one every render would make every row render again (dnd-kit's context depends on it). */
const POINTER_OPTIONS = { activationConstraint: { distance: 5 } };

const collisions: CollisionDetection = args => {
  const hit = pointerWithin(args);
  return hit.length > 0 ? hit : closestCenter(args);
};

/**
 * The block tree of the page: one row per block (indented by depth), roving tabindex (`role="tree"`), selection by click or the
 * arrow keys, Enter for the block's form, Delete, Alt+Up/Down to move, drag and drop to reorder and to nest.
 */
function Outline({ doc, rows: allRows, catalog, selectedId, errored, readOnly, canPaste, actions, collapsed = NONE, onToggleCollapse, hoveredId = null, device = 'desktop', onRowRender }: OutlineProps) {
  const { t, blockTitle } = useI18n();
  const tree = useRef<HTMLDivElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [plan, setPlan] = useState<DropPlan | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, POINTER_OPTIONS), useSensor(KeyboardSensor));

  const titles = useMemo(() => {
    const map = new Map<string, string>(catalog.blocks.map(b => [b.type, blockTitle(b.type, b.title)]));
    return map;
    // blockTitle is re-created every render; the catalogue and the language decide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, t]);
  const containers = useMemo(() => new Set(catalog.blocks.filter(b => b.container).map(b => b.type)), [catalog]);
  const info = useMemo(() => (selectedId ? rowInfo(doc, catalog, selectedId) : null), [doc, catalog, selectedId]);
  const rows = useMemo(() => visibleRows(allRows, collapsed), [allRows, collapsed]);
  const rowById = useMemo(() => new Map(allRows.map(r => [r.block.id, r])), [allRows]);
  const nameOf = (id: string) => {
    const row = rowById.get(id);
    return row ? (titles.get(row.block.type) ?? row.block.type) : id;
  };
  const focusId = selectedId && rows.some(r => r.block.id === selectedId) ? selectedId : (rows[0]?.block.id ?? null);

  // The selected row keeps the focus after a keyboard action (a moved or deleted row is re-rendered in a new place)
  useEffect(() => {
    if (focusTick === 0) return;
    const el = selectedId ? tree.current?.querySelector<HTMLElement>(`[data-row-id="${selectedId}"]`) : tree.current?.querySelector<HTMLElement>('[role="treeitem"]');
    el?.focus();
    // only a keyboard action asks for it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);
  const refocus = () => setFocusTick(n => n + 1);
  // A block selected elsewhere (the canvas, a new block) is brought into view in the list
  useEffect(() => {
    if (!selectedId) return;
    tree.current?.querySelector<HTMLElement>(`[data-row-id="${selectedId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'treeitem') return;
    const id = target.dataset.rowId;
    if (!id) return;
    const index = rows.findIndex(r => r.block.id === id);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (e.altKey) {
        if (!readOnly) {
          refocus();
          actions.select(id);
          actions.moveBy(id, e.key === 'ArrowDown' ? 1 : -1);
        }
        return;
      }
      const next = rows[index + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        refocus();
        actions.select(next.block.id);
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next = e.key === 'Home' ? rows[0] : rows[rows.length - 1];
      if (next) {
        refocus();
        actions.select(next.block.id);
      }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const row = rows[index];
      const foldable = !!row?.block.children?.length && containers.has(row.block.type);
      const folded = collapsed.has(id);
      if (e.key === 'ArrowRight') {
        if (foldable && folded) {
          e.preventDefault();
          onToggleCollapse?.(id, false);
        } else if (foldable) {
          e.preventDefault();
          refocus();
          actions.select(row.block.children![0].id);
        }
      } else if (foldable && !folded) {
        e.preventDefault();
        onToggleCollapse?.(id, true);
      } else if (row?.parentId) {
        e.preventDefault();
        refocus();
        actions.select(row.parentId);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      actions.select(id);
      actions.edit(id);
    } else if (e.key === 'Delete' && !readOnly) {
      e.preventDefault();
      refocus();
      actions.select(id);
      actions.remove(id);
    }
  };

  const ratioOf = (event: DragMoveEvent): number | null => {
    const over = event.over;
    if (!over) return null;
    const start = event.activatorEvent as Partial<PointerEvent>;
    const translated = event.active.rect.current.translated;
    const y = typeof start.clientY === 'number' ? start.clientY + event.delta.y : translated ? translated.top + translated.height / 2 : null;
    if (y === null || over.rect.height === 0) return 0.5;
    return Math.max(0, Math.min(1, (y - over.rect.top) / over.rect.height));
  };
  const onDragMove = (event: DragMoveEvent) => {
    const ratio = ratioOf(event);
    const next = ratio === null ? null : planDrop(doc, catalog, String(event.active.id), String(event.over!.id), ratio);
    setPlan(prev => (prev?.overId === next?.overId && prev?.zone === next?.zone && prev?.valid === next?.valid ? prev : next));
  };
  const reasonText = (p: DropPlan) => (p.reason ? t(`site.outline.drop.${p.reason}`) : '');

  const announcements: Announcements = {
    onDragStart: ({ active }) => t('site.outline.announce.start', { name: nameOf(String(active.id)) }),
    onDragOver: ({ active, over }) => (over ? t('site.outline.announce.over', { name: nameOf(String(active.id)), target: nameOf(String(over.id)) }) : undefined),
    onDragEnd: ({ active, over }) => (over ? t('site.outline.announce.end', { name: nameOf(String(active.id)), target: nameOf(String(over.id)) }) : t('site.outline.announce.cancel', { name: nameOf(String(active.id)) })),
    onDragCancel: ({ active }) => t('site.outline.announce.cancel', { name: nameOf(String(active.id)) }),
  };

  if (rows.length === 0) {
    return (
      <EmptyState
        message={t('site.outline.empty')}
        detail={readOnly ? t('site.outline.emptyReadOnly') : t('site.outline.emptyHint')}
        action={readOnly ? undefined : <button type="button" className={BUTTON} onClick={() => actions.addInside('')}>{t('site.outline.chooseBlock')}</button>}
      />
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragMove={onDragMove}
      onDragOver={onDragMove}
      onDragEnd={({ active }) => {
        if (plan?.valid) actions.drop(String(active.id), plan);
        setPlan(null);
      }}
      onDragCancel={() => setPlan(null)}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('site.outline.dragInstructions') } }}
    >
      <div ref={tree} role="tree" aria-label={t('site.outline.title')} aria-orientation="vertical" onKeyDown={onKeyDown} className="space-y-0.5">
        {rows.map(row => {
          const { block } = row;
          const selected = block.id === selectedId;
          const foldable = !!block.children?.length && containers.has(block.type);
          return (
            <Row
              key={block.id}
              id={block.id}
              title={titles.get(block.type) ?? block.type}
              summary={summaryOf(block)}
              depth={row.depth}
              container={containers.has(block.type)}
              hidden={hiddenDevices(block).join(',')}
              selected={selected}
              focusable={block.id === focusId}
              errored={errored.has(block.id)}
              readOnly={readOnly}
              canPaste={canPaste}
              foldable={foldable}
              folded={foldable && collapsed.has(block.id)}
              hiddenHere={hiddenDevices(block).includes(device)}
              device={device}
              linked={hoveredId === block.id}
              onToggle={onToggleCollapse}
              drop={plan?.overId === block.id ? { zone: plan.zone, valid: plan.valid } : null}
              info={selected ? info : null}
              actions={actions}
              onRender={onRowRender}
            />
          );
        })}
      </div>
      <p role="status" aria-live="polite" className={`mt-2 min-h-4 text-xs ${plan && !plan.valid ? 'text-error' : 'sr-only'}`}>{plan && !plan.valid ? reasonText(plan) : ''}</p>
    </DndContext>
  );
}

export default memo(Outline);
