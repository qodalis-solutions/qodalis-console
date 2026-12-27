// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ConsoleExtension, ConsoleExtensionContext } from '@qodalis/console-kit';
import extension from './index';

const module = extension as ConsoleExtension;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const context = (answer: () => Response) => {
  const fetch = vi.fn(async () => answer());
  return { context: { fetch } as unknown as ConsoleExtensionContext, fetch };
};

describe('the menu badge of the Tasks module', () => {
  it('counts what waits for the person: the total of My work, approvals and mentions included', async () => {
    const { context: c, fetch } = context(() => json({ total: 3, totals: { approval: 2, mentioned: 1 }, unavailable: [] }));
    expect(await module.menuBadge!(c)).toBe(3);
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/qcli/tasks/my-work/count');
  });

  it('is refreshed on the task events and on the events that open or close a flow task', () => {
    expect(module.menuBadgeEvents).toEqual(['task:*', 'flow:task-*']);
  });

  it('answers null for a count it cannot read, so the menu shows nothing', async () => {
    expect(await module.menuBadge!(context(() => json({ error: 'forbidden' }, 403)).context)).toBeNull();
    expect(await module.menuBadge!(context(() => json({ nothing: true })).context)).toBeNull();
  });
});
