import type { NodeProps } from '@xyflow/react';
import type { FlowDefinition } from '../types';
import { NODE_HEIGHT, NODE_WIDTH } from './autoLayout';

const PAD = 24;
/** The strip with the lane's name above its cards. */
export const HEADER = 28;
/** The least room between two bands. */
const BETWEEN = 8;

export interface Band { lane: string; x: number; y: number; width: number; height: number }

/**
 * The lane of every positioned card: its own, or (a card with none, such as the trigger or an end) that of the card that
 * leads to it (the trigger: of the card it leads to), so every card sits in some band. Empty when no card has a lane.
 */
export function effectiveLanes(def: FlowDefinition): Map<string, string> {
  const result = new Map<string, string>();
  if (!def.nodes.some(n => n.lane && n.position)) return result;
  for (const n of def.nodes) if (n.lane && n.position) result.set(n.id, n.lane);
  const order = def.nodes.filter(n => n.position).sort((a, b) => a.position!.y - b.position!.y || a.position!.x - b.position!.x);
  const first = [...result.values()][0];
  // First from the cards that lead to it (top to bottom), then from the ones it leads to (bottom to top)
  for (const n of order) {
    if (result.has(n.id)) continue;
    const from = def.edges.find(e => e.to === n.id && result.has(e.from));
    if (from) result.set(n.id, result.get(from.from)!);
  }
  for (const n of [...order].reverse()) {
    if (result.has(n.id)) continue;
    const to = def.edges.find(e => e.from === n.id && result.has(e.to));
    result.set(n.id, to ? result.get(to.to)! : first);
  }
  return result;
}

/**
 * One band per lane, side by side and never overlapping: each wraps the cards of its lane sideways, and where two lanes'
 * cards come closer than the padding allows the boundary falls between them. All bands span the whole height of the
 * graph and carry the name of the lane in a strip at the top. Lanes are ordered by where their cards are.
 */
export function laneBands(def: FlowDefinition, widths?: ReadonlyMap<string, number>): Band[] {
  const lanes = effectiveLanes(def);
  if (lanes.size === 0) return [];
  const extent = new Map<string, { left: number; right: number }>();
  let top = Infinity;
  let bottom = -Infinity;
  for (const n of def.nodes) {
    const lane = lanes.get(n.id);
    if (!lane || !n.position) continue;
    const e = extent.get(lane);
    const right = n.position.x + (widths?.get(n.id) ?? NODE_WIDTH);
    if (!e) extent.set(lane, { left: n.position.x, right });
    else { e.left = Math.min(e.left, n.position.x); e.right = Math.max(e.right, right); }
    top = Math.min(top, n.position.y);
    bottom = Math.max(bottom, n.position.y + NODE_HEIGHT);
  }
  const ordered = [...extent].sort(([, a], [, b]) => a.left + a.right - (b.left + b.right));
  const bands = ordered.map(([lane, e]) => ({ lane, left: e.left - PAD, right: e.right + PAD }));
  for (let i = 1; i < bands.length; i++) {
    const a = bands[i - 1];
    const b = bands[i];
    if (a.right + BETWEEN > b.left) {
      const middle = (extent.get(a.lane)!.right + extent.get(b.lane)!.left) / 2;
      a.right = Math.max(extent.get(a.lane)!.right, Math.min(a.right, middle - BETWEEN / 2));
      b.left = Math.min(extent.get(b.lane)!.left, Math.max(b.left, middle + BETWEEN / 2));
    }
  }
  const y = top - PAD - HEADER;
  const height = bottom + PAD - y;
  return bands.map(b => ({ lane: b.lane, x: b.left, y, width: b.right - b.left, height }));
}

/** The band whose columns contain `x` (a card's centre), if any. */
export const bandAt = (bands: Band[], x: number): Band | undefined => bands.find(b => x >= b.x && x <= b.x + b.width);

/** The labelled band behind a lane's cards; it takes no clicks. */
export default function LaneBand({ data }: NodeProps) {
  const { lane, width, height } = data as { lane: string; width: number; height: number };
  return (
    <div data-testid={`lane-${lane}`} aria-label={lane} className="pointer-events-none rounded-xl border border-border/75 bg-control/30" style={{ width, height }}>
      <div className="flex items-center rounded-t-xl border-b border-border/60 bg-control/60 px-3 text-[11px] font-semibold uppercase tracking-wide text-muted truncate" style={{ height: HEADER }}>{lane}</div>
    </div>
  );
}
