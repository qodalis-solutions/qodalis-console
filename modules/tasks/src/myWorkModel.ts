import type { MyWork, MyWorkItem } from './types';

/** The items of one kind of My work: how many the server has in all, and the pages loaded. */
export interface Section {
  kind: string;
  items: MyWorkItem[];
  total: number;
  page: number;
}

/** The events of the flows plugin that open, claim or close a flow task (an Approval in My work). */
export const FLOW_TASK_EVENTS = 'flow:task-*';

const KIND_ORDER = ['approval', 'assigned', 'mentioned', 'due', 'watching'];

export const kindsOf = (totals: Record<string, number>): string[] =>
  Object.keys(totals)
    .filter(kind => totals[kind] > 0)
    .sort((a, b) => {
      const ia = KIND_ORDER.indexOf(a);
      const ib = KIND_ORDER.indexOf(b);
      return (ia === -1 ? KIND_ORDER.length : ia) - (ib === -1 ? KIND_ORDER.length : ib) || a.localeCompare(b);
    });

/** The sources of the providers that did not answer (a name, or an object with the source). */
export const unavailableNames = (unavailable: MyWork['unavailable']): string[] => unavailable.map(u => (typeof u === 'string' ? u : u.source));

/** The URL of an item that stays on this page: `/x/tasks?task=DEMO-1` (its ref), else null. */
export function internalRef(url: string): string | null {
  const match = /^\/x\/tasks(?:\/[^?#]*)?\?(?:[^#]*&)?task=([^&#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

