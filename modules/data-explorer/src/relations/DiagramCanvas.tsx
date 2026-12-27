import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { useI18n, type Translate } from '../i18n';
import { boundsOf, fitView as fitBounds, type Point, type Rect, type RoutedEdge } from './geometry';
import { REGION_PADDING, REGION_TITLE, type LayoutRegion, type LayoutResult } from './layout';
import {
  BOX_PADDING, HEADER_HEIGHT, MARK_WIDTH, ROW_HEIGHT, fit, headerFont, rowSpace,
  type Box, type BoxField, type DiagramModel, type Mark, type ModelEdge,
} from './model';
import { endMarks, pathOf, routeBetween, shiftRoute } from './route';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 3;
/** Below this zoom the boxes are drawn compact: the name only, in a larger type. */
export const COMPACT_BELOW = 0.6;
/** The zoom the first view never goes under: where a compact name is still at least 11 px. */
export const MIN_READABLE_ZOOM = 0.5;
const VIEW_PADDING = 16;

export interface View {
  x: number;
  y: number;
  k: number;
}

/** How the boxes are drawn at a zoom: compact below `COMPACT_BELOW`, the name's type size counter-scaled to stay readable. */
export interface Look {
  compact: boolean;
  /** The name's type size, in diagram pixels. */
  font: number;
}

export function lookFor(k: number): Look {
  const compact = k < COMPACT_BELOW;
  const wanted = Math.round((compact ? 11.5 : 10.5) / k);
  return { compact, font: compact ? Math.min(22, Math.max(14, wanted)) : Math.min(17, Math.max(13, wanted)) };
}

/** The view the first sight of a diagram has: all of it, centred, unless that is smaller than a name can be read at; then that zoom, from the top left. */
export function initialView(bounds: Rect, width: number, height: number): View {
  const all = fitBounds(bounds, width, height, VIEW_PADDING, 1);
  if (all.k >= MIN_READABLE_ZOOM) return all;
  const k = MIN_READABLE_ZOOM;
  return { k, x: VIEW_PADDING - bounds.x * k, y: VIEW_PADDING - bounds.y * k };
}

export interface CanvasHandle {
  fit(): void;
  zoomIn(): void;
  zoomOut(): void;
  actualSize(): void;
  centerOn(id: string): void;
}

/** What the lines say when hovered: constraint name, ends and rules, as the page words them. */
export type EdgeTitle = (edge: ModelEdge) => string;

export interface DiagramCanvasProps {
  model: DiagramModel;
  layout: LayoutResult;
  /** Where the person put boxes (over the layout). */
  positions: Readonly<Record<string, Point>>;
  selected: string | null;
  /** Boxes that match the search (null: no search). */
  matches: ReadonlySet<string> | null;
  label: string;
  edgeTitle: EdgeTitle;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  onMove: (id: string, position: Point) => void;
  onExpand: (id: string, open: boolean) => void;
  /** Called with the zoom factor at every change of the view (the page shows it). */
  onZoom?: (k: number) => void;
  /** Changes when the view should be the first view again (new data). */
  fitToken: number;
  handleRef?: Ref<CanvasHandle>;
}

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

const MARK_STYLE: Record<Mark, string> = {
  PK: 'fill-warning',
  FK: 'fill-info',
  UQ: 'fill-accent',
};

interface BoxViewProps {
  box: Box;
  x: number;
  y: number;
  state: 'normal' | 'selected' | 'related' | 'dim';
  hot: ReadonlySet<string> | null;
  tabStop: boolean;
  look: Look;
  t: Translate;
  label: string;
  onPointerDown: (e: ReactPointerEvent<SVGGElement>, id: string) => void;
  onClick: (id: string) => void;
  onDoubleClick: (id: string) => void;
  onKeyDown: (e: ReactKeyboardEvent<SVGGElement>, id: string) => void;
  onFocus: (id: string) => void;
  onExpand: (id: string, open: boolean) => void;
}

