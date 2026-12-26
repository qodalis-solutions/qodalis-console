import type { BoardColumn, Status, Task } from './types';

/** A board column as the page holds it: the status, the tasks loaded so far (by rank) and how many the server has in all. */
export interface ColumnState extends Status {
  total: number;
  items: Task[];
  /** The last page of the column that was loaded (1 is the first 50). */
  page: number;
}

export const toColumn = (column: BoardColumn): ColumnState => ({ ...column, page: 1 });

/** Whether `a` is above `b` in a column: ranks compare ordinally, a tie breaks by id (spec section 4). */
export const rankBefore = (a: Pick<Task, 'rank' | 'id'>, b: Pick<Task, 'rank' | 'id'>): boolean => a.rank < b.rank || (a.rank === b.rank && a.id < b.id);

export const findTask = (columns: readonly ColumnState[], id: string): { column: number; index: number } | null => {
  for (let c = 0; c < columns.length; c++) {
    const index = columns[c].items.findIndex(t => t.id === id);
    if (index !== -1) return { column: c, index };
  }
  return null;
};

/** Takes a task out of the board (its column's total goes down). */
export function removeTask(columns: ColumnState[], id: string): ColumnState[] {
  const at = findTask(columns, id);
  if (!at) return columns;
  return columns.map((column, c) => (c === at.column ? { ...column, total: Math.max(0, column.total - 1), items: column.items.filter(t => t.id !== id) } : column));
}

/** Puts a task into a column at an index (clamped; the column's total goes up). */
export function insertTask(columns: ColumnState[], task: Task, statusId: string, index: number): ColumnState[] {
  return columns.map(column => {
    if (column.id !== statusId) return column;
    const items = [...column.items];
    items.splice(Math.max(0, Math.min(index, items.length)), 0, task);
    return { ...column, total: column.total + 1, items };
  });
}

/** The task as the status of the column it sits in shows it. */
const inStatus = (task: Task, column: ColumnState): Task => ({ ...task, status: { id: column.id, name: column.name, category: column.category, color: column.color } });

/** Moves a task to an index of another (or the same) column, as the board shows it while and right after a drag. */
export function moveTask(columns: ColumnState[], id: string, statusId: string, index: number): ColumnState[] {
  const at = findTask(columns, id);
  const target = columns.find(c => c.id === statusId);
  if (!at || !target) return columns;
  const task = inStatus(columns[at.column].items[at.index], target);
  return insertTask(removeTask(columns, id), task, statusId, index);
}

/**
 * What the server needs to place the task at `index` of a column: the task below it (`before`) and the one above it
 * (`after`), without the task itself. A column with no other task needs neither.
 */
export function neighboursAt(columns: readonly ColumnState[], id: string, statusId: string, index: number): { before?: string; after?: string } {
  const items = (columns.find(c => c.id === statusId)?.items ?? []).filter(t => t.id !== id);
  const at = Math.max(0, Math.min(index, items.length));
  return { ...(items[at] ? { before: items[at].id } : {}), ...(at > 0 ? { after: items[at - 1].id } : {}) };
}

/** The index a task has in its column right now, or -1. */
export const indexOf = (columns: readonly ColumnState[], id: string): number => findTask(columns, id)?.index ?? -1;

/**
 * A task as the server has it now (an answer to a move, or the re-read after an event): it replaces what the board
 * holds and sits by its rank. A column that is not loaded as far as the rank only counts it in its total.
 */
export function applyServerTask(columns: ColumnState[], task: Task): ColumnState[] {
  const without = removeTask(columns, task.id);
  const target = without.find(c => c.id === task.status.id);
  if (!target) return without;
  const complete = target.items.length >= target.total;
  const last = target.items[target.items.length - 1];
  if (!complete && last && rankBefore(last, task)) return without.map(c => (c.id === target.id ? { ...c, total: c.total + 1 } : c));
  let index = target.items.findIndex(t => rankBefore(task, t));
  if (index === -1) index = target.items.length;
  return insertTask(without, task, target.id, index);
}

/** Appends a loaded page to a column (a task that is already there is not repeated). */
export function appendPage(columns: ColumnState[], statusId: string, tasks: Task[], page: number, total: number): ColumnState[] {
  return columns.map(column => {
    if (column.id !== statusId) return column;
    const known = new Set(column.items.map(t => t.id));
    return { ...column, page, total, items: [...column.items, ...tasks.filter(t => !known.has(t.id))] };
  });
}

/** The same tasks in the same places (a drag that ended where it began changes nothing). */
export function sameLayout(a: readonly ColumnState[], b: readonly ColumnState[]): boolean {
  return a.length === b.length && a.every((column, i) => column.id === b[i].id && column.items.length === b[i].items.length && column.items.every((t, j) => t.id === b[i].items[j].id));
}

/** Where a task goes when a position is picked in the dialog: the status and the index among that column's other tasks. */
export function placeIndex(items: readonly Task[], taskId: string, position: string): number {
  const others = items.filter(t => t.id !== taskId);
  if (position === 'top') return 0;
  if (position.startsWith('after:')) {
    const at = others.findIndex(t => t.id === position.slice(6));
    return at === -1 ? others.length : at + 1;
  }
  return others.length;
}

