// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { flowsServer, type Options } from './test/fixtures';
import type { FlowSource } from './types';

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;
beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const SOURCES: FlowSource[] = [
  { id: 'files', title: 'Files', kind: 'files', mode: 'code', flows: 3, lastLoadedAt: '2026-12-24T09:00:00Z' },
  { id: 'seed', title: 'Seed flows', kind: 'directory', mode: 'seed', flows: 1 },
  { id: 'broken', title: 'Broken', kind: 'files', mode: 'code', flows: 0, lastLoadedAt: '2026-12-24T08:00:00Z', error: 'Flows: source broken: flows/a.flow.yaml: line 3, column 1: unknown key (and 1 more faulty items)', faults: [{ item: 'flows/a.flow.yaml', message: 'line 3, column 1: unknown key' }, { item: 'flows/b.flow.yaml', message: 'duplicate name "refund"' }] },
];

async function open(path = '/sources', options: Options = {}, permissions = ['*']) {
  const server = flowsServer({ sources: SOURCES, ...options });
  fake = fakeConsole('flows', { server: server.server, permissions, path });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const rowOf = (id: string) => screen.getAllByText(id)[0].closest('tr') as HTMLElement;

describe('sources', () => {
  it('lists each source with kind, mode, flows, last loaded and its state', async () => {
    const s = await open();
    await screen.findByText('Seed flows');
    expect(s.calls.some(c => c.path === '/api/v1/qcli/flows/sources')).toBe(true);
    const files = rowOf('files');
    expect(within(files).getByText('Files')).toBeTruthy();
    expect(within(files).getByText('Code (read-only)')).toBeTruthy();
    expect(within(files).getByText('3')).toBeTruthy();
    expect(within(files).getByText('OK')).toBeTruthy();
    const seed = rowOf('seed');
    expect(within(seed).getByText('Seed (editable copy)')).toBeTruthy();
    expect(within(seed).getByText('Not loaded yet')).toBeTruthy();
  });

  it('highlights a source with an error and shows its message', async () => {
    await open();
    const broken = await screen.findByText('broken');
    expect(broken.getAttribute('data-error')).toBe('true');
    expect(within(rowOf('broken')).getByRole('alert').textContent).toContain('line 3, column 1: unknown key');
    expect(screen.getAllByText('files')[0].getAttribute('data-error')).toBeNull();
  });

  it('lists the faulty items of a source with their messages, and none for a source without faults', async () => {
    await open();
    await screen.findByText('broken');
    const broken = within(rowOf('broken'));
    expect(broken.getByText('Faulty items: 2')).toBeTruthy();
    expect(broken.getByText('flows/a.flow.yaml')).toBeTruthy();
    expect(broken.getByText('line 3, column 1: unknown key')).toBeTruthy();
    expect(broken.getByText('flows/b.flow.yaml')).toBeTruthy();
    expect(broken.getByText('duplicate name "refund"')).toBeTruthy();
    expect(within(rowOf('files')).queryByText(/Faulty items/)).toBeNull();
  });

  it('shows a source with an error and no list of faults (an older server) as before', async () => {
    await open('/sources', { sources: [{ id: 'old', title: 'Old', kind: 'files', mode: 'code', flows: 0, error: 'boom' }] });
    expect((await screen.findByRole('alert')).textContent).toBe('boom');
    expect(screen.queryByText(/Faulty items/)).toBeNull();
  });

  it('ignores faults that are not { item, message } entries instead of showing garbage', async () => {
    await open('/sources', { sources: [{ id: 'odd', title: 'Odd', kind: 'files', mode: 'code', flows: 0, error: 'boom', faults: ['a.flow.yaml: broken'] as unknown as FlowSource['faults'] }] });
    expect((await screen.findByRole('alert')).textContent).toBe('boom');
    expect(screen.queryByText(/Faulty items/)).toBeNull();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it('Reload posts to that source, says so and loads the list again', async () => {
    const s = await open();
    await screen.findByText('Seed flows');
    const before = s.calls.filter(c => c.method === 'GET' && c.path.endsWith('/sources')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Reload: broken' }));
    await waitFor(() => expect(s.calls.some(c => c.method === 'POST' && c.path === '/api/v1/qcli/flows/sources/broken/reload')).toBe(true));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'Reloaded broken', kind: 'success' }));
    await waitFor(() => expect(s.calls.filter(c => c.method === 'GET' && c.path.endsWith('/sources')).length).toBe(before + 1));
  });

  it('a failed reload is an error notice', async () => {
    await open('/sources', { onReload: () => json({ error: 'source_error', message: 'Flows: source broken: unknown key' }, 500) });
    await screen.findByText('Seed flows');
    fireEvent.click(screen.getByRole('button', { name: 'Reload: broken' }));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'Flows: source broken: unknown key', kind: 'error' }));
  });

  it('needs flows:admin, and the list offers it only to admins', async () => {
    await open('/sources', {}, ['flows:read']);
    expect(await screen.findByText(/flows:admin/)).toBeTruthy();
    cleanup(); unmount?.();
    await open('/', {}, ['flows:read']);
    await screen.findByRole('button', { name: 'All runs' });
    expect(screen.queryByRole('button', { name: 'Sources' })).toBeNull();
    cleanup(); unmount?.();
    await open('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Sources' }));
    await waitFor(() => expect(fake.state.path).toBe('/sources'));
  });

  it('says when there are none, and when they cannot be loaded', async () => {
    await open('/sources', { sources: [] });
    expect(await screen.findByText('No definition sources')).toBeTruthy();
    cleanup(); unmount?.();
    const server = flowsServer();
    fake = fakeConsole('flows', { server: (p, i) => (p.endsWith('/sources') ? json({ error: 'x', message: 'boom' }, 500) : server.server(p, i)), permissions: ['*'], path: '/sources' });
    unmount = await mountExtension(module, fake.context);
    expect(await screen.findByText('The sources could not be loaded')).toBeTruthy();
  });
});