function MarkPill({ mark, x, y, t }: { mark: Mark; x: number; y: number; t: Translate }) {
  const name = mark === 'PK' ? t('diagram.markPK') : mark === 'FK' ? t('diagram.markFK') : t('diagram.markUQ');
  return (
    <g transform={`translate(${x} ${y})`}>
      <title>{name}</title>
      <rect width={MARK_WIDTH} height={14} rx={4} className={`${MARK_STYLE[mark]}`} fillOpacity={0.18} />
      <text x={MARK_WIDTH / 2} y={10.5} textAnchor="middle" fontSize={9} fontWeight={700} className={MARK_STYLE[mark]}>{mark}</text>
    </g>
  );
}

/** Enter or Space on a button drawn in the SVG: it acts, and the key does not reach the box (which would open or select it). */
function activate(e: ReactKeyboardEvent<SVGGElement>, act: () => void) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  e.stopPropagation();
  act();
}

function FieldRow({ box, field, hot, t }: { box: Box; field: BoxField; hot: boolean; t: Translate }) {
  const space = rowSpace(box, field);
  const top = HEADER_HEIGHT + field.top;
  const markStart = box.width - BOX_PADDING - field.marks.length * (MARK_WIDTH + 3) + 3;
  const name = fit(field.name, space.name);
  const type = fit(field.type, space.type);
  return (
    <g>
      {hot && <rect x={2} y={top} width={box.width - 4} height={ROW_HEIGHT} rx={4} className="fill-primary" fillOpacity={0.22} />}
      <text x={BOX_PADDING} y={top + 14} fontSize={12} className={field.marks.includes('PK') ? 'fill-heading' : 'fill-text'} fontWeight={field.marks.includes('PK') ? 600 : 400}>
        {name}
        {name !== field.name && <title>{field.name}</title>}
      </text>
      {box.showTypes && (
        <text x={box.width - BOX_PADDING - field.marks.length * (MARK_WIDTH + 3) - (field.marks.length ? 4 : 0)} y={top + 14} fontSize={11} textAnchor="end" className="fill-subtle">
          {type}
          {type !== field.type && <title>{field.type}</title>}
        </text>
      )}
      {field.marks.map((mark, i) => <MarkPill key={mark} mark={mark} x={markStart + i * (MARK_WIDTH + 3)} y={top + 3} t={t} />)}
    </g>
  );
}

