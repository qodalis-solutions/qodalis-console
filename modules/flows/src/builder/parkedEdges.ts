import { useRef } from 'react';
import type { FlowDefinition, FlowEdge } from '../types';
import type { PortChange } from './definition';

/**
 * The rows of a list of ports (switch cases, task outcomes) whose name is empty while it is typed keep their edges here,
 * by row, until the name is valid again or the row is removed.
 */
export function useParkedEdges(def: FlowDefinition, nodeId: string, prefix: string) {
  const parked = useRef(new Map<string, FlowEdge[]>());
  const key = (i: number) => `${nodeId}:${i}`;
  return {
    /** The change for row `at` getting the name `to` (it had `from`). */
    rename(at: number, from: string, to: string): PortChange | undefined {
      if (from !== '' && to === '') {
        parked.current.set(key(at), def.edges.filter(e => e.from === nodeId && e.port === prefix + from));
        return { rename: { from, to } };
      }
      if (from === '' && to !== '') {
        const keep = parked.current.get(key(at));
        parked.current.delete(key(at));
        return { rename: { from, to, keep } };
      }
      return from === to ? undefined : { rename: { from, to } };
    },
    /** The change for removing row `at`, which had the name `name`; the rows below it move up. */
    remove(at: number, count: number, name: string): PortChange {
      const next = new Map(parked.current);
      for (let i = at; i < count; i++) {
        const moved = parked.current.get(key(i + 1));
        if (moved) next.set(key(i), moved); else next.delete(key(i));
      }
      parked.current = next;
      return { remove: name };
    },
  };
}
