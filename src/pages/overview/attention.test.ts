import { describe, expect, it } from 'vitest';
import type { ConsoleExtensionInfo } from '@qodalis/console-kit';
import { isExternalPath, mergeAttention } from './attention';
import type { ModuleAttentionItem } from './OverviewExtensions';
import type { ServerAttentionItem } from '../../types';

const ext = (id: string) => ({ id, title: id }) as ConsoleExtensionInfo;
const mod = (id: string, item: string, level: 'error' | 'warning' = 'error', time?: string): ModuleAttentionItem =>
  ({ id: item, level, title: item, time, path: `/${item}`, extension: ext(id) });
const srv = (id: string, source: string, over: Partial<ServerAttentionItem> = {}): ServerAttentionItem =>
  ({ id, source, level: 'error', title: id, ...over });
const merge = (m: ModuleAttentionItem[], s: ServerAttentionItem[] | null) =>
  mergeAttention(m, s, e => e.title, id => `/x/${id}`);

describe('mergeAttention', () => {
  it('lists only the modules\' items when the server has no attention endpoint', () => {
    const rows = merge([mod('jobs', 'j1')], null);
    expect(rows.map(r => r.key)).toEqual(['m:jobs:j1']);
    expect(rows[0].href).toBe('/x/jobs/j1');
  });

  it('merges both lists: errors first, then newest first', () => {
    const rows = merge(
      [mod('db', 'old-warn', 'warning', '2026-12-17T10:00:00Z'), mod('db', 'old-err', 'error', '2026-12-17T08:00:00Z')],
      [srv('new-err', 'mail', { time: '2026-12-17T09:00:00Z' }), srv('new-warn', 'mail', { level: 'warning', time: '2026-12-17T11:00:00Z' })],
    );
    expect(rows.map(r => r.title)).toEqual(['new-err', 'old-err', 'new-warn', 'old-warn']);
  });

  it('drops the jobs module\'s items when the server returns items from the jobs source', () => {
    const rows = merge([mod('jobs', 'j1'), mod('db', 'd1')], [srv('j1', 'jobs', { level: 'warning', count: 3 })]);
    expect(rows.map(r => r.key).sort()).toEqual(['m:db:d1', 's:jobs:j1']);
  });

  it('keeps the jobs module\'s items when the server returns no jobs items', () => {
    const rows = merge([mod('jobs', 'j1')], [srv('svc', 'services')]);
    expect(rows.map(r => r.key).sort()).toEqual(['m:jobs:j1', 's:services:svc']);
  });

  it('marks absolute URLs external, keeps Console paths, and drops other paths', () => {
    const rows = merge([], [
      srv('a', 'x', { path: 'https://example.com/status' }),
      srv('b', 'x', { path: '/x/jobs/job-1' }),
      srv('c', 'x', { path: 'javascript:alert(1)' }),
      srv('d', 'x'),
    ]);
    const by = Object.fromEntries(rows.map(r => [r.title, r]));
    expect(by.a).toMatchObject({ href: 'https://example.com/status', external: true });
    expect(by.b).toMatchObject({ href: '/x/jobs/job-1', external: false });
    expect(by.c.href).toBeUndefined();
    expect(by.d.href).toBeUndefined();
  });

  it('detects absolute URLs', () => {
    expect(isExternalPath('http://a.b')).toBe(true);
    expect(isExternalPath('/a')).toBe(false);
  });
});
