// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { detailOf, flow, flowsServer, type Options } from './test/fixtures';
import type { FlowListItem } from './types';

// The suite runs next to hundreds of others on a busy machine: the page may take longer than a second to show
configure({ asyncUtilTimeout: 20000 });
vi.setConfig({ testTimeout: 60000 });
// The graph is covered by canvas.test.tsx (React Flow needs a ResizeObserver jsdom does not have)
vi.mock('./builder/Canvas', () => ({ default: () => null }));
const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => { unmount?.(); unmount = undefined; cleanup(); vi.restoreAllMocks(); });

const ERROR = { message: 'the flow does not hold tasks:use', at: '2026-12-27T10:00:00.000Z' };
const withError = (extra: Partial<FlowListItem> = {}) => flow('watcher', { ...extra, ...({ lastTriggerError: ERROR } as object) });

async function render(path: string, options: Options) {
  const server = flowsServer(options);
  const fake = fakeConsole('flows', { server: server.server, permissions: ['*'], path });
  unmount = await mountExtension(module, fake.context);
  return fake;
}

describe('the last error of a flow’s trigger', () => {
  it('marks the flow in the list, with the message as its tooltip and name', async () => {
    await render('/', { flows: [withError(), flow('quiet')] });
    const row = (await screen.findByRole('link', { name: 'watcher' })).closest('tr') as HTMLElement;
    const mark = within(row).getByRole('img', { name: /The trigger could not start this flow: the flow does not hold tasks:use/ });
    expect(mark.getAttribute('title')).toContain('the flow does not hold tasks:use');
    expect(within(screen.getByRole('link', { name: 'quiet' }).closest('tr') as HTMLElement).queryByRole('img', { name: /trigger could not/ })).toBeNull();
  });

  it('shows a quiet warning panel on the flow’s page with the message, the time and the help for the two known causes', async () => {
    const f = withError();
    await render('/id-watcher', { flows: [f], details: { 'id-watcher': { ...detailOf(f), lastTriggerError: ERROR } as never } });
    const panel = await screen.findByRole('note', { name: 'Trigger error' });
    expect(panel.textContent).toContain('The trigger could not start this flow: the flow does not hold tasks:use');
    expect(panel.querySelector('time')?.getAttribute('datetime')).toBe(ERROR.at);
    expect(panel.textContent).toContain('Grant the flow tasks:use');
    expect(panel.textContent).toContain('member of the project');
  });

  it('shows nothing without the field', async () => {
    const f = flow('plain');
    await render('/id-plain', { flows: [f], details: { 'id-plain': detailOf(f) } });
    await screen.findByRole('tab', { name: 'Overview' });
    expect(screen.queryByRole('note', { name: 'Trigger error' })).toBeNull();
  });

  it('goes away when the server clears it', async () => {
    const f = withError();
    const details: Record<string, never> = { 'id-watcher': { ...detailOf(f), lastTriggerError: ERROR } as never };
    const fake = await render('/id-watcher', { flows: [f], details });
    await screen.findByRole('note', { name: 'Trigger error' });
    details['id-watcher'] = { ...detailOf(f), lastTriggerError: undefined } as never;
    fake.emit({ type: 'flow:updated', flowId: f.id });
    await waitFor(() => expect(screen.queryByRole('note', { name: 'Trigger error' })).toBeNull());
  }, 60000);
});
