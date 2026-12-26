import { dueFromInput } from './taskView';
import { DUE_FILTERS, PRIORITIES, TASK_SORTS, type BulkSet, type Priority, type TaskSort } from './types';

/** The filters of the list as the URL keeps them (`?project=DEMO&status=Done&priority=high&due=overdue&q=...`). */
export const FILTER_KEYS = ['project', 'status', 'category', 'assignee', 'reporter', 'label', 'priority', 'due', 'q'] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

export const DEFAULT_SORT = '-updated';

/** The filters in a query, left out when empty or not allowed (`priority=weird` is no filter). */
export function filtersFrom(params: URLSearchParams): Filters {
  const out: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = (params.get(key) ?? '').trim();
    if (!value) continue;
    if (key === 'priority' && !(PRIORITIES as readonly string[]).includes(value)) continue;
    if (key === 'due' && !(DUE_FILTERS as readonly string[]).includes(value)) continue;
    if (key === 'category' && !['todo', 'active', 'done'].includes(value)) continue;
    out[key] = value;
  }
  return out;
}

export const hasFilters = (filters: Filters): boolean => Object.keys(filters).length > 0;

/** `-due`: the server's sort (a leading `-` is descending); the default when the URL has none or an unknown one. */
export function sortFrom(params: URLSearchParams): { field: TaskSort; desc: boolean; text: string } {
  const raw = params.get('sort') ?? DEFAULT_SORT;
  const desc = raw.startsWith('-');
  const field = (desc ? raw.slice(1) : raw) as TaskSort;
  if (!(TASK_SORTS as readonly string[]).includes(field)) return { field: 'updated', desc: true, text: DEFAULT_SORT };
  return { field, desc, text: raw };
}

/** The sort a click on a column header asks for: ascending first, then descending, then ascending again. */
export function nextSort(current: { field: TaskSort; desc: boolean }, field: TaskSort): string {
  if (current.field !== field) return field === 'updated' || field === 'created' ? `-${field}` : field;
  return current.desc ? field : `-${field}`;
}

export interface BulkValues extends Record<string, unknown> {
  statusId: string;
  priority: string;
  addAssignees: string[];
  removeAssignees: string[];
  addLabels: string[];
  removeLabels: string[];
  dueAt: string;
  clearDue: boolean;
}

export const EMPTY_BULK: BulkValues = { statusId: '', priority: '', addAssignees: [], removeAssignees: [], addLabels: [], removeLabels: [], dueAt: '', clearDue: false };

/** The `set` of the bulk call for the values of the form (only what was asked for). */
export function bulkSetOf(v: BulkValues): BulkSet {
  const set: BulkSet = {};
  if (v.statusId) set.statusId = v.statusId;
  if (v.priority) set.priority = v.priority as Priority;
  if (v.addAssignees.length) set.addAssignees = v.addAssignees;
  if (v.removeAssignees.length) set.removeAssignees = v.removeAssignees;
  if (v.addLabels.length) set.addLabels = v.addLabels;
  if (v.removeLabels.length) set.removeLabels = v.removeLabels;
  if (v.clearDue) set.dueAt = null;
  else if (dueFromInput(v.dueAt)) set.dueAt = v.dueAt;
  return set;
}

