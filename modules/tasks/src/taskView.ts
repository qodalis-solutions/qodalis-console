import type { Priority, Project, Role, Task } from './types';

/** What the account's permissions let it do on the page (the project role narrows it further, see {@link roleAbilities}). */
export interface Abilities {
  /** `tasks:use` or `tasks:admin`: the page at all. */
  use: boolean;
  /** `tasks:admin`: every project, deleting projects. */
  admin: boolean;
}

export const abilities = (hasPermission: (permission: string) => boolean): Abilities => {
  const admin = hasPermission('tasks:admin');
  return { use: admin || hasPermission('tasks:use'), admin };
};

/** What a project role allows (the server enforces it; the page hides or disables what it would refuse). */
export interface RoleAbilities {
  read: boolean;
  /** Create and change tasks, comment, move, watch. */
  write: boolean;
  /** Members, statuses, labels, archive, delete tasks, delete others' comments. */
  manage: boolean;
}

export function roleAbilities(role: Role | undefined, archived = false): RoleAbilities {
  const rank = role === 'admin' ? 3 : role === 'member' ? 2 : role === 'viewer' ? 1 : 0;
  return { read: rank >= 1, write: rank >= 2 && !archived, manage: rank >= 3 };
}

export const projectAbilities = (project: Pick<Project, 'role' | 'archived'> | undefined) => roleAbilities(project?.role, project?.archived);

export type DueState = 'overdue' | 'today' | 'soon' | 'later' | 'done';

/** How a due day is printed: the day as written (UTC midnight names the day), never shifted by the viewer's zone. */
export const DUE_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeZone: 'UTC' };

/** Whether a due time is a day without a time (the API answers a due date as `YYYY-MM-DDT00:00:00.000Z`). */
export const isDateOnly = (iso: string): boolean => /T00:00:00(\.000)?Z$/.test(iso);

/** Whole days from the viewer's calendar day to the due day (negative: past). The due day is its date part as written. */
export function dueDays(iso: string, now = new Date()): number {
  const due = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86_400_000);
}

/** The status fields a due state needs: a task in a status of the category `done` is never overdue. */
type DueTask = Pick<Task, 'dueAt' | 'completedAt'> & { status?: { category: string } };

/** Whether a due day is past (and the task still open), today, within two days, or further off. Due today is not overdue. */
export function dueState(task: DueTask, now = Date.now()): DueState | null {
  if (!task.dueAt || !/^\d{4}-\d{2}-\d{2}/.test(task.dueAt)) return null;
  if (task.completedAt || task.status?.category === 'done') return 'done';
  const days = dueDays(task.dueAt, new Date(now));
  return days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 2 ? 'soon' : 'later';
}

/** The due day in relative words of the locale, counted in whole days from the viewer's today: "today", "tomorrow", "in 3 days", "3 days ago". */
export const dueWords = (iso: string, locale: string, now = new Date()): string => relativeDayFormat(locale).format(dueDays(iso, now), 'day');

/** The value of a `<input type="date">` for an ISO time (its UTC day, as the server stores a day without a time). */
export const dateInputValue = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

/** The text a date input gives back as the API takes it: the day (UTC midnight), or null for none. */
export const dueFromInput = (value: string): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

export const PRIORITY_VARIANT: Record<Priority, 'error' | 'warning' | 'info' | 'neutral' | null> = {
  urgent: 'error',
  high: 'warning',
  medium: 'info',
  low: 'neutral',
  none: null,
};

export const initials = (name: string): string => {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

/** The Console URL of a path on another page (`/x/flows/runs`), from the current location. */
export function consoleHref(path: string, extensionId = 'tasks'): string {
  if (/^https?:\/\//i.test(path)) return path;
  const here = typeof window === 'undefined' ? '' : window.location.pathname;
  const at = here.indexOf(`/x/${extensionId}`);
  return `${at === -1 ? '' : here.slice(0, at)}${path}`;
}

/** The ref of a task from a `?task=` value, or null when it is not one (a project key and a number, or an id). */
export function taskRefFrom(value: string | null): string | null {
  if (!value) return null;
  return /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/.test(value) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) ? value : null;
}

/** The `@names` written in a text (as the server reads them, code skipped), for the people to highlight. */
export function mentionNames(text: string): string[] {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const out: string[] = [];
  for (const m of plain.matchAll(/(^|[^\w@])@([A-Za-z0-9_][A-Za-z0-9_.-]{0,63})/g)) out.push(m[2].replace(/[.-]+$/, ''));
  return out;
}

export const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;

/** A key suggested from a name: its first letters, upper case ("Demo project" gives DP, "Billing" gives BILL). */
export function suggestKey(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const key = words.length > 1 ? words.map(w => w[0]).join('') : words[0].slice(0, 4);
  return /^[A-Z]/.test(key) ? key.slice(0, 10) : '';
}


/** The `@` word the caret is in, and where it starts (null when the caret is not in one). */
export function mentionAt(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret);
  const m = /(^|[^\w@])@([A-Za-z0-9_.-]{0,64})$/.exec(before);
  return m ? { query: m[2], start: before.length - m[2].length - 1 } : null;
}


/** The options to print a due or start time: a day without a time is shown as that UTC day (never shifted by the viewer's zone). */
export const dayFormat = (iso: string): Intl.DateTimeFormatOptions => (isDateOnly(iso) ? { dateStyle: 'medium', timeZone: 'UTC' } : { dateStyle: 'medium', timeStyle: 'short' });

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();
/** The "yesterday / tomorrow / in 3 days" formatter of a locale, built once (one per card would freeze a long board). */
export function relativeDayFormat(locale: string): Intl.RelativeTimeFormat {
  let format = relativeFormats.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    relativeFormats.set(locale, format);
  }
  return format;
}

/** What the Console's page context says about a project (`usePageContext`): the key is its id. */
export function projectPageContext(project: { key: string; name: string; archived: boolean; private: boolean }) {
  return {
    plugin: 'tasks',
    kind: 'project',
    id: project.key,
    title: `${project.key} ${project.name}`,
    data: { archived: project.archived, private: project.private },
  };
}