const BoxView = memo(function BoxView({ box, x, y, state, hot, tabStop, look, t, label, onPointerDown, onClick, onDoubleClick, onKeyDown, onFocus, onExpand }: BoxViewProps) {
  const dim = state === 'dim';
  const compact = look.compact;
  const badge = box.view ? 40 : 0;
  const name = fit(box.label, box.width - BOX_PADDING * 2 - (compact ? 0 : badge), headerFont(look.font));
  const moreTop = HEADER_HEIGHT + box.fields.length * ROW_HEIGHT;
  const moreRows = (box.capped > 0 ? 1 : 0) + (box.expanded && box.capped === 0 && box.fields.length > 12 ? 1 : 0);
  const stroke = state === 'selected' ? 'stroke-primary' : state === 'related' ? 'stroke-info' : 'stroke-border';
  return (
    <g
      className="de-box"
      data-box={box.id}
      transform={`translate(${x} ${y})`}
      role="button"
      aria-label={label}
      aria-pressed={state === 'selected'}
      tabIndex={tabStop ? 0 : -1}
      opacity={dim ? 0.28 : 1}
      onPointerDown={e => onPointerDown(e, box.id)}
      onClick={() => onClick(box.id)}
      onDoubleClick={() => onDoubleClick(box.id)}
      onKeyDown={e => onKeyDown(e, box.id)}
      onFocus={() => onFocus(box.id)}
      style={{ cursor: 'grab' }}
    >
      <title>{box.id}</title>
      <rect className="de-box-ring" x={-3} y={-3} width={box.width + 6} height={box.height + 6} rx={11} fill="none" strokeWidth={2} />
      <rect width={box.width} height={box.height} rx={9} className={`fill-popover ${stroke}`} strokeWidth={state === 'selected' ? 2.2 : 1.2} />
      {compact ? (
        <>
          <text x={box.width / 2} y={box.height / 2 + look.font * 0.35} textAnchor="middle" fontSize={look.font} fontWeight={600} className="fill-heading">{name}{name !== box.label && <title>{box.label}</title>}</text>
          {box.view && <circle cx={box.width - 10} cy={10} r={4} className="fill-info" />}
        </>
      ) : (
        <>
          <path d={`M0 ${HEADER_HEIGHT}V9a9 9 0 0 1 9-9H${box.width - 9}a9 9 0 0 1 9 9V${HEADER_HEIGHT}Z`} className="fill-control" />
          <text x={BOX_PADDING} y={HEADER_HEIGHT / 2 + look.font * 0.35} fontSize={look.font} fontWeight={600} className="fill-heading">{name}{name !== box.label && <title>{box.label}</title>}</text>
          {box.view && (
            <g transform={`translate(${box.width - BOX_PADDING - 36} ${(HEADER_HEIGHT - 16) / 2})`}>
              <rect width={36} height={16} rx={8} className="fill-info" fillOpacity={0.18} />
              <text x={18} y={11.5} textAnchor="middle" fontSize={9.5} fontWeight={600} className="fill-info">{t('diagram.viewBadge')}</text>
            </g>
          )}
          {box.fields.length > 0 || box.capped > 0 || box.notLoaded > 0 ? <line x1={0} x2={box.width} y1={HEADER_HEIGHT} y2={HEADER_HEIGHT} className="stroke-border" strokeWidth={1} /> : null}
          {box.fields.map(f => <FieldRow key={f.name} box={box} field={f} hot={hot?.has(f.name) ?? false} t={t} />)}
          {box.capped > 0 && (
            <g className="de-more" transform={`translate(0 ${moreTop})`} role="button" tabIndex={0} aria-label={t('diagram.moreFieldsTitle', { count: box.capped })} onClick={e => { e.stopPropagation(); onExpand(box.id, true); }} onKeyDown={e => activate(e, () => onExpand(box.id, true))} onDoubleClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
              <title>{t('diagram.moreFieldsTitle', { count: box.capped })}</title>
              <rect x={4} y={1} width={box.width - 8} height={ROW_HEIGHT - 2} rx={4} className="fill-control" fillOpacity={0.6} />
              <text x={box.width / 2} y={14} textAnchor="middle" fontSize={11} className="fill-primary">{t('diagram.moreFields', { count: box.capped })}</text>
            </g>
          )}
          {box.expanded && box.capped === 0 && box.fields.length > 12 && (
            <g className="de-more" transform={`translate(0 ${moreTop})`} role="button" tabIndex={0} aria-label={t('diagram.fewerFieldsTitle')} onClick={e => { e.stopPropagation(); onExpand(box.id, false); }} onKeyDown={e => activate(e, () => onExpand(box.id, false))} onDoubleClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
              <title>{t('diagram.fewerFieldsTitle')}</title>
              <rect x={4} y={1} width={box.width - 8} height={ROW_HEIGHT - 2} rx={4} className="fill-control" fillOpacity={0.6} />
              <text x={box.width / 2} y={14} textAnchor="middle" fontSize={11} className="fill-primary">{t('diagram.fewerFields')}</text>
            </g>
          )}
          {box.notLoaded > 0 && (
            <text x={box.width / 2} y={moreTop + moreRows * ROW_HEIGHT + 14} textAnchor="middle" fontSize={11} className="fill-subtle">{t('diagram.notLoaded', { count: box.notLoaded })}</text>
          )}
        </>
      )}
    </g>
  );
});

interface EdgeViewProps {
  id: string;
  d: string;
  foot: string;
  bar: string;
  nullable: boolean;
  state: 'normal' | 'active' | 'dim';
  title: string;
  onHover: (id: string | null) => void;
}

const EdgeView = memo(function EdgeView({ id, d, foot, bar, nullable, state, title, onHover }: EdgeViewProps) {
  const active = state === 'active';
  const cls = active ? 'stroke-primary' : 'stroke-muted';
  return (
    <g className="de-edge" data-edge={id} opacity={state === 'dim' ? 0.1 : active ? 1 : 0.75} onPointerEnter={() => onHover(id)} onPointerLeave={() => onHover(null)}>
      <title>{title}</title>
      <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
      <path d={d} fill="none" className={cls} strokeWidth={active ? 2.6 : 1.4} strokeDasharray={nullable ? '6 4' : undefined} strokeLinejoin="round" />
      <path d={`${foot}${bar}`} fill="none" className={cls} strokeWidth={active ? 2.6 : 1.4} strokeLinecap="round" />
    </g>
  );
});

