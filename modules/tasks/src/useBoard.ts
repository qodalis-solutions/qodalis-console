import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi, useConsole } from '@qodalis/console-kit';
import { errorMessage, getBoard, getBoardPage, listTasks, moveTask as moveTaskApi, errorStatus } from './api';
import { applyServerTask, appendPage, findTask, moveTask, neighboursAt, removeTask, toColumn, type ColumnState } from './boardModel';
import { useI18n } from './i18n';
import type { Board } from './types';

export interface BoardState {
  project: Board['project'];
  columns: ColumnState[];
}

/**
 * One project's board: the columns with their first 50 tasks, "load more" per column, moves that show at once and roll
 * back with a notice when the server refuses, and live updates from the `task:*` events that re-read only the task
 * that changed (and never while a card is being dragged: the changes wait until it is dropped).
 */
export function useBoard(projectKey: string | null, refreshToken = 0) {
  const { t } = useI18n();
  const api = useApi();
  const { notify, onServerEvent } = useConsole();
  // The answer with the project it is for: a board of another project is not shown while the new one loads
  const [raw, setRaw] = useState<(BoardState & { key: string }) | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: unknown } | null>(null);
  const state = raw && raw.key === projectKey ? raw : null;
  const error = failure && failure.key === projectKey ? failure.error : null;
  const stateRef = useRef<BoardState | null>(null);
  // Held while a card is dragged: events are remembered and handled once it is dropped
  const dragging = useRef(false);
  const inFlight = useRef(new Set<string>());
  const pendingRefs = useRef(new Set<string>());
  const pendingReload = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const keyRef = useRef(projectKey);
  useEffect(() => {
    stateRef.current = state;
    keyRef.current = projectKey;
  });

  const setColumns = useCallback((update: (columns: ColumnState[]) => ColumnState[]) => {
    setRaw(prev => (prev ? { ...prev, columns: update(prev.columns) } : prev));
  }, []);

  const load = useCallback((quiet: boolean): Promise<void> => {
    const key = projectKey;
    if (!key) return Promise.resolve();
    return getBoard(api, key).then(
      board => {
        if (!alive.current || keyRef.current !== key) return;
        setRaw({ key, project: board.project, columns: board.statuses.map(toColumn) });
        setFailure(null);
      },
      e => {
        if (!alive.current || keyRef.current !== key) return;
        if (!quiet || !stateRef.current) setFailure({ key, error: e });
      },
    );
  }, [api, projectKey]);

  useEffect(() => {
    alive.current = true;
    void load(false);
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, [load]);
  useEffect(() => { if (refreshToken > 0) void load(true); }, [refreshToken, load]);

  /** Reads again what the events named (one task at a time, through the list so that reading does not mark mentions read). */
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (dragging.current) return;
    const key = keyRef.current;
    if (!key) return;
    if (pendingReload.current) {
      pendingReload.current = false;
      pendingRefs.current.clear();
      await load(true);
      return;
    }
    const refs = [...pendingRefs.current];
    pendingRefs.current.clear();
    await Promise.all(refs.map(async ref => {
      if (inFlight.current.has(ref)) return;
      try {
        const page = await listTasks(api, { project: key, q: ref, size: 5 });
        if (!alive.current || keyRef.current !== key) return;
        const fresh = page.items.find(i => i.ref === ref);
        if (fresh) setColumns(columns => (inFlight.current.has(ref) ? columns : applyServerTask(columns, fresh)));
        else setColumns(columns => removeTask(columns, stateRef.current?.columns.flatMap(c => c.items).find(i => i.ref === ref)?.id ?? ''));
      } catch {
        // The next event or reload will catch up
      }
    }));
  }, [api, load, setColumns]);

  useEffect(() => {
    if (!projectKey) return;
    return onServerEvent('task:*', event => {
      if (event.projectKey !== projectKey) return;
      const type = String(event.type);
      if (type === 'task:project-changed') pendingReload.current = true;
      else if (type === 'task:deleted' && typeof event.taskId === 'string') {
        const id = event.taskId;
        if (!dragging.current) setColumns(columns => removeTask(columns, id));
        else pendingReload.current = true;
        return;
      } else if (typeof event.ref === 'string') {
        const known = stateRef.current?.columns.flatMap(c => c.items).find(i => i.ref === event.ref);
        // Our own write, or one the board already shows
        if (known && typeof event.version === 'number' && event.version <= known.version && type !== 'task:created') return;
        pendingRefs.current.add(event.ref);
      } else {
        pendingReload.current = true;
      }
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 300);
    });
  }, [onServerEvent, projectKey, flush, setColumns]);

  /** Holds events while a card is dragged, and handles them when it is dropped. */
  const setDragging = useCallback((on: boolean) => {
    dragging.current = on;
    if (!on && (pendingReload.current || pendingRefs.current.size > 0)) timer.current = setTimeout(() => void flush(), 50);
  }, [flush]);

  /** Moves a task to an index of a column: shown at once, undone with a notice when the server refuses. */
  const move = useCallback(async (taskId: string, statusId: string, index: number): Promise<boolean> => {
    const before = stateRef.current?.columns;
    if (!before) return false;
    const at = findTask(before, taskId);
    if (!at) return false;
    const task = before[at.column].items[at.index];
    const neighbours = neighboursAt(before, taskId, statusId, index);
    setColumns(columns => moveTask(columns, taskId, statusId, index));
    inFlight.current.add(task.ref);
    try {
      const next = await moveTaskApi(api, task.ref, { statusId, ...neighbours });
      if (alive.current) setColumns(columns => applyServerTask(columns, next));
      return true;
    } catch (e) {
      if (alive.current) {
        setColumns(() => before);
        const gone = errorStatus(e) === 404;
        notify(t(gone ? 'tasks.board.moveGone' : 'tasks.board.moveFailed', { ref: task.ref, reason: errorMessage(e) }), 'error');
        void load(true);
      }
      return false;
    } finally {
      inFlight.current.delete(task.ref);
    }
  }, [api, load, notify, setColumns, t]);

  const loadMore = useCallback(async (statusId: string) => {
    const key = projectKey;
    const column = stateRef.current?.columns.find(c => c.id === statusId);
    if (!key || !column) return;
    try {
      const page = await getBoardPage(api, key, statusId, column.page + 1);
      if (alive.current) setColumns(columns => appendPage(columns, statusId, page.items, column.page + 1, page.total));
    } catch (e) {
      notify(errorMessage(e), 'error');
    }
  }, [api, notify, projectKey, setColumns]);

  return { state, error, reload: () => load(false), refresh: () => load(true), move, loadMore, setDragging, setColumns };
}
