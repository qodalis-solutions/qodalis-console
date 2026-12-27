import { createContext, useContext } from 'react';
import type { Abilities } from './taskView';
import type { Project } from './types';

/** What the tabs and the drawer share: the projects, the account's abilities, and the page's routing. */
export interface TasksContextValue {
  can: Abilities;
  /** Every project the account sees (null while loading). */
  projects: Project[] | null;
  reloadProjects: () => void;
  /** The page's query. */
  params: URLSearchParams;
  /** Changes the query (keys with `undefined` are dropped); `push` adds a history entry. */
  setQuery: (patch: Record<string, string | undefined>, push?: boolean) => void;
  go: (path: string) => void;
  openTask: (ref: string) => void;
  closeTask: () => void;
  /** Called with the changed ref after the drawer changes a task, so the open tab can refresh. */
  changed: (ref: string) => void;
  /** Reads the My work count again (the drawer marked mentions read). */
  refreshAttention: () => void;
  /** A counter the tabs add to their dependencies to re-read after the drawer changed something. */
  version: number;
}

export const TasksContext = createContext<TasksContextValue | null>(null);

export function useTasks(): TasksContextValue {
  const value = useContext(TasksContext);
  if (!value) throw new Error('useTasks outside the Tasks page');
  return value;
}
