import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useState } from 'react';
import {
  Background, BaseEdge, Controls, MarkerType, MiniMap, Panel, ReactFlow, getSmoothStepPath, ReactFlowProvider, applyEdgeChanges, applyNodeChanges, useInternalNode, useReactFlow, useStoreApi,
  type Connection, type Edge, type EdgeProps, type EdgeChange, type Node, type NodeChange,
} from '@xyflow/react';
import type { FlowDefinition, FlowPosition } from '../types';
import { NODE_HEIGHT, NODE_WIDTH } from './autoLayout';
import { canConnect, isTrigger, nodeSummary, portsOf, TRIGGER_ID, type Catalog } from './definition';
import type { BuilderIssue } from './issues';
import { STEP_DRAG_TYPE } from './dragType';
import NodeCard, { type CardData } from './NodeCard';
import LaneBand, { laneBands } from './LaneBand';
import { geometryOf, roundedPath, routeAll, type Point } from './edgeRoute';
import { cardWidth } from './ports';

export interface CanvasProps {
  definition: FlowDefinition;
  catalog: Catalog;
  selectedId: string | null;
  issues: Map<string, BuilderIssue[]>;
  readOnly: boolean;
  /** `all`: always fit the whole graph (a run's picture); default: fit to the width when the graph is too tall to stay readable. */
  fit?: 'all' | 'readable';
  /** Centre on a node (a new `tick` centres again). */
  focus?: { id: string; tick: number } | null;
  texts: CardData['texts'] & { label: string; minimap?: string };
  onSelect: (id: string | null) => void;
  onMove: (id: string, position: FlowPosition) => void;
  onConnect: (from: string, port: string, to: string) => void;
  onDeleteNodes: (ids: string[]) => void;
  onDeleteEdges: (ids: string[]) => void;
  /** A palette entry was dropped on the canvas, at this flow position (the node's top left). */
  onDropStep?: (type: string, position: FlowPosition) => void;
  /** A run's decoration (read-only views): the status of each node that ran, the edges it took, a click on a node. */
  nodeStatus?: Record<string, string>;
  takenEdges?: Set<string>;
  onNodeClick?: (id: string) => void;
  /** Debugging: breakpoints (ids) and the step the run stands before; clicking a step's marker toggles its breakpoint. */
  debug?: { breakpoints: ReadonlySet<string>; pausedAt?: string; toggle: (id: string) => void; label: (id: string, set: boolean) => string };
  /** Replaces the default height classes. */
  className?: string;
}

/** A smoothstep edge whose label sits just below its own source handle, so the labels of edges that split from one node never overlap. */
/**
 * An edge from a node back to itself (the body of a `For each` that is the loop node itself): out of the port at the
 * bottom, round the right side of the card, and in at the top; a smoothstep would cut through the card.
 */
export function selfLoopPath(sourceX: number, sourceY: number, targetX: number, targetY: number, right: number): string {
  const out = Math.max(sourceY, targetY) + 24;
  const above = Math.min(sourceY, targetY) - 24;
  const r = 8;
  return `M ${sourceX} ${sourceY} V ${out - r} Q ${sourceX} ${out} ${sourceX + r} ${out} H ${right - r} Q ${right} ${out} ${right} ${out - r} V ${above + r} Q ${right} ${above} ${right - r} ${above} H ${targetX + r} Q ${targetX} ${above} ${targetX} ${above + r} V ${targetY}`;
}

function PortEdge({ source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, style, data }: EdgeProps) {
  const own = useInternalNode(source);
  const loop = source === target;
  const right = own ? own.internals.positionAbsolute.x + (own.measured.width ?? NODE_WIDTH) + 28 : Math.max(sourceX, targetX) + NODE_WIDTH / 2 + 28;
  const points = (data as { points?: Point[] } | undefined)?.points;
  // The planned route holds while the cards are where the plan put them (not while one is being dragged)
  // The planned route holds while the cards are where the plan put them (not while one is being dragged); its ends are
  // moved onto the handles' real edges (a few px beyond the card's border)
  const planned = points && points.length >= 2 && Math.abs(points[0].x - sourceX) < 2 && Math.abs(points[0].y - sourceY) < 8 && Math.abs(points[points.length - 1].x - targetX) < 2 && Math.abs(points[points.length - 1].y - targetY) < 8
    ? [{ x: points[0].x, y: sourceY }, ...points.slice(1, -1), { x: points[points.length - 1].x, y: targetY }]
    : null;
  const path = loop
    ? selfLoopPath(sourceX, sourceY, targetX, targetY, right)
    : planned
      ? roundedPath(planned)
      : getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })[0];
  return <BaseEdge path={path} markerEnd={markerEnd} style={style} />;
}

const NODE_TYPES = { card: NodeCard, lane: LaneBand };
const EDGE_TYPES = { port: PortEdge };