/** The frame of a region (a schema): its members' bounds, with room for the title. */
export interface Frame {
  id: string;
  rect: Rect;
}

const TINTS = ['fill-primary stroke-primary', 'fill-accent stroke-accent', 'fill-info stroke-info', 'fill-success stroke-success'] as const;

export function framesFor(regions: readonly LayoutRegion[], rects: ReadonlyMap<string, Rect>): Frame[] {
  const out: Frame[] = [];
  for (const region of regions) {
    const own = region.members.map(id => rects.get(id)).filter((r): r is Rect => !!r);
    if (own.length === 0) continue;
    const b = boundsOf(own);
    out.push({ id: region.id, rect: { x: b.x - REGION_PADDING, y: b.y - REGION_PADDING - REGION_TITLE, width: b.width + REGION_PADDING * 2, height: b.height + REGION_PADDING * 2 + REGION_TITLE } });
  }
  return out;
}

/** Where `focus` should go from `from` by an arrow key: the nearest box lying that way. */
function neighbour(from: string, key: string, rects: ReadonlyMap<string, Rect>): string | null {
  const a = rects.get(from);
  if (!a) return null;
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const [id, r] of rects) {
    if (id === from) continue;
    const dx = r.x + r.width / 2 - ax;
    const dy = r.y + r.height / 2 - ay;
    const along = key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? dy : -dy;
    const across = key === 'ArrowRight' || key === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1 || across > along * 2.5 + 40) continue;
    const score = along + across * 1.6;
    if (score < bestScore || (score === bestScore && id < (best ?? '~'))) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

/** The effective rectangles: the layout's, moved where the person put a box (and where it is being dragged). */
export function effectiveRects(layout: LayoutResult, positions: Readonly<Record<string, Point>>): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const [id, r] of Object.entries(layout.nodes)) {
    const p = positions[id];
    out.set(id, p ? { ...r, x: p.x, y: p.y } : r);
  }
  return out;
}

/** The route of every edge given the effective rectangles: the layout's own for a line whose boxes did not move. */
export function routesFor(model: DiagramModel, layout: LayoutResult, rects: ReadonlyMap<string, Rect>): Map<string, RoutedEdge> {
  const own = new Map(layout.edges.map(e => [e.id, e]));
  const moved = (id: string) => {
    const a = rects.get(id)!;
    const b = layout.nodes[id];
    return a.x !== b.x || a.y !== b.y;
  };
  const all = [...rects.values()];
  const out = new Map<string, RoutedEdge>();
  for (const edge of model.edges) {
    const base = own.get(edge.id);
    const a = rects.get(edge.from);
    const b = rects.get(edge.to);
    if (!a || !b || !base) continue;
    if (!moved(edge.from) && !moved(edge.to)) out.set(edge.id, base);
    else if (edge.from === edge.to) out.set(edge.id, shiftRoute(base, a.x - layout.nodes[edge.from].x, a.y - layout.nodes[edge.from].y));
    else out.set(edge.id, routeBetween(edge.id, a, b, edge.fromY, edge.toY, all.filter(r => r !== a && r !== b)));
  }
  return out;
}

