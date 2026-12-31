import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { ContextMenu, MENU_SEPARATOR, Tooltip, type DropdownMenuItem } from '@qodalis/console-kit';
import { BlockIcon } from '../blockIcons';
import { useI18n } from '../../i18n';
import { DEVICES, findBlock, type Device, type FlatRow, type Target } from '../model';
import { rowInfo, type DropPlan } from '../outlineModel';
import { attachPreview, type PreviewAttachment } from '../previewAttach';
import BlockPicker from './BlockPicker';
import { arrowSelection, isNoop, planForSlot } from './canvasModel';
import { actionBlocks, placeholderBlocks } from '../actionLinks';
import { actionButtonRects, placeholderButtonRects, clickTarget, freeAbove, gapNear, isVisible, NARROW_BLOCK, pathTo, placeBar, placeTag, placeToolbar, type ClickWalk, type Point, type Rect, type Slot } from './geometry';
import { useCanvasDrag, type DragSource } from './useCanvasDrag';
import { useCanvasGeometry } from './useCanvasGeometry';
import InPlaceOverlay from './InPlaceOverlay';
import { hiddenDevices } from '../styleModel';
import { useInPlaceEdit } from './useInPlaceEdit';

/** What the canvas does to the page (the editor's actions; the outline uses the same ones). */
export interface CanvasActions {
  select: (id: string) => void;
  /** Nothing selected: the page's own settings. */
  selectPage: () => void;
  edit: (id: string) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  moveBy: (id: string, delta: number) => void;
  toggleHide: (id: string, device: Device) => void;
  copy: (id: string) => void;
  paste: () => void;
  drop: (activeId: string, plan: DropPlan) => void;
  /** A new block of `type` at `target`; it is selected. */
  addAt: (type: string, target: Target) => void;
  /** Sets settings of a block (the in-place edit of a text or a picture): one undo step. */
  setSettings: (id: string, patch: Record<string, unknown>) => void;
  /** Keeps the block (with what is inside it) as a saved block of the site; absent: the menu does not offer it. */
  saveAsSnippet?: (id: string) => void;
  /** Turns the block into a shared block (a part used by this page through a `shared` block); absent: the menu does not offer it. */
  convertToShared?: (id: string) => void;
}

/** A part of the page that has an editor of its own: the site's header or footer, or the part a `shared` block shows. */
export interface PartRegion {
  id: string;
  kind: 'header' | 'footer' | 'shared';
}

/** What the block library calls to start a drag onto the canvas. */
export interface CanvasApi {
  startLibraryDrag: (type: string, clientX: number, clientY: number) => void;
}

export interface CanvasProps {
  /** The preview's iframe and the document it loaded (null until it did). */
  frame: RefObject<HTMLIFrameElement | null>;
  frameDoc: Document | null;
  /** Anything that changes what the frame shows (the rendered html, the device): the overlays are measured again. */
  renderKey?: unknown;
  /** The frame is shown at this scale (the zoom). */
  scale?: number;
  /** A block the pointer is over elsewhere (a row of the layers): it gets the hover outline too. */
  hoveredId?: string | null;
  /** The block the pointer is over in the page (`null`: none), for the layers to highlight. */
  onHover?: (id: string | null) => void;
  page: PageDocument;
  catalog: Catalog;
  /** The ids of the block packs whose blocks fill in with a script on the live page (never run here): their blocks carry a note. */
  scriptPacks?: ReadonlySet<string>;
  rows: FlatRow[];
  selectedId: string | null;
  scrollToSelected: boolean;
  pageKind: 'page' | 'item';
  /**
   * The part editor: the id of the part being edited. Its own elements are edited in place (any other part stays foreign), and only
   * blocks that exist in `page` (the part's document) are hovered, selected, dragged or given a menu: the neutral shell around the
   * part is not the editor's.
   */
  ownPartId?: string | null;
  /** The page editor: opens the editor of a part the page shows (double click on it, "Edit header" over it, the toolbar of a shared block). */
  onEditPart?: (part: PartRegion) => void;
  readOnly: boolean;
  canPaste: boolean;
  actions: CanvasActions;
  apiRef?: MutableRefObject<CanvasApi | null>;
  /** A text of the page is being edited in place (or not any more): the preview does not render into the page meanwhile. */
  onEditing?: (active: boolean) => void;
  /** The scroll area with the frame in it. */
  children: ReactNode;
}

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="menu"], [data-canvas-popup]';
/** A bar button is 28 px square; the bar adds its padding and border. */
const BAR_BUTTON = 28;
const BAR_HEIGHT = BAR_BUTTON + 6;
const CHIP_HEIGHT = 20;
const MARK_SIZE = 20;
/** The width of a bar with `count` buttons (the bar is always the compact icon bar). */
const barWidthOf = (count: number) => count * BAR_BUTTON + (count - 1) * 2 + 10;
const GAP_PX = 14;
const GAP_HIDE_MS = 300;
type MenuEntry = DropdownMenuItem | typeof MENU_SEPARATOR;

