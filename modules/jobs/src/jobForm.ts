import type { JobUpdate } from './api';

/** The job edit form's fields, as typed. */
export type JobForm = {
  description: string;
  group: string;
  /** Comma-separated tags. */
  tags: string;
  timing: 'interval' | 'schedule';
  schedule: string;
  interval: string;
  maxRetries: string;
  timeout: string;
  overlapPolicy: string;
  maxConcurrentRuns: string;
};

/** Most tags a job may have, and the longest tag (the servers' limits). */
export const MAX_JOB_TAGS = 20;
export const MAX_JOB_TAG_LENGTH = 64;

/** Comma-separated tags as a list: trimmed, blanks and duplicates (ignoring case) dropped. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  return text.split(',').map(t => t.trim()).filter(t => {
    if (!t || seen.has(t.toLowerCase())) return false;
    seen.add(t.toLowerCase());
    return true;
  });
}

/** A duration every server parses: a whole number and a unit (s, m, h, d), e.g. "30s". */
const DURATION = /^\d+(s|m|h|d)$/;

export type JobFormErrorKey = 'jobs.invalidInterval' | 'jobs.invalidSchedule' | 'jobs.invalidRetries' | 'jobs.invalidTimeout' | 'jobs.invalidMaxConcurrentRuns' | 'jobs.invalidTags';

/** The problem of each field that changed (an unchanged field is never refused), as message keys, in form order. */
export function jobFormErrors(initial: JobForm, form: JobForm): Partial<Record<keyof JobForm, JobFormErrorKey>> {
  const errors: Partial<Record<keyof JobForm, JobFormErrorKey>> = {};
  const tags = parseTags(form.tags);
  if (tags.join(',') !== parseTags(initial.tags).join(',') && (tags.length > MAX_JOB_TAGS || tags.some(t => t.length > MAX_JOB_TAG_LENGTH))) {
    errors.tags = 'jobs.invalidTags';
  }
  const timingChanged = form.timing !== initial.timing;
  if (form.timing === 'interval' && (timingChanged || form.interval.trim() !== initial.interval)) {
    const interval = form.interval.replace(/\s+/g, '').toLowerCase();
    if (!DURATION.test(interval) || interval.startsWith('0')) errors.interval = 'jobs.invalidInterval';
  }
  if (form.timing === 'schedule' && (timingChanged || form.schedule.trim() !== initial.schedule)) {
    // Cron: five or six fields; the server checks the fields themselves
    const fields = form.schedule.trim().split(/\s+/);
    if (fields.length < 5 || fields.length > 6) errors.schedule = 'jobs.invalidSchedule';
  }
  if (form.maxRetries !== initial.maxRetries) {
    const retries = Number(form.maxRetries);
    if (!Number.isInteger(retries) || retries < 0) errors.maxRetries = 'jobs.invalidRetries';
  }
  if (form.timeout.trim() !== initial.timeout) {
    const timeout = form.timeout.replace(/\s+/g, '').toLowerCase();
    if (!DURATION.test(timeout)) errors.timeout = 'jobs.invalidTimeout';
  }
  if (form.maxConcurrentRuns.trim() !== initial.maxConcurrentRuns) {
    const max = Number(form.maxConcurrentRuns);
    if (!form.maxConcurrentRuns.trim() || !Number.isInteger(max) || max < 1) errors.maxConcurrentRuns = 'jobs.invalidMaxConcurrentRuns';
  }
  return errors;
}

/**
 * The fields that changed, as a `PUT /jobs/{id}` body, or the message key of the first invalid field. Changing the
 * timing sends the new schedule or interval (the server drops the other one).
 */
export function jobUpdateFrom(initial: JobForm, form: JobForm): { update: JobUpdate } | { error: JobFormErrorKey } {
  const errors = jobFormErrors(initial, form);
  const first = (['tags', 'interval', 'schedule', 'maxRetries', 'timeout', 'maxConcurrentRuns'] as const).find(name => errors[name]);
  if (first) return { error: errors[first]! };

  const update: JobUpdate = {};
  if (form.description !== initial.description) update.description = form.description.trim();
  if (form.group !== initial.group) update.group = form.group.trim();
  const tags = parseTags(form.tags);
  if (tags.join(',') !== parseTags(initial.tags).join(',')) update.tags = tags.length ? tags : null;

  const timingChanged = form.timing !== initial.timing;
  if (form.timing === 'interval' && (timingChanged || form.interval.trim() !== initial.interval)) {
    update.interval = form.interval.replace(/\s+/g, '').toLowerCase();
  }
  if (form.timing === 'schedule' && (timingChanged || form.schedule.trim() !== initial.schedule)) {
    update.schedule = form.schedule.trim().split(/\s+/).join(' ');
  }
  if (form.maxRetries !== initial.maxRetries) update.maxRetries = Number(form.maxRetries);
  if (form.timeout.trim() !== initial.timeout) update.timeout = form.timeout.replace(/\s+/g, '').toLowerCase();
  if (form.overlapPolicy && form.overlapPolicy !== initial.overlapPolicy) update.overlapPolicy = form.overlapPolicy;
  if (form.maxConcurrentRuns.trim() !== initial.maxConcurrentRuns) update.maxConcurrentRuns = Number(form.maxConcurrentRuns);
  return { update };
}
