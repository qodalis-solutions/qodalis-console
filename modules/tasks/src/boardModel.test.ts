import { describe, expect, it } from 'vitest';
import { appendPage, applyServerTask, findTask, insertTask, moveTask, neighboursAt, placeIndex, rankBefore, removeTask, sameLayout, toColumn, type ColumnState } from './boardModel';
import { STATUSES, task } from './test/fixtures';

const board = (): ColumnState[] => [
  toColumn({ ...STATUSES[0], total: 2, items: [task(1, { rank: 'B', status: { ...STATUSES[0] } }), task(2, { rank: 'D', status: { ...STATUSES[0] } })] }),
  toColumn({ ...STATUSES[1], total: 1, items: [task(3, { rank: 'C' })] }),
  toColumn({ ...STATUSES[2], total: 0, items: [] }),
];
const ids = (columns: ColumnState[], c: number) => columns[c].items.map(t => t.id);

describe('board model', () => {
  it('moves a card between columns and inside one, keeping the totals', () => {
    const moved = moveTask(board(), 't1', 's-todo', 0);
    expect(ids(moved, 0)).toEqual(['t2']);
    expect(ids(moved, 1)).toEqual(['t1', 't3']);
    expect([moved[0].total, moved[1].total]).toEqual([1, 2]);
    expect(moved[1].items[0].status.id).toBe('s-todo');
    expect(ids(moveTask(board(), 't1', 's-backlog', 1), 0)).toEqual(['t2', 't1']);
    expect(ids(moveTask(board(), 't3', 's-doing', 5), 2)).toEqual(['t3']);
  });

  it('names the neighbours the server needs: the card below and the card above, never the card itself', () => {
    expect(neighboursAt(board(), 't1', 's-backlog', 1)).toEqual({ after: 't2' });
    expect(neighboursAt(board(), 't3', 's-backlog', 1)).toEqual({ before: 't2', after: 't1' });
    expect(neighboursAt(board(), 't3', 's-backlog', 0)).toEqual({ before: 't1' });
    expect(neighboursAt(board(), 't1', 's-doing', 0)).toEqual({});
    expect(neighboursAt(board(), 't1', 's-backlog', 0)).toEqual({ before: 't2' });
  });

  it('puts a task as the server has it by its rank, or only counts it past the loaded part of a column', () => {
    const start = board();
    const placed = applyServerTask(start, task(9, { rank: 'C', status: { ...STATUSES[0] } }));
    expect(ids(placed, 0)).toEqual(['t1', 't9', 't2']);
    const partial = start.map((c, i) => (i === 0 ? { ...c, total: 80 } : c));
    const counted = applyServerTask(partial, task(9, { rank: 'Z', status: { ...STATUSES[0] } }));
    expect(ids(counted, 0)).toEqual(['t1', 't2']);
    expect(counted[0].total).toBe(81);
    expect(ids(applyServerTask(start, { ...start[0].items[0], status: { ...STATUSES[2] }, rank: 'A' }), 2)).toEqual(['t1']);
  });

  it('breaks a rank tie by id, appends pages without repeats, finds and removes', () => {
    expect(rankBefore({ rank: 'A', id: 'a' }, { rank: 'A', id: 'b' })).toBe(true);
    expect(rankBefore({ rank: 'a', id: 'a' }, { rank: 'B', id: 'a' })).toBe(false);
    const b = board();
    expect(ids(appendPage(b, 's-backlog', [task(2), task(7, { rank: 'E' })], 2, 3), 0)).toEqual(['t1', 't2', 't7']);
    expect(findTask(b, 't3')).toEqual({ column: 1, index: 0 });
    expect(ids(removeTask(b, 't3'), 1)).toEqual([]);
    expect(removeTask(b, 'nope')).toBe(b);
    expect(ids(insertTask(b, task(8), 's-doing', 9), 2)).toEqual(['t8']);
    expect(sameLayout(b, board())).toBe(true);
    expect(sameLayout(b, moveTask(board(), 't1', 's-todo', 0))).toBe(false);
  });

  it('turns a position of the Move to dialog into an index among the other cards', () => {
    const items = board()[0].items;
    expect(placeIndex(items, 't1', 'top')).toBe(0);
    expect(placeIndex(items, 't1', 'bottom')).toBe(1);
    expect(placeIndex(items, 't1', 'after:t2')).toBe(1);
    expect(placeIndex(items, 't2', 'after:t1')).toBe(1);
    expect(placeIndex(items, 't2', 'after:gone')).toBe(1);
  });
});