const widthsOf = (def: FlowDefinition, catalog: CanvasProps['catalog']) => new Map(def.nodes.map(n => [n.id, cardWidth(portsOf(n, catalog).length)] as const));

/** The data of two cards is the same when every member is (lists by their items): an unchanged card is not drawn again. */
function sameData(a: CardData, b: CardData): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(k => {
    const x = a[k]; const y = b[k];
    if (x === y) return true;
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => v === y[i]);
    if (k === 'debug' && x && y) { const d = x as NonNullable<CardData['debug']>; const e = y as NonNullable<CardData['debug']>; return d.breakpoint === e.breakpoint && d.paused === e.paused && d.toggle === e.toggle && d.label === e.label; }
    return false;
  });
}

export function toNodes(p: CanvasProps, prev?: Map<string, Node>): Node[] {
  const bands: Node[] = laneBands(p.definition, widthsOf(p.definition, p.catalog)).map(b => ({
    id: `lane:${b.lane}`, type: 'lane', position: { x: b.x, y: b.y }, data: { lane: b.lane, width: b.width, height: b.height },
    width: b.width, height: b.height, zIndex: -1, draggable: false, selectable: false, connectable: false, deletable: false, focusable: false,
  }));
  return [...bands, ...p.definition.nodes.map(node => {
    const entry = p.catalog.find(e => e.type === node.type);
    const trigger = node.id === TRIGGER_ID || isTrigger(node, p.catalog);
    const data: CardData = {
      node, entry, ports: portsOf(node, p.catalog), summary: nodeSummary(node), issues: p.issues.get(node.id) ?? [],
      unavailable: !entry || !entry.available, readOnly: p.readOnly, texts: p.texts,
      // With a run's statuses a node without one did not run (the trigger has no row: it always ran)
      status: p.nodeStatus ? p.nodeStatus[node.id] : undefined,
      dimmed: !!p.nodeStatus && !trigger && !p.nodeStatus[node.id],
      debug: p.debug ? { breakpoint: p.debug.breakpoints.has(node.id), paused: p.debug.pausedAt === node.id, toggle: p.debug.toggle, label: p.debug.label(node.id, p.debug.breakpoints.has(node.id)) } : undefined,
    };
    const before = prev?.get(node.id);
    const selected = node.id === p.selectedId;
    const position = node.position ?? { x: 0, y: 0 };
    // Nothing of this card changed: the same node object goes back to React Flow, which then leaves it alone
    if (before && before.selected === selected && before.position.x === position.x && before.position.y === position.y && before.deletable === (!trigger && !p.readOnly) && before.draggable === !p.readOnly && sameData(before.data as CardData, data)) return before;
    return {
      id: node.id,
      type: 'card',
      position: node.position ?? { x: 0, y: 0 },
      data,
      selected: node.id === p.selectedId,
      deletable: !trigger && !p.readOnly,
      draggable: !p.readOnly,
      connectable: !p.readOnly,
      width: cardWidth(portsOf(node, p.catalog).length),
    };
  })];
}

function toEdges(def: FlowDefinition, readOnly: boolean, catalog: CanvasProps['catalog'], taken?: Set<string>): Edge[] {
  const byId = new Map(def.nodes.map(n => [n.id, n]));
  const ports = (id: string) => (byId.has(id) ? portsOf(byId.get(id)!, catalog) : []);
  const routes = routeAll(def, geometryOf(def, ports, widthsOf(def, catalog)));
  return def.edges.map(e => ({
    id: e.id,
    source: e.from,
    sourceHandle: e.port,
    target: e.to,
    targetHandle: 'in',
    type: 'port',
    data: { points: routes.get(e.id) },
    markerEnd: { type: MarkerType.ArrowClosed },
    style: {
      ...(e.port === 'error' ? { stroke: 'var(--qcli-error)' } : {}),
      ...(taken ? (taken.has(e.id) ? { strokeWidth: 3, ...(e.port === 'error' ? {} : { stroke: 'var(--qcli-primary)' }) } : { opacity: 0.35 }) : {}),
    },
    className: taken?.has(e.id) ? 'taken' : undefined,
    deletable: !readOnly,
    focusable: true,
  }));
}

