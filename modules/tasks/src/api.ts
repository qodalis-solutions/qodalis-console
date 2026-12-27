import { errorText, type ExtensionApi } from '@qodalis/console-kit';
import type {
  Activity, Board, BulkAnswer, BulkSet, Comment, Label, Member, MyWork, Page, Person, Priority, Project, Status, StatusRef, Task, TaskFilters,
} from './types';

/** The tasks plugin's API (spec `2026-12-26-tasks-plugin-design.md`, section 6). One function per route. */
export const API = '/api/v1/qcli/tasks';

export const enc = encodeURIComponent;

/** `?a=1&b=2` from the entries that have a value (empty text, undefined, null and false are left out). */
export function queryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === false) continue;
    const text = String(value).trim();
    if (text !== '') q.set(key, text);
  }
  const text = q.toString();
  return text ? `?${text}` : '';
}

/** The error code of an API failure (`{ error, message, field? }`), e.g. `conflict`; undefined when there is none. */
export function errorCode(err: unknown): string | undefined {
  const body = (err as { body?: { error?: unknown } } | null)?.body;
  return typeof body?.error === 'string' ? body.error : undefined;
}

/** The HTTP status of an API failure, when it has one. */
export function errorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** The text of an API failure for a person: the server's `message`, else the kit's `errorText`. */
export function errorMessage(err: unknown): string {
  const message = (err as { body?: { message?: unknown } } | null)?.body?.message;
  return typeof message === 'string' && message.trim() !== '' ? message : errorText(err);
}

/** The current task a 409 `conflict` answer carries. */
export function conflictTask(err: unknown): Task | undefined {
  const task = (err as { body?: { task?: unknown } } | null)?.body?.task;
  return task && typeof task === 'object' ? (task as Task) : undefined;
}

export interface PageQuery {
  page?: number;
  size?: number;
}

// --- Projects ---

export const listProjects = (api: ExtensionApi, query: PageQuery & { archived?: 'true' | 'false' | 'all' } = {}) =>
  api.get<Page<Project>>(`${API}/projects${queryString({ archived: query.archived, page: query.page, size: query.size })}`);
export const getProject = (api: ExtensionApi, key: string) => api.get<Project>(`${API}/projects/${enc(key)}`);
export interface CreateProjectBody {
  key: string;
  name: string;
  description?: string;
  private?: boolean;
}
export const createProject = (api: ExtensionApi, body: CreateProjectBody) => api.post<Project>(`${API}/projects`, body);
export const updateProject = (api: ExtensionApi, key: string, body: { name?: string; description?: string; private?: boolean; expectedVersion: number }) =>
  api.put<Project>(`${API}/projects/${enc(key)}`, body);
export const deleteProject = (api: ExtensionApi, key: string) => api.del<unknown>(`${API}/projects/${enc(key)}?confirm=${enc(key)}`);
export const archiveProject = (api: ExtensionApi, key: string, archived: boolean) => api.post<Project>(`${API}/projects/${enc(key)}/${archived ? 'archive' : 'unarchive'}`, {});

export const getMembers = (api: ExtensionApi, key: string) => api.get<Page<Member>>(`${API}/projects/${enc(key)}/members`);
export const saveMembers = (api: ExtensionApi, key: string, members: Member[]) =>
  api.put<Page<Member>>(`${API}/projects/${enc(key)}/members`, { members: members.map(m => ({ kind: m.kind, subjectId: m.subjectId, role: m.role })) });

export const listStatuses = (api: ExtensionApi, key: string) => api.get<Page<Status>>(`${API}/projects/${enc(key)}/statuses`);
export const addStatus = (api: ExtensionApi, key: string, body: { name: string; category: string; color?: string | null }) => api.post<Status>(`${API}/projects/${enc(key)}/statuses`, body);
export const updateStatus = (api: ExtensionApi, key: string, id: string, body: { name?: string; category?: string; color?: string | null }) =>
  api.put<Status>(`${API}/projects/${enc(key)}/statuses/${enc(id)}`, body);
export const deleteStatus = (api: ExtensionApi, key: string, id: string, moveTo: string) => api.del<unknown>(`${API}/projects/${enc(key)}/statuses/${enc(id)}?moveTo=${enc(moveTo)}`);
export const orderStatuses = (api: ExtensionApi, key: string, ids: string[]) => api.put<Page<Status>>(`${API}/projects/${enc(key)}/statuses/order`, { ids });