/** The part of the page an element is in, when it has an editor of its own (the built-in header and footer are no parts). */
function partRegionOf(el: Element | null | undefined): PartRegion | null {
  const root = el?.closest?.('[data-qs-part]');
  const id = root?.getAttribute('data-qs-part') ?? '';
  if (!root || !id || id.startsWith('builtin-')) return null;
  return { id, kind: root.localName === 'header' ? 'header' : root.localName === 'footer' ? 'footer' : 'shared' };
}

const sameSlot = (a: Slot | null, b: Slot | null) => (a === null ? b === null : !!b && a.parentId === b.parentId && a.index === b.index);

function BarButton({ label, tip, onClick, disabled, danger, children, ...rest }: { label: string; tip?: string; onClick?: () => void; disabled?: boolean; danger?: boolean; children: ReactNode } & Record<string, unknown>) {
  return (
    <Tooltip content={() => tip ?? label}>
      {describedBy => (
        <button
          type="button"
          aria-label={label}
          aria-describedby={describedBy}
          disabled={disabled}
          onClick={onClick}
          {...rest}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-sm hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 ${danger ? 'text-error' : 'text-text'}`}
        >
          <span aria-hidden>{children}</span>
        </button>
      )}
    </Tooltip>
  );
}

/**
 * The editing layer over the preview frame. The frame stays a script-free document; this component attaches handlers to it (click selects,
 * a click on the selected block selects its parent, hover, right click, keys) and draws everything else in the parent, over the frame:
 * hover chip, selection outline with its toolbar and breadcrumb, "+" handles between blocks, the block picker, the context menu and the
 * drop indicator of a drag. It is also the keyboard surface: a `role="group"` that takes the focus, with the arrow keys, Delete and the
 * Ctrl/Cmd shortcuts (keys pressed inside the frame are forwarded to it).
 */
export default function Canvas({ frame, frameDoc, renderKey, scale = 1, hoveredId = null, onHover, page, catalog, scriptPacks, rows, selectedId, scrollToSelected, pageKind, ownPartId, onEditPart, readOnly, canPaste, actions, apiRef, onEditing, children }: CanvasProps) {
  const { t, blockTitle } = useI18n();
  const wrapper = useRef<HTMLDivElement>(null);
  const geo = useCanvasGeometry({ frame, wrapper, doc: frameDoc, scale, renderKey });
  const containers = useMemo(() => new Set(catalog.blocks.filter(b => b.container).map(b => b.type)), [catalog]);
  const titleOf = (type: string) => blockTitle(type, catalog.blocks.find(b => b.type === type)?.title ?? type);

  const [hover, setHover] = useState<string | null>(null);
  const [gap, setGap] = useState<Slot | null>(null);
  const [menu, setMenu] = useState<{ id: string; point: Point } | null>(null);
  const [picker, setPicker] = useState<{ target: Target; anchor: Point } | null>(null);
  const gapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const walk = useRef<ClickWalk | null>(null);
  const attached = useRef<PreviewAttachment | null>(null);

  const onHoverRef = useRef(onHover);
  useEffect(() => {
    onHoverRef.current = onHover;
  });
  useEffect(() => {
    onHoverRef.current?.(hover);
  }, [hover]);
  useEffect(() => () => onHoverRef.current?.(null), []);

  const rootRect = useMemo<Rect | null>(() => (geo.viewport ? { left: 0, top: 0, width: geo.viewport.width, height: geo.viewport.height } : null), [geo.viewport]);

  const drag = useCanvasDrag({
    geo,
    doc: page,
    catalog,
    pageKind,
    containers,
    rootRect,
    onDrop: (source, insertion) => {
      const { slot } = insertion;
      if (source.kind === 'new') {
        actions.addAt(source.type, { parentId: slot.parentId, index: slot.empty ? undefined : slot.index });
        return;
      }
      const plan = planForSlot(page, catalog, source.id, slot);
      if (plan?.valid && !isNoop(page, source.id, plan)) actions.drop(source.id, plan);
    },
  });

  // Everything the frame's handlers need, as of the last render
  const [hoverField, setHoverField] = useState<Element | null>(null);
  // The header or footer of the site the pointer is over (they are no blocks of the page): "Edit header" shows over it
  const [region, setRegion] = useState<{ part: PartRegion; rect: Rect } | null>(null);
  const regionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepRegion = useCallback(() => {
    if (regionTimer.current) clearTimeout(regionTimer.current);
    regionTimer.current = null;
  }, []);
  const clearRegionSoon = useCallback(() => {
    if (regionTimer.current) clearTimeout(regionTimer.current);
    regionTimer.current = setTimeout(() => setRegion(null), GAP_HIDE_MS);
  }, []);
  useEffect(() => () => {
    if (regionTimer.current) clearTimeout(regionTimer.current);
  }, []);
  const inplace = useInPlaceEdit({
    frameDoc,
    readOnly,
    page,
    catalog,
    pageKind,
    ownPartId,
    selectedId,
    select: actions.select,
    setSettings: actions.setSettings,
    onEditing: active => {
      if (active) {
        setHover(null);
        setGap(null);
        setMenu(null);
        setPicker(null);
        setHoverField(null);
      }
      onEditing?.(active);
    },
    refocus: () => wrapper.current?.focus(),
  });
  const live = useRef({ geo, page, catalog, containers, rootRect, selectedId, readOnly, actions, drag, gap, inplace, ownPartId, onEditPart });
  useEffect(() => {
    live.current = { geo, page, catalog, containers, rootRect, selectedId, readOnly, actions, drag, gap, inplace, ownPartId, onEditPart };
  });

  const clearGapSoon = useCallback(() => {
    if (gapTimer.current) clearTimeout(gapTimer.current);
    gapTimer.current = setTimeout(() => setGap(null), GAP_HIDE_MS);
  }, []);
  const keepGap = useCallback(() => {
    if (gapTimer.current) clearTimeout(gapTimer.current);
    gapTimer.current = null;
  }, []);
  useEffect(() => () => {
    if (gapTimer.current) clearTimeout(gapTimer.current);
  }, []);

  const closeAll = useCallback(() => {
    setHover(null);
    setGap(null);
    setMenu(null);
    setPicker(null);
  }, []);

  // --- The frame's document
  useEffect(() => {
    if (!frameDoc) return;
    const select = (id: string) => {
      if (id !== live.current.selectedId) live.current.actions.select(id);
    };
    // The part editor: only blocks of the part's own document count (the shell around it is no block of the editor's)
    const mine = (chain: string[]) => {
      const L = live.current;
      return L.ownPartId ? chain.filter(id => !!findBlock(L.page, id)) : chain;
    };
    const handle = attachPreview(frameDoc, {
      onClick: (rawChain, at, event) => {
        const chain = mine(rawChain);
        const L = live.current;
        if (L.inplace.isEditing()) return;
        setMenu(null);
        setPicker(null);
        L.inplace.clearFloating();
        if (L.drag.justDragged()) return;
        const target = event.target as Element | null;
        // a click on the picture of the selected block replaces the picture
        const img = target?.closest?.('img[data-qs-media]');
        if (img && !L.readOnly && L.selectedId && img.closest('[data-block-id]')?.getAttribute('data-block-id') === L.selectedId && L.inplace.replacePicture(img)) return;
        // the second click of a double click on text edits it: it does not walk up to the parent block
        if (event.detail >= 2 && target?.closest?.('[data-qs-field]')) {
          const id = chain[chain.length - 1];
          if (id) select(id);
          return;
        }
        const result = clickTarget(chain, L.selectedId, walk.current, Date.now(), at.x, at.y);
        walk.current = result.walk;
        if (result.id) select(result.id);
      },
      onDoubleClick: (target, _chain, at) => {
        const L = live.current;
        // a part the page shows (header, footer, shared block) is edited in its own editor
        const own = !L.ownPartId && L.onEditPart ? partRegionOf(target) : null;
        if (own) {
          L.onEditPart!(own);
          return;
        }
        const field = target?.closest?.('[data-qs-field]');
        if (field) L.inplace.start(field, { x: at.x, y: at.y });
      },
      onMove: (rawChain, at, target) => {
        const chain = mine(rawChain);
        const L = live.current;
        if (L.inplace.isEditing()) return;
        const field = L.drag.drag ? null : (L.inplace.editableAt(target)?.el ?? null);
        setHoverField(prev => (prev === field ? prev : field));
        if (L.drag.drag) return;
        // the site's header or footer: "Edit header" over it (not a shared block: it is a block, its toolbar has the button)
        const over = !L.ownPartId && L.onEditPart ? partRegionOf(target) : null;
        if (over && over.kind !== 'shared') {
          keepRegion();
          const el = target?.closest?.('[data-qs-part]');
          const r = el?.getBoundingClientRect();
          if (r) {
            const rect = { left: r.left * L.geo.scale, top: r.top * L.geo.scale, width: r.width * L.geo.scale, height: r.height * L.geo.scale };
            setRegion(prev => (prev && prev.part.id === over.id && prev.rect.left === rect.left && prev.rect.top === rect.top && prev.rect.width === rect.width && prev.rect.height === rect.height ? prev : { part: over, rect }));
          }
        } else clearRegionSoon();
        setHover(prev => {
          const next = chain[chain.length - 1] ?? null;
          return prev === next ? prev : next;
        });
        if (L.readOnly) return;
        const p = L.geo.fromFrame(at.x, at.y);
        const near = gapNear(L.page, L.geo.rects, L.containers, p.x, p.y, GAP_PX, L.rootRect);
        if (near) {
          keepGap();
          setGap(prev => (sameSlot(prev, near) ? prev : near));
        } else if (L.gap) clearGapSoon();
      },
      onLeave: () => {
        setHover(null);
        setHoverField(null);
        clearGapSoon();
        clearRegionSoon();
      },
      onDown: (rawChain, at) => {
        const chain = mine(rawChain);
        const L = live.current;
        const id = chain[chain.length - 1];
        if (L.inplace.isEditing() || L.readOnly || !id || id !== L.selectedId) return;
        L.drag.press({ kind: 'move', id }, L.geo.fromFrame(at.x, at.y));
      },
      onContextMenu: (rawChain, at, event) => {
        const chain = mine(rawChain);
        const L = live.current;
        const id = chain[chain.length - 1];
        if (!id || L.inplace.isEditing()) return;
        event.preventDefault();
        select(id);
        const client = L.geo.toClient(L.geo.fromFrame(at.x, at.y));
        setPicker(null);
        setMenu({ id, point: client });
      },
      onKey: event => {
        const host = wrapper.current;
        if (!host) return;
        const clone = new KeyboardEvent('keydown', {
          key: event.key, code: event.code, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, repeat: event.repeat, bubbles: true, cancelable: true,
        });
        if (!host.dispatchEvent(clone)) event.preventDefault();
      },
    }, ownPartId);
    attached.current = handle;
    return () => {
      handle.dispose();
      attached.current = null;
    };
  }, [frameDoc, keepGap, clearGapSoon, keepRegion, clearRegionSoon, ownPartId]);
  useEffect(() => {
    attached.current?.setSelected(selectedId, scrollToSelected);
  }, [selectedId, scrollToSelected, frameDoc]);
  useEffect(() => {
    attached.current?.setEditable(!readOnly);
  }, [readOnly, frameDoc]);

  // The library starts a drag here
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      startLibraryDrag: (type, clientX, clientY) => {
        const L = live.current;
        setHover(null);
        setGap(null);
        L.drag.start({ kind: 'new', type }, L.geo.fromClient(clientX, clientY));
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  // --- What the selection can do
  const found = selectedId ? findBlock(page, selectedId) : undefined;
  const info = selectedId ? rowInfo(page, catalog, selectedId) : null;
  const selectParent = (id: string) => {
    const f = findBlock(page, id);
    if (!f) return;
    if (f.parentId) actions.select(f.parentId);
    else actions.selectPage();
  };
  const refocus = () => wrapper.current?.focus();
  const openAfter = (id = selectedId) => {
    const f = id ? findBlock(page, id) : undefined;
    if (!f || !id) return;
    const r = geo.rects.get(id);
    setMenu(null);
    setPicker({ target: { parentId: f.parentId, index: f.index + 1 }, anchor: geo.toClient({ x: r?.left ?? 0, y: (r?.top ?? 0) + (r?.height ?? 0) }) });
  };
  const openMenuForSelection = () => {
    if (!selectedId) return;
    const r = geo.rects.get(selectedId);
    setPicker(null);
    setMenu({ id: selectedId, point: geo.toClient({ x: (r?.left ?? 0) + 8, y: (r?.top ?? 0) + Math.min(r?.height ?? 0, 40) }) });
  };

  // --- Keys
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest?.(TYPING) || inplace.isEditing()) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = key.toLowerCase();
    if (key === 'Escape') {
      closeAll();
      return;
    }
    // Enter or F2 edits the text of a block that has exactly one
    if ((key === 'Enter' || key === 'F2') && selectedId && !readOnly && !mod && !e.altKey && !e.shiftKey && el === e.currentTarget && inplace.startForSelected()) {
      e.preventDefault();
      return;
    }
    if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) {
      if (selectedId) {
        e.preventDefault();
        openMenuForSelection();
      }
      return;
    }
    if (mod) {
      if (!selectedId && lower !== 'v') return;
      if (lower === 'c' && selectedId && !frameDoc?.getSelection?.()?.toString()) {
        e.preventDefault();
        actions.copy(selectedId);
      } else if (lower === 'v' && !readOnly) {
        e.preventDefault();
        actions.paste();
      } else if (lower === 'd' && selectedId && !readOnly) {
        e.preventDefault();
        actions.duplicate(selectedId);
      }
      return;
    }
    if (e.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
      if (selectedId && !readOnly) {
        e.preventDefault();
        actions.moveBy(selectedId, key === 'ArrowDown' ? 1 : -1);
      }
      return;
    }
    if (key.startsWith('Arrow') && !e.altKey && !e.shiftKey) {
      const next = arrowSelection(rows, selectedId, key);
      e.preventDefault();
      if (next) {
        actions.select(next);
        attached.current?.setSelected(next, true);
      }
    } else if (key === 'Enter' && selectedId && el === e.currentTarget) {
      e.preventDefault();
      actions.edit(selectedId);
    } else if ((key === 'Delete' || key === 'Backspace') && selectedId && !readOnly) {
      e.preventDefault();
      actions.remove(selectedId);
    }
  };

  // --- Overlay pieces
  const stage = geo.viewport ? { width: geo.viewport.width, height: geo.viewport.height } : { width: 0, height: 0 };
  const selectedRect = selectedId ? geo.rects.get(selectedId) : undefined;
  const shownHover = hover ?? hoveredId;
  const hoverRect = shownHover && shownHover !== selectedId && !drag.drag && !inplace.active ? geo.rects.get(shownHover) : undefined;
  const hoverBlock = shownHover ? findBlock(page, shownHover)?.block : undefined;
  const selectedName = found ? titleOf(found.block.type) : '';

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hasText = useMemo(() => inplace.hasText(selectedId), [inplace.hasText, selectedId, geo.tick, frameDoc, readOnly, page]);
  // A narrow block (a phone's) gets the name tag without its name (a block without a measured width is not narrow); the toolbar is always
  // the compact icon bar: the path is the tag's tooltip and name, the in-place hint is in the status line and the drag handle's tooltip
  const narrow = !!selectedRect && selectedRect.width > 0 && selectedRect.width < NARROW_BLOCK;
  const sharedPart = found?.block.type === 'shared' && onEditPart && typeof found.block.settings?.part === 'string' && found.block.settings.part ? (found.block.settings.part as string) : null;
  const barButtons = (readOnly ? 1 : 7) + (sharedPart ? 1 : 0);
  const bar = !inplace.active && selectedRect && found && isVisible(selectedRect, stage) ? placeToolbar(selectedRect, stage, BAR_HEIGHT, barWidthOf(barButtons), freeAbove(page, geo.rects, selectedId!, stage)) : null;
  // The name tag sits above the block only when the free room above it holds the tag (else it would cover the content of the block above, such as a
  // site logo); otherwise it goes inside the block's top-left corner, and never over the block's own toolbar
  const tagWidth = narrow ? 24 : 30 + selectedName.length * 6.5;
  const tag = !inplace.active && selectedRect && found && isVisible(selectedRect, stage)
    ? placeTag(selectedRect, stage, CHIP_HEIGHT, tagWidth, freeAbove(page, geo.rects, selectedId!, stage), bar ? { placement: bar.placement, top: bar.top, height: BAR_HEIGHT, right: bar.right ?? 0, width: barWidthOf(barButtons) } : null)
    : null;
  const chip = hoverRect && hoverBlock && isVisible(hoverRect, stage) ? placeBar(hoverRect, stage, CHIP_HEIGHT, 'left') : null;
  const crumbs = selectedId ? pathTo(page, selectedId) : [];
  // A lightning on each button that starts something (drawn here, over the page: the page itself is not touched). Placed on the button's top right corner.
  const marks = useMemo(
    () => (geo.doc ? actionButtonRects(geo.doc, actionBlocks(page), geo.scale) : [])
      .filter(m => isVisible(m.rect, stage))
      .map(m => ({ id: `${m.blockId}:${m.actionId}`, block: m.blockId, left: m.rect.left + m.rect.width - MARK_SIZE / 2, top: m.rect.top - MARK_SIZE / 2 })),
    // geo.tick: the rectangles move when the frame scrolls or resizes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, geo.doc, geo.scale, geo.tick, stage],
  );
  // A block of a pack that fills in with a script on the live page: the canvas shows its template only, and says so (drawn here, not in the page)
  const scriptBlocks = useMemo(() => {
    if (!scriptPacks || scriptPacks.size === 0) return [];
    const types = new Set(catalog.blocks.filter(b => b.source?.kind === 'pack' && scriptPacks.has(b.source.id)).map(b => b.type));
    const out: Array<{ id: string; rect: Rect }> = [];
    const walk = (blocks: PageDocument['blocks']) => {
      for (const b of blocks) {
        const r = geo.rects.get(b.id);
        if (types.has(b.type) && r && isVisible(r, stage)) out.push({ id: b.id, rect: r });
        if (b.children) walk(b.children);
      }
    };
    walk(page.blocks);
    return out;
    // geo.tick: the rectangles move when the frame scrolls or resizes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, catalog, scriptPacks, geo.rects, geo.tick, stage]);
  // A button that names no action yet is drawn disabled by the page; the overlay outlines it and says so
  const holes = useMemo(
    () => (geo.doc ? placeholderButtonRects(geo.doc, placeholderBlocks(page), geo.scale) : []).filter(m => isVisible(m.rect, stage)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, geo.doc, geo.scale, geo.tick, stage],
  );
  const stageStyle = geo.viewport ? { left: geo.viewport.left, top: geo.viewport.top, width: geo.viewport.width, height: geo.viewport.height } : { display: 'none' };

  const menuItems = (id: string): MenuEntry[] => {
    const f = findBlock(page, id);
    if (!f) return [];
    const i = rowInfo(page, catalog, id);
    const hidden = hiddenDevices(f.block);
    const item = (key: string, label: string, onSelect: () => void, extra: Partial<DropdownMenuItem> = {}): DropdownMenuItem => ({ key, label, onSelect, ...extra });
    const readItems: MenuEntry[] = [
      item('edit', t('site.canvas.edit'), () => actions.edit(id)),
      item('copy', t('site.outline.copy'), () => actions.copy(id)),
    ];
    const parent = item('parent', t('site.canvas.selectParent'), () => selectParent(id));
    if (readOnly) return [...readItems, MENU_SEPARATOR, parent];
    return [
      ...readItems,
      item('paste', t('site.outline.paste'), () => actions.paste(), { disabled: !canPaste, title: canPaste ? undefined : t('site.outline.pasteOff') }),
      MENU_SEPARATOR,
      item('duplicate', t('site.outline.duplicate'), () => actions.duplicate(id)),
      item('up', t('site.outline.moveUp'), () => actions.moveBy(id, -1), { disabled: !!i?.first }),
      item('down', t('site.outline.moveDown'), () => actions.moveBy(id, 1), { disabled: !!i?.last }),
      parent,
      item('addAfter', t('site.canvas.addAfter'), () => openAfter(id)),
      MENU_SEPARATOR,
      ...DEVICES.map(device => {
        const name = t(`site.form.device.${device}`);
        return item(`hide-${device}`, hidden.includes(device) ? t('site.outline.showOn', { device: name }) : t('site.outline.hideOn', { device: name }), () => actions.toggleHide(id, device));
      }),
      ...(actions.saveAsSnippet || actions.convertToShared
        ? [
            MENU_SEPARATOR,
            ...(actions.saveAsSnippet ? [item('saveAsSnippet', t('site.library.saveAsSnippet'), () => actions.saveAsSnippet!(id))] : []),
            ...(actions.convertToShared && f.block.type !== 'shared' ? [item('convertToShared', t('site.library.convertToShared'), () => actions.convertToShared!(id))] : []),
          ]
        : []),
      MENU_SEPARATOR,
      item('delete', t('site.outline.delete'), () => actions.remove(id), { tone: 'danger' }),
    ];
  };

  const dragName = drag.drag ? (drag.drag.source.kind === 'move' ? titleOf(findBlock(page, drag.drag.source.id)?.block.type ?? '') : titleOf(drag.drag.source.type)) : '';
  const dragReason = (source: DragSource, slot: Slot): string => {
    if (source.kind === 'new') return t('site.library.disabled.not_allowed', { name: dragName });
    const plan = planForSlot(page, catalog, source.id, slot);
    return plan?.reason ? t(`site.outline.drop.${plan.reason}`) : t('site.outline.drop.not_allowed');
  };
  const ins = drag.drag?.insertion ?? null;

  return (
    <div
      ref={wrapper}
      role="group"
      aria-label={t('site.canvas.label')}
      aria-describedby="site-canvas-hint"
      tabIndex={0}
      data-testid="canvas"
      onKeyDown={onKeyDown}
      className="relative flex min-h-0 flex-1 flex-col rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <p id="site-canvas-hint" className="sr-only">{t('site.canvas.hint')}</p>
      <div role="status" aria-live="polite" className="sr-only" data-testid="canvas-live">{found ? t('site.canvas.selected', { name: selectedName }) + (hasText && !readOnly ? `. ${t('site.canvas.inplace.hint')}` : '') : ''}</div>
      <div role="status" aria-live="polite" className="sr-only" data-testid="canvas-inplace-live">{inplace.active ? t(inplace.active.multiline ? 'site.canvas.inplace.editingMulti' : 'site.canvas.inplace.editing', { name: inplace.active.label }) : ''}</div>
      {children}

      <div data-testid="canvas-stage" style={{ position: 'absolute', overflow: 'hidden', pointerEvents: 'none', ...stageStyle }}>
        {chip && hoverRect && hoverBlock && (
          <>
            {/* hover: a thin dashed outline and a quiet label */}
            <div data-testid="canvas-hover" style={{ position: 'absolute', left: hoverRect.left, top: hoverRect.top, width: hoverRect.width, height: hoverRect.height }} className="border border-dashed border-primary/60" />
            <div data-testid="canvas-hover-chip" style={{ position: 'absolute', top: chip.top, left: chip.left }} className="flex items-center gap-1 whitespace-nowrap rounded border border-border bg-surface px-1.5 text-[11px] leading-5 text-heading">
              <BlockIcon type={hoverBlock.type} size={12} />
              <span>{titleOf(hoverBlock.type)}</span>
            </div>
          </>
        )}

        {scriptBlocks.map(m => (
          <span key={m.id} data-testid="canvas-fills-live" data-block={m.id} aria-hidden style={{ position: 'absolute', left: m.rect.left + 6, top: m.rect.top + m.rect.height - 22, pointerEvents: 'none', whiteSpace: 'nowrap', fontSize: 10, lineHeight: '14px' }} className="rounded border border-border bg-surface px-1.5 py-0.5 font-medium text-heading shadow">{t('site.canvas.fillsLive')}</span>
        ))}
        {holes.map((m, i) => (
          <div key={`${m.blockId}:${i}`} data-testid="canvas-no-action" data-block={m.blockId} aria-hidden style={{ position: 'absolute', left: m.rect.left - 3, top: m.rect.top - 3, width: m.rect.width + 6, height: m.rect.height + 6, pointerEvents: 'none' }} className="rounded border-2 border-dashed border-warning">
            <span style={{ position: 'absolute', left: -2, top: -17, whiteSpace: 'nowrap', fontSize: 10, lineHeight: '14px' }} className="rounded bg-warning px-1 font-medium text-on-primary">{t('site.canvas.noActionYet')}</span>
          </div>
        ))}
        {marks.map(m => (
          // a lightning on a button that starts something: its action
          <span key={m.id} data-testid="canvas-action-mark" data-block={m.block} title={t('site.canvas.actionMark')} aria-hidden style={{ position: 'absolute', left: m.left, top: m.top, width: MARK_SIZE, height: MARK_SIZE, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 9999, fontSize: 11, lineHeight: 1, pointerEvents: 'none' }} className="bg-warning text-on-primary shadow">⚡</span>
        ))}
        {selectedRect && found && (
          // selected: a solid 2 px outline with a name tag on its top-left corner
          <div data-testid="canvas-selection" style={{ position: 'absolute', left: selectedRect.left, top: selectedRect.top, width: selectedRect.width, height: selectedRect.height }} className={`border-2 border-solid border-primary ${inplace.active ? 'opacity-30' : ''}`} />
        )}
        {tag && found && (
          <div
            data-testid="canvas-selection-tag"
            title={[t('site.canvas.page'), ...crumbs.map(c => titleOf(c.type))].join(' › ')}
            aria-label={[t('site.canvas.page'), ...crumbs.map(c => titleOf(c.type))].join(' › ')}
            style={{ position: 'absolute', top: tag.top, left: tag.left }}
            className="flex items-center gap-1 whitespace-nowrap rounded bg-primary px-1.5 text-[11px] font-medium leading-5 text-on-primary"
          >
            <BlockIcon type={found.block.type} size={12} />
            {!narrow && <span>{selectedName}</span>}
          </div>
        )}

        {region && !drag.drag && !inplace.active && geo.viewport && isVisible(region.rect, stage) && (
          <button
            type="button"
            data-testid="canvas-edit-region"
            style={{ position: 'absolute', top: Math.max(region.rect.top, 0) + 4, right: Math.max(0, stage.width - Math.min(region.rect.left + region.rect.width, stage.width)) + 4, pointerEvents: 'auto' }}
            onPointerEnter={keepRegion}
            onPointerLeave={clearRegionSoon}
            onClick={() => onEditPart?.(region.part)}
            className="rounded-lg border border-border bg-popover px-2 py-1 text-xs text-heading shadow-lg hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {t(`site.canvas.editPart.${region.part.kind}`)}
          </button>
        )}

        <InPlaceOverlay active={inplace.active} counter={inplace.counter} floating={inplace.floating} hoverEl={hoverField} scale={scale} tick={geo.tick} />

        {bar && found && selectedId && (
          <div
            role="toolbar"
            aria-label={t('site.canvas.bar')}
            data-testid="canvas-bar"
            data-placement={bar.placement}
            style={{ position: 'absolute', top: bar.top, right: bar.right, pointerEvents: 'auto', maxWidth: '100%' }}
            className="flex flex-nowrap items-center gap-0.5 whitespace-nowrap rounded-lg border border-border bg-popover px-1 py-0.5 shadow-lg"
          >
            <BarButton label={t('site.canvas.selectParent')} onClick={() => selectParent(selectedId)}>↰</BarButton>
            {sharedPart && <BarButton label={t('site.canvas.editPart.shared')} data-testid="canvas-edit-part" onClick={() => onEditPart!({ id: sharedPart, kind: 'shared' })}>✎</BarButton>}
            {!readOnly && <BarButton label={t('site.outline.moveUp')} disabled={info?.first} onClick={() => actions.moveBy(selectedId, -1)}>↑</BarButton>}
            {!readOnly && <BarButton label={t('site.outline.moveDown')} disabled={info?.last} onClick={() => actions.moveBy(selectedId, 1)}>↓</BarButton>}
            {!readOnly && <BarButton label={t('site.outline.duplicate')} onClick={() => actions.duplicate(selectedId)}>⧉</BarButton>}
            {!readOnly && <BarButton label={t('site.canvas.addAfter')} onClick={() => openAfter()}>+</BarButton>}
            {!readOnly && <BarButton label={t('site.outline.delete')} danger onClick={() => { actions.remove(selectedId); refocus(); }}>✕</BarButton>}
            {!readOnly && (
              <BarButton
                label={t('site.canvas.drag')}
                tip={hasText ? `${t('site.canvas.dragHint')}. ${t('site.canvas.inplace.hint')}` : t('site.canvas.dragHint')}
                tabIndex={-1}
                data-testid="canvas-drag-handle"
                onPointerDown={(e: React.PointerEvent<HTMLButtonElement>) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  try {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  } catch {
                    // the pointer is gone: the window listeners still follow it
                  }
                  drag.press({ kind: 'move', id: selectedId }, geo.fromClient(e.clientX, e.clientY));
                }}
              >
                ⠿
              </BarButton>
            )}
          </div>
        )}

        {!readOnly && gap && !drag.drag && !picker && !inplace.active && (
          <div
            data-testid="canvas-gap"
            style={{ position: 'absolute', left: gap.line.left, top: gap.line.top, width: Math.max(gap.line.width, 2), height: Math.max(gap.line.height, 2), pointerEvents: 'none' }}
            className={gap.empty ? 'border border-dashed border-primary' : 'bg-primary/60'}
          >
            <button
              type="button"
              data-testid="canvas-insert"
              aria-label={t('site.canvas.insert')}
              title={t('site.canvas.insert')}
              onPointerEnter={keepGap}
              onPointerLeave={clearGapSoon}
              onClick={() => {
                const c = geo.toClient({ x: gap.line.left + gap.line.width / 2, y: gap.line.top + gap.line.height / 2 });
                setPicker({ target: { parentId: gap.parentId, index: gap.empty ? undefined : gap.index }, anchor: c });
                setGap(null);
              }}
              style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', pointerEvents: 'auto' }}
              className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs text-on-primary shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span aria-hidden>+</span>
            </button>
          </div>
        )}

        {rows.length === 0 && !readOnly && geo.viewport && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <button
              type="button"
              style={{ pointerEvents: 'auto' }}
              className="rounded-lg border border-dashed border-primary bg-popover px-4 py-2 text-xs text-heading shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onClick={e => setPicker({ target: { parentId: null }, anchor: { x: e.clientX, y: e.clientY } })}
            >
              {t('site.canvas.addFirst')}
            </button>
          </div>
        )}

        {drag.drag && (
          <>
            <div data-testid="canvas-catcher" style={{ position: 'absolute', inset: 0, pointerEvents: 'auto', cursor: 'grabbing' }} />
            {ins && (ins.slot.empty ? (
              <div
                data-testid="canvas-drop"
                data-valid={ins.valid}
                style={{ position: 'absolute', left: ins.slot.line.left, top: ins.slot.line.top, width: ins.slot.line.width, height: ins.slot.line.height }}
                className={`border-2 ${ins.valid ? 'border-primary bg-primary/10' : 'border-error bg-error/10'}`}
              />
            ) : (
              <div
                data-testid="canvas-drop"
                data-valid={ins.valid}
                style={{ position: 'absolute', left: ins.slot.line.left, top: ins.slot.line.top, width: Math.max(ins.slot.line.width, 3), height: Math.max(ins.slot.line.height, 3) }}
                className={`rounded ${ins.valid ? 'bg-primary' : 'bg-error'}`}
              />
            ))}
            <div
              data-testid="canvas-ghost"
              style={{ position: 'absolute', left: drag.drag.point.x + 12, top: drag.drag.point.y + 12 }}
              className={`rounded px-1.5 text-[11px] leading-5 shadow ${ins && !ins.valid ? 'bg-error text-on-primary' : 'bg-primary text-on-primary'}`}
            >
              {t('site.canvas.dragging', { name: dragName })}
              {ins && !ins.valid && <> · {dragReason(drag.drag.source, ins.slot)}</>}
            </div>
          </>
        )}
      </div>

      {menu && (
        <ContextMenu
          open
          point={menu.point}
          items={menuItems(menu.id)}
          label={t('site.canvas.menu')}
          onClose={() => setMenu(null)}
        />
      )}
      {picker && (
        <BlockPicker
          doc={page}
          catalog={catalog}
          parentId={picker.target.parentId ?? null}
          pageKind={pageKind}
          anchor={picker.anchor}
          onClose={() => {
            setPicker(null);
            refocus();
          }}
          onChoose={type => {
            actions.addAt(type, picker.target);
            setPicker(null);
            refocus();
          }}
        />
      )}
    </div>
  );
}
