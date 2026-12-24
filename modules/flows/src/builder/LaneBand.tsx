import type { NodeProps } from '@xyflow/react';
import type { FlowDefinition } from '../types';
import { NODE_HEIGHT, NODE_WIDTH } from './autoLayout';

const PAD = 24;
const LABEL = 22;

export interface Band { lane: string; x: number; y: number; width: number; height: number }

/** One band per lane, around the steps of that lane (where they are now: the bands follow the positions of the nodes). */
export function laneBands(def: FlowDefinition): Band[] {
  const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  for (const node of def.nodes) {
    if (!node.lane || !node.position) continue;
    const { x, y } = node.position;
    const box = boxes.get(node.lane);
    if (!box) boxes.set(node.lane, { x1: x, y1: y, x2: x + NODE_WIDTH, y2: y + NODE_HEIGHT });
    else {
      box.x1 = Math.min(box.x1, x); box.y1 = Math.min(box.y1, y); box.x2 = Math.max(box.x2, x + NODE_WIDTH); box.y2 = Math.max(box.y2, y + NODE_HEIGHT);
    }
  }
  return [...boxes].map(([lane, b]) => ({ lane, x: b.x1 - PAD, y: b.y1 - PAD - LABEL, width: b.x2 - b.x1 + 2 * PAD, height: b.y2 - b.y1 + 2 * PAD + LABEL }));
}

/** The labelled band behind a lane's steps; it takes no clicks. */
export default function LaneBand({ data }: NodeProps) {
  const { lane, width, height } = data as { lane: string; width: number; height: number };
  return (
    <div data-testid={`lane-${lane}`} aria-label={lane} className="pointer-events-none rounded-xl border border-dashed border-border bg-control/40" style={{ width, height }}>
      <div className="px-3 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted truncate">{lane}</div>
    </div>
  );
}