/** The diagram: boxes and lines in one SVG, panned and zoomed by moving one group (the boxes do not render again). */
export default function DiagramCanvas(props: DiagramCanvasProps) {
  const { model, layout, positions, selected, matches, label, edgeTitle, onSelect, onOpen, onMove, onExpand, onZoom, fitToken, handleRef } = props;
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);
  const mini = useRef<HTMLDivElement>(null);
  const miniView = useRef<SVGRectElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const size = useRef({ width: 800, height: 520 });
  /** `initial`: the first view, kept as the room changes; `fit`: all of it; `free`: where the person put it. */
  const mode = useRef<'initial' | 'fit' | 'free'>('initial');
  const seenToken = useRef(fitToken);
  const [sizeTick, setSizeTick] = useState(0);
  const [look, setLook] = useState<Look>(() => lookFor(1));
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const [tabStop, setTabStop] = useState<string | null>(null);

  const effective = useMemo(() => (drag ? { ...positions, [drag.id]: { x: drag.x, y: drag.y } } : positions), [positions, drag]);
  const rects = useMemo(() => effectiveRects(layout, effective), [layout, effective]);
  const routes = useMemo(() => routesFor(model, layout, rects), [model, layout, rects]);
  const frames = useMemo(() => framesFor(layout.regions, rects), [layout, rects]);
  const bounds = useMemo(() => boundsOf([...rects.values(), ...frames.map(f => f.rect)], routes.values()), [rects, frames, routes]);
  const boundsRef = useRef<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  const rectsRef = useRef<ReadonlyMap<string, Rect>>(new Map());

  // Neighbours of the selected box and the search's matches decide what is dimmed
  const related = useMemo(() => {
    const out = new Set<string>();
    if (!selected) return out;
    for (const e of model.edges) {
      if (e.from === selected) out.add(e.to);
      if (e.to === selected) out.add(e.from);
    }
    return out;
  }, [model, selected]);
  const degree = useMemo(() => {
    const out = new Map<string, number>();
    for (const e of model.edges) {
      out.set(e.from, (out.get(e.from) ?? 0) + 1);
      if (e.to !== e.from) out.set(e.to, (out.get(e.to) ?? 0) + 1);
    }
    return out;
  }, [model]);
  const hotRows = useMemo(() => {
    const edge = hoverEdge ? model.edges.find(e => e.id === hoverEdge) : undefined;
    const out = new Map<string, Set<string>>();
    if (!edge) return out;
    const add = (id: string, fields: string[]) => out.set(id, new Set([...(out.get(id) ?? []), ...fields]));
    add(edge.relation.from.object, edge.relation.from.fields);
    add(edge.relation.to.object, edge.relation.to.fields);
    return out;
  }, [model, hoverEdge]);

  // The view -------------------------------------------------------------------------------------------------------
  const apply = useCallback(() => {
    const { x, y, k } = view.current;
    world.current?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`);
    onZoom?.(k);
    const next = lookFor(k);
    setLook(prev => (prev.compact === next.compact && prev.font === next.font ? prev : next));
    const b = boundsRef.current;
    const { width, height } = size.current;
    // The part of the diagram in view, in the minimap's coordinates; the minimap is shown while some of the diagram is out of view
    const vx = -x / k;
    const vy = -y / k;
    const vw = width / k;
    const vh = height / k;
    const inside = vx <= b.x + 1 && vy <= b.y + 1 && vx + vw >= b.x + b.width - 1 && vy + vh >= b.y + b.height - 1;
    if (mini.current) mini.current.style.display = inside || b.width === 0 ? 'none' : 'block';
    const r = miniView.current;
    if (r) {
      r.setAttribute('x', String(vx));
      r.setAttribute('y', String(vy));
      r.setAttribute('width', String(vw));
      r.setAttribute('height', String(vh));
    }
  }, [onZoom]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    const v = view.current;
    const k = clampZoom(v.k * factor);
    const real = k / v.k;
    view.current = { k, x: cx - (cx - v.x) * real, y: cy - (cy - v.y) * real };
    mode.current = 'free';
    apply();
  }, [apply]);

  const fitAll = useCallback(() => {
    mode.current = 'fit';
    const { width, height } = size.current;
    if (boundsRef.current.width > 0) view.current = fitBounds(boundsRef.current, width, height, VIEW_PADDING, 1, MIN_ZOOM);
    apply();
  }, [apply]);

  const centerOn = useCallback((id: string) => {
    const r = rectsRef.current.get(id);
    if (!r) return;
    const { width, height } = size.current;
    const { k } = view.current;
    view.current = { k, x: width / 2 - (r.x + r.width / 2) * k, y: height / 2 - (r.y + r.height / 2) * k };
    mode.current = 'free';
    apply();
  }, [apply]);

  useImperativeHandle(handleRef, () => ({
    fit: fitAll,
    zoomIn: () => zoomAt(1.25, size.current.width / 2, size.current.height / 2),
    zoomOut: () => zoomAt(0.8, size.current.width / 2, size.current.height / 2),
    actualSize: () => zoomAt(1 / view.current.k, size.current.width / 2, size.current.height / 2),
    centerOn,
  }), [fitAll, zoomAt, centerOn]);

  // The size of the area; the view follows it while it is the first view or the whole diagram
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    size.current = { width: el.clientWidth || 800, height: el.clientHeight || 520 };
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth || 800;
      const h = el.clientHeight || 520;
      if (w !== size.current.width || h !== size.current.height) {
        size.current = { width: w, height: h };
        setSizeTick(n => n + 1);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // New data, a box that moved or a new size: the first view and the whole-diagram view are made again, any other stays
  useLayoutEffect(() => {
    boundsRef.current = bounds;
    rectsRef.current = rects;
    if (seenToken.current !== fitToken) {
      seenToken.current = fitToken;
      mode.current = 'initial';
    }
    const { width, height } = size.current;
    if (mode.current === 'initial' && bounds.width > 0) view.current = initialView(bounds, width, height);
    else if (mode.current === 'fit' && bounds.width > 0) view.current = fitBounds(bounds, width, height, VIEW_PADDING, 1, MIN_ZOOM);
    apply();
  }, [bounds, rects, fitToken, sizeTick, apply]);

  // The wheel pans, Ctrl+wheel (and a trackpad pinch) zooms around the pointer; it must not scroll the page, so the listener is not passive
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.current.height : 1;
      if (e.ctrlKey || e.metaKey) {
        const box = el.getBoundingClientRect();
        zoomAt(Math.min(1.25, Math.max(0.8, Math.exp(-e.deltaY * scale * 0.0025))), e.clientX - box.left, e.clientY - box.top);
      } else {
        view.current = { ...view.current, x: view.current.x - e.deltaX * scale, y: view.current.y - e.deltaY * scale };
        mode.current = 'free';
        apply();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [apply, zoomAt]);

  // Pointers: the background pans (two fingers pinch), a box is dragged once the pointer moved a few pixels ------------
  const pointers = useRef(new Map<number, Point>());
  type Gesture =
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
    | { kind: 'pinch'; distance: number; k: number }
    | { kind: 'press'; id: string; sx: number; sy: number; ox: number; oy: number }
    | { kind: 'drag'; id: string; sx: number; sy: number; ox: number; oy: number };
  const gesture = useRef<Gesture | null>(null);
  const justDragged = useRef(false);

  const onBackgroundDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y), k: view.current.k };
      return;
    }
    if (gesture.current?.kind === 'press' || gesture.current?.kind === 'drag') return;
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.current.x, vy: view.current.y };
    svg.current?.setPointerCapture?.(e.pointerId);
    wrap.current?.focus({ preventScroll: true });
  };
  const onBoxDown = useCallback((e: ReactPointerEvent<SVGGElement>, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = rectsRef.current.get(id);
    if (!r || pointers.current.size > 1) return;
    gesture.current = { kind: 'press', id, sx: e.clientX, sy: e.clientY, ox: r.x, oy: r.y };
    justDragged.current = false;
  }, []);
  const onMovePointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const box = svg.current!.getBoundingClientRect();
      const factor = (g.k * distance) / g.distance / view.current.k;
      zoomAt(factor, (pts[0].x + pts[1].x) / 2 - box.left, (pts[0].y + pts[1].y) / 2 - box.top);
    } else if (g.kind === 'pan') {
      view.current = { ...view.current, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy };
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 2) mode.current = 'free';
      apply();
    } else {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (g.kind === 'press') {
        if (Math.hypot(dx, dy) < 4) return;
        svg.current?.setPointerCapture?.(e.pointerId);
        gesture.current = { ...g, kind: 'drag' };
        mode.current = 'free';
      }
      const k = view.current.k;
      setDrag({ id: g.id, x: g.ox + dx / k, y: g.oy + dy / k });
    }
  };
  const onUpPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === 'drag') {
      const k = view.current.k;
      onMove(g.id, { x: Math.round(g.ox + (e.clientX - g.sx) / k), y: Math.round(g.oy + (e.clientY - g.sy) / k) });
      setDrag(null);
      justDragged.current = true;
    }
    if (g?.kind === 'pinch' && pointers.current.size === 1) {
      const [rest] = [...pointers.current.values()];
      gesture.current = { kind: 'pan', sx: rest.x, sy: rest.y, vx: view.current.x, vy: view.current.y };
      return;
    }
    if (pointers.current.size === 0) gesture.current = null;
  };

  const boxClick = useCallback((id: string) => {
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    onSelect(id);
  }, [onSelect]);
  const boxOpen = useCallback((id: string) => onOpen(id), [onOpen]);
  const focusBox = useCallback((id: string) => {
    [...(svg.current?.querySelectorAll<SVGGElement>('[data-box]') ?? [])].find(el => el.getAttribute('data-box') === id)?.focus({ preventScroll: true });
  }, []);
  const ensureVisible = useCallback((id: string) => {
    const r = rectsRef.current.get(id);
    if (!r) return;
    const { x, y, k } = view.current;
    const { width, height } = size.current;
    const left = r.x * k + x;
    const top = r.y * k + y;
    if (left < 0 || top < 0 || left + r.width * k > width || top + r.height * k > height) centerOn(id);
  }, [centerOn]);
  const boxKey = useCallback((e: ReactKeyboardEvent<SVGGElement>, id: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      onOpen(id);
    } else if (e.key === ' ') {
      e.preventDefault();
      onSelect(id);
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const next = neighbour(id, e.key, rectsRef.current);
      if (next) {
        setTabStop(next);
        focusBox(next);
        ensureVisible(next);
      }
    }
  }, [onOpen, onSelect, focusBox, ensureVisible]);

  // Plain keys, while the diagram has the focus: never with Ctrl, Cmd or Alt (those are the browser's: zoom, find, back), and never
  // while a field has the focus (the diagram's own search box is not inside, but nothing typed may be taken)
  const onCanvasKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
    const { width, height } = size.current;
    if (e.key === '+' || e.key === '=') zoomAt(1.25, width / 2, height / 2);
    else if (e.key === '-' || e.key === '_') zoomAt(0.8, width / 2, height / 2);
    else if (e.key === '0' || e.key === 'f' || e.key === 'F') fitAll();
    else if (e.key === '1') zoomAt(1 / view.current.k, width / 2, height / 2);
    else if (e.key === 'Escape') onSelect(null);
    else return;
    e.preventDefault();
  };

  // The tab stop is the selected box, else the first
  const order = useMemo(() => [...model.boxes].sort((a, b) => (rects.get(a.id)?.y ?? 0) - (rects.get(b.id)?.y ?? 0) || (rects.get(a.id)?.x ?? 0) - (rects.get(b.id)?.x ?? 0)), [model, rects]);
  const stop = tabStop && model.byId.has(tabStop) ? tabStop : selected && model.byId.has(selected) ? selected : order[0]?.id ?? null;
  const onFocusBox = useCallback((id: string) => setTabStop(id), []);

  const boxState = (id: string): BoxViewProps['state'] => {
    if (selected) return id === selected ? 'selected' : related.has(id) ? 'related' : 'dim';
    if (matches) return matches.has(id) ? 'normal' : 'dim';
    return 'normal';
  };
  const edgeState = (e: ModelEdge): EdgeViewProps['state'] => {
    if (hoverEdge) return hoverEdge === e.id ? 'active' : 'dim';
    if (selected) return e.from === selected || e.to === selected ? 'active' : 'dim';
    if (matches) return matches.has(e.from) || matches.has(e.to) ? 'normal' : 'dim';
    return 'normal';
  };

  // The lines that are lit are drawn last, over the others
  const edgeViews = model.edges.map(e => {
    const route = routes.get(e.id);
    if (!route) return null;
    const state = edgeState(e);
    const many = endMarks(route.points[0], route.fromSide);
    const one = endMarks(route.points[route.points.length - 1], route.toSide);
    return { state, node: <EdgeView key={e.id} id={e.id} d={pathOf(route.points)} foot={many.foot} bar={one.bar} nullable={e.nullable} state={state} title={edgeTitle(e)} onHover={setHoverEdge} /> };
  });
  const lines = [...edgeViews.filter(v => v && v.state !== 'active'), ...edgeViews.filter(v => v && v.state === 'active')].map(v => v!.node);

  const pad = 20;
  return (
    <div ref={wrap} tabIndex={-1} onKeyDown={onCanvasKey} className="relative h-full w-full overflow-hidden bg-background focus:outline-none">
      <svg
        ref={svg}
        role="group"
        aria-label={label}
        className="de-canvas block w-full h-full select-none"
        style={{ touchAction: 'none', cursor: 'default' }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMovePointer}
        onPointerUp={onUpPointer}
        onPointerCancel={onUpPointer}
        onClick={e => { if (e.target === e.currentTarget) onSelect(null); }}
      >
        <defs>
          <pattern id="de-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" className="fill-border" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#de-grid)" opacity={0.6} onClick={() => onSelect(null)} />
        <g ref={world}>
          <g>
            {frames.map((frame, i) => (
              <g key={frame.id} data-region={frame.id} pointerEvents="none">
                <rect x={frame.rect.x} y={frame.rect.y} width={frame.rect.width} height={frame.rect.height} rx={16} className={TINTS[i % TINTS.length]} fillOpacity={0.06} strokeOpacity={0.35} strokeWidth={1.4} />
                <text x={frame.rect.x + 16} y={frame.rect.y + REGION_TITLE - 8} fontSize={Math.max(14, look.font)} fontWeight={600} className="fill-muted">{frame.id}</text>
              </g>
            ))}
          </g>
          <g>{lines}</g>
          <g>
            {model.boxes.map(box => {
              const r = rects.get(box.id);
              if (!r) return null;
              return (
                <BoxView
                  key={box.id}
                  box={box}
                  x={r.x}
                  y={r.y}
                  state={boxState(box.id)}
                  hot={hotRows.get(box.id) ?? null}
                  tabStop={box.id === stop}
                  look={look}
                  t={t}
                  label={t('diagram.boxLabel', { name: box.id, type: box.type, fields: box.fieldCount, relations: degree.get(box.id) ?? 0 })}
                  onPointerDown={onBoxDown}
                  onClick={boxClick}
                  onDoubleClick={boxOpen}
                  onKeyDown={boxKey}
                  onFocus={onFocusBox}
                  onExpand={onExpand}
                />
              );
            })}
          </g>
        </g>
      </svg>
      <div ref={mini} className="absolute right-3 bottom-3 rounded-lg border border-border bg-popover/90 shadow-lg" style={{ display: 'none', width: 168, height: 112 }} aria-hidden>
        <svg
          width="100%"
          height="100%"
          viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ touchAction: 'none', cursor: 'pointer' }}
          onPointerDown={e => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            moveFromMini(e);
          }}
          onPointerMove={e => { if (e.buttons) moveFromMini(e); }}
        >
          {[...rects.entries()].map(([id, r]) => (
            <rect key={id} x={r.x} y={r.y} width={r.width} height={r.height} rx={6} className={id === selected ? 'fill-primary' : 'fill-muted'} fillOpacity={id === selected ? 0.9 : 0.35} />
          ))}
          <rect ref={miniView} className="fill-primary stroke-primary" fillOpacity={0.08} strokeWidth={Math.max(2, bounds.width / 90)} />
        </svg>
      </div>
    </div>
  );

  function moveFromMini(e: ReactPointerEvent<SVGSVGElement>) {
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    const b = boundsRef.current;
    const vb = { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
    const scale = Math.min(box.width / vb.w, box.height / vb.h);
    const wx = vb.x + (e.clientX - box.left - (box.width - vb.w * scale) / 2) / scale;
    const wy = vb.y + (e.clientY - box.top - (box.height - vb.h * scale) / 2) / scale;
    const { k } = view.current;
    view.current = { k, x: size.current.width / 2 - wx * k, y: size.current.height / 2 - wy * k };
    mode.current = 'free';
    apply();
  }
}
