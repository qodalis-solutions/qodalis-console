import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateFormat } from '@qodalis/console-kit';
import { bulkSetOf, EMPTY_BULK, filtersFrom, nextSort, sortFrom } from './listModel';
import { describeActivity } from './activityText';
import { createTranslations } from '@qodalis/console-kit';
import { messages } from './messages';
import { DUE_FORMAT, dueDays, dueState, dueWords, internalRefOf, mentionAt, mentionNames, projectAbilities, roleAbilities, suggestKey, taskRefFrom, abilities } from './taskView';
import { internalRef, kindsOf } from './myWorkModel';

describe('due dates', () => {
  const now = new Date(2026, 11, 27, 15, 0).getTime();
  it('counts a day without a time in whole days: today is not overdue, yesterday is', () => {
    expect(dueDays('2026-12-28T00:00:00.000Z', new Date(now))).toBe(1);
    expect(dueState({ dueAt: '2026-12-27T00:00:00.000Z', completedAt: null }, now)).toBe('today');
    expect(dueState({ dueAt: '2026-12-26T00:00:00.000Z', completedAt: null }, now)).toBe('overdue');
    expect(dueState({ dueAt: '2026-12-29T00:00:00.000Z', completedAt: null }, now)).toBe('soon');
    expect(dueState({ dueAt: '2027-01-20T00:00:00.000Z', completedAt: null }, now)).toBe('later');
    expect(dueState({ dueAt: '2026-12-26T00:00:00.000Z', completedAt: '2026-12-26T09:00:00Z' }, now)).toBe('done');
    expect(dueState({ dueAt: null, completedAt: null }, now)).toBeNull();
  });
});

describe('a due date is a calendar day, in any time zone', () => {
  afterEach(() => vi.unstubAllEnvs());
  const open = { completedAt: null };
  const doneStatus = { category: 'done' as const };

  for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
    it(`never shifts the day and counts whole days in ${zone}`, () => {
      vi.stubEnv('TZ', zone);
      // Late evening and early morning of the viewer's own day: the due day does not move with either
      for (const now of [new Date(2026, 11, 27, 0, 5), new Date(2026, 11, 27, 23, 55)]) {
        expect(dueDays('2026-12-27T00:00:00.000Z', now)).toBe(0);
        expect(dueDays('2026-12-28T00:00:00.000Z', now)).toBe(1);
        expect(dueDays('2026-12-26T00:00:00.000Z', now)).toBe(-1);
        expect(dueState({ ...open, dueAt: '2026-12-27T00:00:00.000Z' }, now.getTime())).toBe('today');
        expect(dueState({ ...open, dueAt: '2026-12-26T00:00:00.000Z' }, now.getTime())).toBe('overdue');
      }
      // The date shown is the day written, whatever the zone
      expect(dateFormat('en', DUE_FORMAT).format(new Date('2026-12-30T00:00:00.000Z'))).toBe('Dec 30, 2026');
      expect(dateFormat('de', DUE_FORMAT).format(new Date('2026-01-01T00:00:00.000Z'))).toContain('2026');
    });
  }

  it('says whole days only: today, tomorrow, yesterday, in 3 days, 3 days ago', () => {
    const now = new Date(2026, 11, 27, 9, 0);
    const words = (day: string) => dueWords(`${day}T00:00:00.000Z`, 'en', now);
    expect(words('2026-12-27')).toBe('today');
    expect(words('2026-12-28')).toBe('tomorrow');
    expect(words('2026-12-26')).toBe('yesterday');
    expect(words('2026-12-30')).toBe('in 3 days');
    expect(words('2026-12-24')).toBe('3 days ago');
    expect(words('2026-12-27')).not.toMatch(/minute|hour/);
  });

  it('is overdue when the day is before today and the status is not done', () => {
    const now = new Date(2026, 11, 27, 12, 0).getTime();
    expect(dueState({ ...open, dueAt: '2026-12-26T00:00:00.000Z', status: { category: 'active' } }, now)).toBe('overdue');
    expect(dueState({ ...open, dueAt: '2026-12-26T00:00:00.000Z', status: doneStatus }, now)).toBe('done');
    expect(dueState({ ...open, dueAt: '2026-12-27T00:00:00.000Z', status: { category: 'todo' } }, now)).toBe('today');
  });
});