export const listLabels = (api: ExtensionApi, key: string) => api.get<Page<Label>>(`${API}/projects/${enc(key)}/labels`);
export const addLabel = (api: ExtensionApi, key: string, body: { name: string; color?: string | null }) => api.post<Label>(`${API}/projects/${enc(key)}/labels`, body);
export const updateLabel = (api: ExtensionApi, key: string, id: string, body: { name?: string; color?: string | null }) => api.put<Label>(`${API}/projects/${enc(key)}/labels/${enc(id)}`, body);
export const deleteLabel = (api: ExtensionApi, key: string, id: string) => api.del<unknown>(`${API}/projects/${enc(key)}/labels/${enc(id)}`);

// --- Board and tasks ---

export const getBoard = (api: ExtensionApi, key: string) => api.get<Board>(`${API}/projects/${enc(key)}/board`);
export const getBoardPage = (api: ExtensionApi, key: string, statusId: string, page: number) =>
  api.get<Page<Task>>(`${API}/projects/${enc(key)}/board/${enc(statusId)}${queryString({ page })}`);

export interface TaskQuery extends TaskFilters, PageQuery {
  sort?: string;
}
export const listTasks = (api: ExtensionApi, query: TaskQuery = {}) => api.get<Page<Task>>(`${API}/tasks${queryString({ ...query })}`);
export const getTask = (api: ExtensionApi, ref: string) => api.get<Task>(`${API}/tasks/${enc(ref)}`);

export interface CreateTaskBody {
  project: string;
  title: string;
  description?: string;
  statusId?: string;
  priority?: Priority;
  assignees?: string[];
  labels?: string[];
  dueAt?: string | null;
  parentId?: string | null;
}
export const createTask = (api: ExtensionApi, body: CreateTaskBody) => api.post<Task>(`${API}/tasks`, body);

export interface UpdateTaskBody {
  title?: string;
  description?: string;
  statusId?: string;
  priority?: Priority;
  assignees?: string[];
  labels?: string[];
  dueAt?: string | null;
  startAt?: string | null;
  parentId?: string | null;
  expectedVersion: number;
}
export const updateTask = (api: ExtensionApi, ref: string, body: UpdateTaskBody) => api.put<Task>(`${API}/tasks/${enc(ref)}`, body);
export const deleteTask = (api: ExtensionApi, ref: string, expectedVersion: number) => api.del<unknown>(`${API}/tasks/${enc(ref)}?expectedVersion=${expectedVersion}`);
export const moveTask = (api: ExtensionApi, ref: string, body: { statusId: string; before?: string; after?: string }) => api.post<Task>(`${API}/tasks/${enc(ref)}/move`, body);
export const bulkTasks = (api: ExtensionApi, refs: string[], set: BulkSet) => api.post<BulkAnswer>(`${API}/tasks/bulk`, { refs, set });

export const listComments = (api: ExtensionApi, ref: string, query: PageQuery = {}) => api.get<Page<Comment>>(`${API}/tasks/${enc(ref)}/comments${queryString({ page: query.page, size: query.size })}`);
export const addComment = (api: ExtensionApi, ref: string, body: string) => api.post<Comment>(`${API}/tasks/${enc(ref)}/comments`, { body });
export const editComment = (api: ExtensionApi, ref: string, id: string, body: string) => api.put<Comment>(`${API}/tasks/${enc(ref)}/comments/${enc(id)}`, { body });
export const deleteComment = (api: ExtensionApi, ref: string, id: string) => api.del<unknown>(`${API}/tasks/${enc(ref)}/comments/${enc(id)}`);
export const listActivity = (api: ExtensionApi, ref: string, query: PageQuery = {}) => api.get<Page<Activity>>(`${API}/tasks/${enc(ref)}/activity${queryString({ page: query.page, size: query.size })}`);
export const setWatching = (api: ExtensionApi, ref: string, watching: boolean) => (watching ? api.put<{ watching: boolean }>(`${API}/tasks/${enc(ref)}/watch`, {}) : api.del<{ watching: boolean }>(`${API}/tasks/${enc(ref)}/watch`));

export const getMyWork = (api: ExtensionApi, query: PageQuery & { kind?: string } = {}) => api.get<MyWork>(`${API}/my-work${queryString({ kind: query.kind, page: query.page, size: query.size })}`);
/** The counts only (the menu badge and the My work tab): `total` is what waits on the person. */
export const getMyWorkCount = (api: ExtensionApi) => api.get<{ total: number; totals: Record<string, number>; unavailable: Array<string | { source: string }> }>(`${API}/my-work/count`);
/** Marks mentions read: task refs (`ids`) of the mentions to clear, or `{ all: true }`. */
export const markMentionsRead = (api: ExtensionApi, ids: string[] | 'all') => api.post<{ marked: number }>(`${API}/my-work/mentions/read`, ids === 'all' ? { all: true } : { ids });
export const listPeople = (api: ExtensionApi, project: string, q = '', size = 20) => api.get<Page<Person>>(`${API}/people${queryString({ project, q, size })}`);

export type { StatusRef };
