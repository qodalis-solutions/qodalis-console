import { personText } from './flowActor';
import type { MessageKey, Translate } from './i18n';
import { DUE_FORMAT, dayFormat } from './taskView';
import type { Activity, Priority } from './types';

type Format = (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;

const FIELD_KEY: Record<string, string> = { dueAt: 'due', startAt: 'start' };

const names = (value: unknown): string =>
  Array.isArray(value) ? value.map(v => (v && typeof v === 'object' ? String((v as { name?: unknown }).name ?? (v as { id?: unknown }).id ?? '') : String(v))).filter(Boolean).join(', ') : '';

/** One side of a change (`from` or `to`) as text, or '' when it is empty. */
function side(field: string, value: unknown, t: Translate, formatDate: Format): string {
  if (value === null || value === undefined || value === '') return '';
  switch (field) {
    case 'status':
      return typeof value === 'object' ? String((value as { name?: unknown }).name ?? '') : String(value);
    case 'assignees':
    case 'labels':
      return names(value);
    case 'priority':
      return t(`tasks.priority.${value as Priority}` as const);
    case 'dueAt':
      return formatDate(String(value), DUE_FORMAT);
    case 'startAt':
      return formatDate(String(value), dayFormat(String(value)));
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}

/** A line of a task's history: "ann changed the priority from Low to High". */
export function describeActivity(entry: Activity, t: Translate, formatDate: Format): string {
  const actor = personText(entry.actor, t);
  if (entry.kind !== 'changed' || !entry.field) return t(`tasks.activity.${entry.kind}` as const, { actor });
  const field = entry.field;
  if (field === 'description') return t('tasks.activity.description', { actor });
  if (field === 'parent') return entry.to ? t('tasks.activity.parentSet', { actor }) : t('tasks.activity.parentCleared', { actor });
  const label = t(`tasks.field.${FIELD_KEY[field] ?? field}` as MessageKey);
  const from = side(field, entry.from, t, formatDate);
  const to = side(field, entry.to, t, formatDate);
  if (from && to) return t('tasks.activity.changed', { actor, field: label, from, to });
  if (to) return t('tasks.activity.set', { actor, field: label, to });
  if (from) return t('tasks.activity.cleared', { actor, field: label, from });
  return t('tasks.activity.touched', { actor, field: label });
}
