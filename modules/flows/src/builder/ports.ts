import type { FlowEdge, FlowNode } from '../types';

export const NODE_WIDTH = 220;
/** A card with more than this many ports grows wider. */
const PLAIN_PORTS = 3;
const PORT_ROOM = 70;

/** The width of a card with `count` ports: 220 px, wider from the fourth port on so their labels have room. */
export const cardWidth = (count: number) => (count <= PLAIN_PORTS ? NODE_WIDTH : NODE_WIDTH + PORT_ROOM * (count - PLAIN_PORTS));

/**
 * Where the ports sit along the bottom of a card, as fractions of its width. A card with one port besides `error` has it
 * in the middle, so the main path leaves straight down (the error port goes to the right); otherwise the ports share the
 * width evenly.
 */
export function portFractions(ports: readonly string[]): number[] {
  const main = ports.filter(p => p !== 'error');
  if (main.length <= 1) return ports.map(p => (p === 'error' ? (main.length === 0 ? 0.5 : 0.86) : 0.5));
  return ports.map((_, i) => (i + 0.5) / ports.length);
}

/** The ports of a card as far as the definition tells (the real list comes from the step catalog): used by the layout when it has no catalog. */
export function inferPorts(node: FlowNode, edges: readonly FlowEdge[]): string[] {
  if (node.type === 'control.end' || node.type === 'control.fail') return [];
  const used = [...new Set(edges.filter(e => e.from === node.id).map(e => e.port))];
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && c !== '') : []);
  let main: string[];
  if (node.type === 'control.switch') main = [...new Set(strs(node.config.cases))].map(c => `case:${c}`).concat('default');
  else if (node.type === 'human.task') {
    const outcomes = Array.isArray(node.config.outcomes) ? (node.config.outcomes as { name?: unknown }[]).map(o => o?.name).filter((n): n is string => typeof n === 'string' && n !== '') : ['approve', 'reject'];
    main = [...new Set(outcomes)];
    if (typeof node.config.due === 'string' && node.config.due.trim() !== '') main.push('timeout');
  } else {
    main = used.filter(p => p !== 'error');
    if (main.length === 0) main = ['out'];
  }
  return node.type.startsWith('trigger.') ? main : [...main, 'error'];
}