function Inner(props: CanvasProps) {
  const { definition, catalog, selectedId, issues, readOnly, focus, onSelect, onMove, onConnect, onDeleteNodes, onDeleteEdges } = props;
  const rf = useReactFlow();
  const store = useStoreApi();
  // Fit to the graph; a graph too tall for the view is fitted to its width instead (text stays readable, the person pans down)
  const fit = useCallback(() => {
    const { width, height } = store.getState();
    const bounds = rf.getNodesBounds(rf.getNodes());
    if (!width || !height || !bounds.width || !bounds.height) { void rf.fitView({ padding: { top: '24px', right: '24px', bottom: '24px', left: '56px' }, maxZoom: 1 }); return; }
    const byWidth = Math.min(1, (width - 80) / bounds.width);
    const both = Math.min(byWidth, (height - 48) / bounds.height);
    if (props.fit === 'all' || both >= 0.6) { void rf.fitView({ padding: { top: '24px', right: '24px', bottom: '24px', left: '56px' }, maxZoom: 1 }); return; }
    const zoom = Math.max(byWidth, 0.3);
    void rf.setViewport({ x: 56 - bounds.x * zoom + Math.max(0, (width - 80 - bounds.width * zoom) / 2), y: 24 - bounds.y * zoom, zoom });
  }, [rf, store, props.fit]);
  const [map, setMap] = useState(false);
  // React Flow keeps positions while a node is dragged; the definition gets the final one on drop
  const [nodes, setNodes] = useState<Node[]>(() => toNodes(props));
  const [edges, setEdges] = useState<Edge[]>(() => toEdges(definition, readOnly, catalog, props.takenEdges));
  // Rebuilt from the definition (and what is drawn from it) when one of them changes: state adjusted while rendering
  const nodeInputs = [definition, catalog, selectedId, issues, readOnly, props.texts, props.nodeStatus, props.debug] as const;
  const [seenNodes, setSeenNodes] = useState(nodeInputs);
  if (nodeInputs.some((input, i) => input !== seenNodes[i])) {
    setSeenNodes(nodeInputs);
    setNodes(ns => toNodes(props, new Map(ns.map(n => [n.id, n]))));
  }
  const [seenEdges, setSeenEdges] = useState<readonly [FlowDefinition, boolean, Set<string> | undefined, unknown]>([definition, readOnly, props.takenEdges, catalog]);
  if (seenEdges[0] !== definition || seenEdges[1] !== readOnly || seenEdges[2] !== props.takenEdges || seenEdges[3] !== catalog) {
    setSeenEdges([definition, readOnly, props.takenEdges, catalog]);
    setEdges(toEdges(definition, readOnly, catalog, props.takenEdges));
  }

  useEffect(() => {
    if (!focus) return;
    const node = definition.nodes.find(n => n.id === focus.id);
    if (node?.position) void rf.setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + NODE_HEIGHT / 2, { zoom: Math.max(rf.getZoom(), 0.8), duration: 250 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.tick]);

  const onNodesChange = useCallback((changes: NodeChange[]) => setNodes(ns => applyNodeChanges(changes.filter(c => c.type !== 'remove'), ns)), []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => setEdges(es => applyEdgeChanges(changes.filter(c => c.type !== 'remove'), es)), []);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={(_, node) => { onSelect(node.id); props.onNodeClick?.(node.id); }}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_, node) => onMove(node.id, { x: Math.round(node.position.x), y: Math.round(node.position.y) })}
      onConnect={(c: Connection) => c.source && c.target && onConnect(c.source, c.sourceHandle ?? 'out', c.target)}
      isValidConnection={c => !!c.source && !!c.target && canConnect(definition, c.source, c.sourceHandle ?? 'out', c.target, catalog)}
      onNodesDelete={deleted => onDeleteNodes(deleted.map(n => n.id))}
      onEdgesDelete={deleted => onDeleteEdges(deleted.map(e => e.id))}
      deleteKeyCode={readOnly ? null : ['Delete', 'Backspace']}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      elementsSelectable
      onlyRenderVisibleElements={nodes.length > 100}
      minZoom={0.1}
      onInit={fit}
      onDragOver={e => {
        if (!readOnly && props.onDropStep && e.dataTransfer.types.includes(STEP_DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={e => {
        const type = e.dataTransfer.getData(STEP_DRAG_TYPE);
        if (readOnly || !type || !props.onDropStep) return;
        e.preventDefault();
        const at = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        props.onDropStep(type, { x: Math.round(at.x - NODE_WIDTH / 2), y: Math.round(at.y - NODE_HEIGHT / 2) });
      }}
      aria-label={props.texts.label}
    >
      <Background gap={20} />
      <Controls showInteractive={false} onFitView={fit} />
      {map && <MiniMap pannable zoomable ariaLabel={null} style={{ width: 120, height: 80, marginBottom: 40 }} />}
      <Panel position="bottom-right">
        <button
          type="button"
          aria-pressed={map}
          aria-label={props.texts.minimap ?? 'Overview map'}
          title={props.texts.minimap ?? 'Overview map'}
          onClick={() => setMap(m => !m)}
          className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[11px] text-muted hover:text-heading"
        >
          ▦
        </button>
      </Panel>
    </ReactFlow>
  );
}

/** The canvas (React Flow): cards, edges, drag to move, handle to node to connect, Delete to remove. */
export default function Canvas(props: CanvasProps) {
  return (
    <div className={`qcli-flow ${props.className ?? 'h-[28rem] lg:h-[calc(100vh-18rem)] min-h-[24rem]'} rounded-xl border border-border overflow-hidden`}>
      <ReactFlowProvider>
        <Inner {...props} />
      </ReactFlowProvider>
    </div>
  );
}