describe('abilities', () => {
  it('derives what an account and a project role allow', () => {
    expect(abilities(p => p === 'tasks:use')).toEqual({ use: true, admin: false });
    expect(abilities(p => p === 'tasks:admin')).toEqual({ use: true, admin: true });
    expect(abilities(() => false)).toEqual({ use: false, admin: false });
    expect(roleAbilities('viewer')).toEqual({ read: true, write: false, manage: false });
    expect(roleAbilities('member')).toEqual({ read: true, write: true, manage: false });
    expect(roleAbilities('admin')).toEqual({ read: true, write: true, manage: true });
    expect(projectAbilities({ role: 'admin', archived: true })).toEqual({ read: true, write: false, manage: true });
    expect(roleAbilities(undefined).read).toBe(false);
  });
});

describe('text helpers', () => {
  it('finds the mention being typed and the names mentioned', () => {
    expect(mentionAt('hello @an', 9)).toEqual({ query: 'an', start: 6 });
    expect(mentionAt('mail me@example.com', 19)).toBeNull();
    expect(mentionAt('@', 1)).toEqual({ query: '', start: 0 });
    expect(mentionNames('hi @ann and @bob. `@code` mail a@b.com')).toEqual(['ann', 'bob']);
  });
  it('reads refs, keys and links', () => {
    expect(taskRefFrom('DEMO-12')).toBe('DEMO-12');
    expect(taskRefFrom('demo-12')).toBeNull();
    expect(taskRefFrom('9f1c2d3e-0000-4000-8000-000000000000')).toBeTruthy();
    expect(taskRefFrom(null)).toBeNull();
    expect(suggestKey('Demo project')).toBe('DP');
    expect(suggestKey('Billing')).toBe('BILL');
    expect(suggestKey('123')).toBe('');
    expect(internalRef('/x/tasks?task=DEMO-3')).toBe('DEMO-3');
    expect(internalRef('/x/flows/tasks')).toBeNull();
    expect(internalRefOf).toBeUndefined();
    expect(kindsOf({ watching: 1, approval: 2, assigned: 0, custom: 4 })).toEqual(['approval', 'watching', 'custom']);
  });
});

describe('list model', () => {
  it('reads the filters and the sort of the URL and ignores what is not allowed', () => {
    const f = filtersFrom(new URLSearchParams('project=DEMO&priority=high&due=weird&category=active&q=%20redirect%20&x=1'));
    expect(f).toEqual({ project: 'DEMO', priority: 'high', category: 'active', q: 'redirect' });
    expect(sortFrom(new URLSearchParams('sort=-due'))).toMatchObject({ field: 'due', desc: true });
    expect(sortFrom(new URLSearchParams('sort=bogus'))).toMatchObject({ field: 'updated', desc: true });
    expect(nextSort({ field: 'updated', desc: true }, 'title')).toBe('title');
    expect(nextSort({ field: 'title', desc: false }, 'title')).toBe('-title');
    expect(nextSort({ field: 'title', desc: true }, 'title')).toBe('title');
  });
  it('builds a bulk change from what was set only', () => {
    expect(bulkSetOf(EMPTY_BULK)).toEqual({});
    expect(bulkSetOf({ ...EMPTY_BULK, priority: 'low', addLabels: ['l1'], dueAt: '2026-12-30' })).toEqual({ priority: 'low', addLabels: ['l1'], dueAt: '2026-12-30' });
    expect(bulkSetOf({ ...EMPTY_BULK, clearDue: true, dueAt: '2026-12-30' })).toEqual({ dueAt: null });
    expect(bulkSetOf({ ...EMPTY_BULK, dueAt: 'soon' })).toEqual({});
  });
});

describe('history lines', () => {
  const { t, formatDate } = createTranslations(messages, 'en');
  const at = (field: string | null, from: unknown, to: unknown, kind: 'changed' | 'created' = 'changed') => describeActivity({ id: '1', kind, field, from, to, at: '2026-12-26T10:00:00Z', actor: { id: 'u', name: 'ann' } }, t, formatDate);
  it('says who did what', () => {
    expect(at(null, null, null, 'created')).toBe('ann created the task');
    expect(at('priority', 'low', 'high')).toBe('ann changed Priority from Low to High');
    expect(at('status', { id: 'a', name: 'To do' }, { id: 'b', name: 'Done' })).toBe('ann changed Status from To do to Done');
    expect(at('assignees', [], [{ id: 'u', name: 'bob' }])).toBe('ann set Assignees to bob');
    expect(at('dueAt', '2026-12-30T00:00:00.000Z', null)).toMatch(/cleared Due/);
    expect(at('description', 'a', 'b')).toBe('ann changed the description');
  });
});
