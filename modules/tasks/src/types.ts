/** The tasks plugin's data (README of `@qodalis/cli-server-plugin-tasks`, spec `2026-12-26-tasks-plugin-design.md`), with its field names. */

export type Role = 'viewer' | 'member' | 'admin';
export type Category = 'todo' | 'active' | 'done';
export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent';
export type MemberKind = 'user' | 'group' | 'flow';

export const ROLES: readonly Role[] = ['viewer', 'member', 'admin'];
export const CATEGORIES: readonly Category[] = ['todo', 'active', 'done'];
export const PRIORITIES: readonly Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

export interface Page<T> {
  items: T[];
  total: number;
}

export interface Person {
  id: string;
  name: string;
}

/** The status a task shows (inside the task). */
export interface StatusRef {
  id: string;
  name: string;
  category: Category;
  color: string | null;
}

export interface Status extends StatusRef {
  position: number;
}

export interface Label {
  id: string;
  name: string;
  color: string | null;
}

export interface Task {
  id: string;
  ref: string;
  projectId: string;
  projectKey: string;
  number: number;
  title: string;
  /** Only in the answer for one task (not in lists and boards). */
  description?: string;
  status: StatusRef;
  priority: Priority;
  reporter: Person | null;
  assignees: Person[];
  labels: Label[];
  parentId: string | null;
  parentRef: string | null;
  subtaskCount: number;
  dueAt: string | null;
  startAt: string | null;
  rank: string;
  completedAt: string | null;
  version: number;
  source: string | null;
  sourceRef: string | null;
  createdAt: string;
  updatedAt: string;
  /** Only in the answer for one task. */
  watching?: boolean;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string;
  private: boolean;
  archived: boolean;
  archivedAt: string | null;
  version: number;
  /** The caller's role in the project. */
  role: Role;
  createdAt: string;
  updatedAt: string;
  taskCount?: number;
  openCount?: number;
  /** Only in the answer for one project. */
  statuses?: Status[];
  labels?: Label[];
}

export interface Member {
  kind: MemberKind;
  subjectId: string;
  name?: string;
  role: Role;
}

export interface BoardColumn extends Status {
  total: number;
  items: Task[];
}

export interface Board {
  project: { id: string; key: string; name: string; archived: boolean; version: number };
  statuses: BoardColumn[];
}

export interface Comment {
  id: string;
  taskId: string;
  author: Person;
  body: string;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ActivityKind = 'created' | 'changed' | 'commented' | 'comment_edited' | 'comment_deleted' | 'deleted';

export interface Activity {
  id: string;
  kind: ActivityKind;
  field: string | null;
  from: unknown;
  to: unknown;
  at: string;
  actor: Person;
}

export type MyWorkKind = 'assigned' | 'due' | 'mentioned' | 'watching' | (string & {});

export interface MyWorkItem {
  kind: MyWorkKind;
  id: string;
  title: string;
  subtitle: string;
  url: string;
  dueAt: string | null;
  priority: Priority | null;
  state: string | null;
  source: string;
  createdAt: string;
}

export interface MyWork extends Page<MyWorkItem> {
  totals: Record<string, number>;
  unavailable: Array<string | { source: string }>;
}

export interface BulkResult {
  ref: string;
  ok: boolean;
  task?: Task;
  error?: string;
  message?: string;
  field?: string;
}

export interface BulkAnswer {
  results: BulkResult[];
  succeeded: number;
  failed: number;
}

export interface BulkSet {
  statusId?: string;
  priority?: Priority;
  addAssignees?: string[];
  removeAssignees?: string[];
  addLabels?: string[];
  removeLabels?: string[];
  dueAt?: string | null;
}

/** The filters of `GET /tasks`, as the page keeps them in its URL. */
export interface TaskFilters {
  project?: string;
  status?: string;
  category?: string;
  assignee?: string;
  reporter?: string;
  label?: string;
  priority?: string;
  due?: string;
  parent?: string;
  q?: string;
}

export const TASK_SORTS = ['created', 'updated', 'due', 'priority', 'title', 'number'] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

export const DUE_FILTERS = ['overdue', 'today', 'week', 'none'] as const;
