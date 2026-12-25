// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { fakeConsole, mountExtension, type FakeSocket } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';

// xterm needs a canvas and layout that jsdom does not have: a stand-in that records what the page writes and types
const terminals: Array<{ written: string[]; typed: (data: string) => void; disposed: boolean }> = [];
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 100;
    rows = 30;
    written: string[] = [];
    disposed = false;
    private dataHandlers: Array<(d: string) => void> = [];
    constructor(public options: unknown) {
      terminals.push(this);
    }
    typed(data: string) {
      this.dataHandlers.forEach(h => h(data));
    }
    loadAddon() {}
    open() {}
    focus() {}
    write(text: string) {
      this.written.push(text);
    }
    onData(handler: (d: string) => void) {
      this.dataHandlers.push(handler);
      return { dispose() {} };
    }
    onResize() {
      return { dispose() {} };
    }
    dispose() {
      this.disposed = true;
    }
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

import extension from './index';
import { WEB, dockerServer } from './test/fixtures';

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;

async function openTerminal(permissions = ['docker:read', 'docker:exec'], options: Parameters<typeof fakeConsole>[1] extends infer O ? Partial<O> : never = {}) {
  const docker = dockerServer();
  const fake = fakeConsole('docker', { server: docker.server, permissions, path: '/?tab=containers', ...options } as never);
  unmount = await mountExtension(module, fake.context);
  fireEvent.click(await screen.findByRole('button', { name: 'web' }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
  return fake;
}
const socketOf = async (fake: ReturnType<typeof fakeConsole>): Promise<FakeSocket> => {
  await waitFor(() => expect(fake.state.sockets).toHaveLength(1));
  return fake.state.sockets[0] as unknown as FakeSocket;
};

beforeEach(() => {
  terminals.length = 0;
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
});

describe('Terminal tab', () => {
  it('opens the exec socket for the container, sends input and resizes, shows the output', async () => {
    const fake = await openTerminal();
    const socket = await socketOf(fake);
    expect(socket.path).toBe('/ws/v1/qcli/docker/exec');
    expect(socket.params).toEqual({ container: WEB.id, cols: 100, rows: 30, host: undefined });
    expect(socket.url).toBe(`/ws/v1/qcli/docker/exec?container=${WEB.id}&cols=100&rows=30`);
    expect(screen.getByRole('status').textContent).toBe('Connecting…');
    socket.open();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Connected'));
    expect(socket.messages()).toEqual([{ type: 'resize', cols: 100, rows: 30 }]);

    act(() => terminals[0].typed('ls\r'));
    expect(socket.messages().at(-1)).toEqual({ type: 'stdin', data: 'ls\r' });
    socket.receive({ type: 'ready', shell: 'sh', os: 'linux' });
    socket.receive({ type: 'stdout', data: 'bin  etc\r\n' });
    socket.receive({ type: 'stderr', data: 'oops\r\n' });
    expect(terminals[0].written).toEqual(['bin  etc\r\n', 'oops\r\n']);
  });

  it('says the session ended after the shell exits, and reconnects with a new socket', async () => {
    const fake = await openTerminal();
    const socket = await socketOf(fake);
    socket.open();
    socket.receive({ type: 'exit', code: 0 });
    expect(terminals[0].written.join('')).toContain('The shell exited with code 0');
    socket.drop(1000);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('The session ended.'));
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => expect(fake.state.sockets).toHaveLength(2));
    expect(terminals[0].disposed).toBe(true);
  });

  it('explains a refused upgrade (closed without ever opening) and a failed ticket', async () => {
    const fake = await openTerminal();
    (await socketOf(fake)).drop(1006);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('refused the connection'));
    cleanup();
    unmount?.();

    const failing = await openTerminal(['docker:read', 'docker:exec'], { socketError: new Error('session expired') });
    expect(failing.state.sockets).toHaveLength(0);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('session expired'));
  });

  it('shows the server’s error message when it accepts the socket, sends an error and closes', async () => {
    const fake = await openTerminal();
    const socket = await socketOf(fake);
    socket.open();
    socket.receive({ type: 'error', message: 'container web is protected' });
    socket.drop(1000);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('container web is protected'));
    expect(terminals[0].written.join('')).toContain('container web is protected');
  });

  it('closes the socket and the terminal when the view is left', async () => {
    const fake = await openTerminal();
    const socket = await socketOf(fake);
    socket.open();
    fireEvent.click(screen.getByRole('tab', { name: 'Logs' }));
    await waitFor(() => expect(socket.closeCode).toBe(1000));
    expect(terminals[0].disposed).toBe(true);
  });

  it('is not offered without docker:exec, in read-only mode or on a protected container', async () => {
    const docker = dockerServer();
    const noExec = fakeConsole('docker', { server: docker.server, permissions: ['docker:read', 'docker:manage'], path: '/?tab=containers' });
    unmount = await mountExtension(module, noExec.context);
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Summary' });
    expect(screen.queryByRole('tab', { name: 'Terminal' })).toBeNull();
    unmount();
    cleanup();

    const readOnly = dockerServer({ readOnly: true });
    const ro = fakeConsole('docker', { server: readOnly.server, permissions: ['docker:read', 'docker:exec'], path: '/?tab=containers' });
    unmount = await mountExtension(module, ro.context);
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Summary' });
    expect(screen.queryByRole('tab', { name: 'Terminal' })).toBeNull();
    unmount();
    cleanup();

    const prot = dockerServer({ containers: [{ ...WEB, protected: true }] });
    const p = fakeConsole('docker', { server: prot.server, permissions: ['docker:read', 'docker:exec'], path: '/?tab=containers' });
    unmount = await mountExtension(module, p.context);
    fireEvent.click(await screen.findByRole('button', { name: 'web' }));
    await screen.findByRole('tab', { name: 'Summary' });
    expect(screen.queryByRole('tab', { name: 'Terminal' })).toBeNull();
  });
});
