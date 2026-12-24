import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useState } from 'react';
import {
  Background, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, applyEdgeChanges, applyNodeChanges, useReactFlow,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange,
} from '@xyflow/react';
import type { FlowDefinition, FlowPosition } from '../types';
import { NODE_HEIGHT, NODE_WIDTH } from './autoLayout';
import { canConnect, isTrigger, nodeSummary, portsOf, TRIGGER_ID, type Catalog } from './definition';
import type { BuilderIssue } from './issues';
import NodeCard, { type CardData } from './NodeCard';

export interface CanvasProps {
  definition: FlowDefinition;
  catalog: Catalog;
  selectedId: string | null;
  issues: Map<string, BuilderIssue[]>;
  readOnly: boolean;
  /** Centre on a node (a new `tick` centres again). */
  focus?: { id: string; tick: number } | null;
  texts: CardData['texts'] & { label: string };
  onSelect: (id: string | null) => void;
  onMove: (id: string, position: FlowPosition) => void;
  onConnect: (from: string, port: string, to: string) => void;
  onDeleteNodes: (ids: string[]) => void;
  onDeleteEdges: (ids: string[]) => void;
  /** A run's decoration (read-only views): the status of each node that ran, the edges it took, a click on a node. */
  nodeStatus?: Record<string, string>;
  takenEdges?: Set<string>;
  onNodeClick?: (id: string) => void;
  /** Replaces the default height classes. */
  className?: string;
}

const NODE_TYPES = { card: NodeCard };
const portLabel = (port: string) => (port.startsWith('case:') ? port.slice(5) : port);

function toNodes(p: CanvasProps): Node[] {
  return p.definition.nodes.map(node => {
    const entry = p.catalog.find(e => e.type === node.type);
    const trigger = node.id === TRIGGER_ID || isTrigger(node, p.catalog);
    const data: CardData = {
      node, entry, ports: portsOf(node, p.catalog), summary: nodeSummary(node), issues: p.issues.get(node.id) ?? [],
      unavailable: !entry || !entry.available, readOnly: p.readOnly, texts: p.texts,
      // With a run's statuses a node without one did not run (the trigger has no row: it always ran)
      status: p.nodeStatus ? p.nodeStatus[node.id] : undefined,
      dimmed: !!p.nodeStatus && !trigger && !p.nodeStatus[node.id],
    };
    return {
      id: node.id,
      type: 'card',
      position: node.position ?? { x: 0, y: 0 },
      data,
      selected: node.id === p.selectedId,
      deletable: !trigger && !p.readOnly,
      draggable: !p.readOnly,
      connectable: !p.readOnly,
      width: NODE_WIDTH,
    };
  });
}

function toEdges(def: FlowDefinition, readOnly: boolean, taken?: Set<string>): Edge[] {
  return def.edges.map(e => ({
    id: e.id,
    source: e.from,
    sourceHandle: e.port,
    target: e.to,
    targetHandle: 'in',
    label: e.port === 'out' ? undefined : portLabel(e.port),
    type: 'smoothstep',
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
  // React Flow keeps positions while a node is dragged; the definition gets the final one on drop
  const [nodes, setNodes] = useState<Node[]>(() => toNodes(props));
  const [edges, setEdges] = useState<Edge[]>(() => toEdges(definition, readOnly, props.takenEdges));
  // Rebuilt from the definition (and what is drawn from it) when one of them changes: state adjusted while rendering
  const nodeInputs = [definition, catalog, selectedId, issues, readOnly, props.texts, props.nodeStatus] as const;
  const [seenNodes, setSeenNodes] = useState(nodeInputs);
  if (nodeInputs.some((input, i) => input !== seenNodes[i])) {
    setSeenNodes(nodeInputs);
    setNodes(toNodes(props));
  }
  const [seenEdges, setSeenEdges] = useState<readonly [FlowDefinition, boolean, Set<string> | undefined]>([definition, readOnly, props.takenEdges]);
  if (seenEdges[0] !== definition || seenEdges[1] !== readOnly || seenEdges[2] !== props.takenEdges) {
    setSeenEdges([definition, readOnly, props.takenEdges]);
    setEdges(toEdges(definition, readOnly, props.takenEdges));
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
      fitView
      fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
      aria-label={props.texts.label}
    >
      <Background gap={20} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable ariaLabel={null} />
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
