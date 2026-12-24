// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PlainSchemaCodeEditor, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import type { ConsoleExtension } from '@qodalis/console-kit';
import extension from './index';
import { FLOWS, flow, flowsServer, type Options } from './test/fixtures';
import { MAX_YAML_BYTES } from './builder/useYamlCheck';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), SchemaCodeEditor: PlainSchemaCodeEditor }));

const module = extension as ConsoleExtension;
let unmount: (() => void) | undefined;
let fake: ReturnType<typeof fakeConsole>;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
});

async function open(options: Options = {}, permissions = ['*']) {
  const server = flowsServer(options);
  fake = fakeConsole('flows', { server: server.server, permissions, path: '/import' });
  unmount = await mountExtension(module, fake.context);
  return server;
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const editor = async () => (await screen.findByLabelText('Flows (YAML or JSON)')) as HTMLTextAreaElement;
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const calls = (s: Awaited<ReturnType<typeof open>>, method: string, suffix: string) => s.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const summary = () => screen.queryByRole('region', { name: 'Flows in the text' });
const rowOf = (name: string) => within(summary()!).getAllByText(name)[0].closest('tr')!;
const paste = async (text: string) => {
  const el = await editor();
  fireEvent.change(el, { target: { value: text } });
  await wait(450);
  return el;
};
const file = (content: string, name = 'flows.yaml', size?: number) => {
  const f = new File([content], name, { type: 'text/yaml' });
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size });
  return f;
};
const choose = (f: File) => fireEvent.change(screen.getByTestId('import-file'), { target: { files: [f] } });

describe('the import page', () => {
  it('opens at /import with an editor, Choose file and Import disabled', async () => {
    await open();
    expect((await editor()).value).toBe('');
    expect(screen.getByText('Import flows')).toBeTruthy();
    expect(button('Choose file')).toBeTruthy();
    expect(button('Import').disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Nothing to import yet');
    expect(summary()).toBeNull();
    expect(screen.queryByLabelText(/Overwrite existing/)).toBeNull();
  });

  it('needs flows:edit', async () => {
    await open({}, ['flows:read']);
    expect(await screen.findByText(/flows:edit/)).toBeTruthy();
    expect(screen.queryByLabelText('Flows (YAML or JSON)')).toBeNull();
  });

  it('checks pasted text live and lists the flows it holds: new ones', async () => {
    const s = await open();
    await paste('name: fresh-one\ntitle: A fresh one\n---\nname: fresh-two\n');
    expect(calls(s, 'POST', '/yaml/check').length).toBeGreaterThan(0);
    expect(within(rowOf('fresh-one')).getByText('A fresh one')).toBeTruthy();
    expect(within(rowOf('fresh-one')).getByText('New')).toBeTruthy();
    expect(within(rowOf('fresh-two')).getByText('New')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('No problems');
    expect(button('Import').disabled).toBe(false);
    // existence is looked up by exact name with the list
    expect(calls(s, 'GET', '/flows' ).some(c => c.path.includes('q=fresh-one'))).toBe(true);
  });

  it('reads a file (.yaml, .yml, .json) as text into the editor', async () => {
    await open();
    await editor();
    choose(file('name: from-file-upload\n'));
    await waitFor(async () => expect((await editor()).value).toBe('name: from-file-upload\n'));
    await wait(450);
    expect(await screen.findAllByText('from-file-upload')).toHaveLength(2);
    expect(screen.getByTestId('import-file').getAttribute('accept')).toBe('.yaml,.yml,.json');
  });

  it('refuses a file over 256 KB with the message of too_large, without reading it', async () => {
    await open();
    await editor();
    choose(file('x', 'big.yaml', MAX_YAML_BYTES + 1));
    expect((await screen.findByRole('alert')).textContent).toBe('The text is over 256 KB');
    expect((await editor()).value).toBe('');
  });

  it('shows problems of the text in the editor and the list, and keeps Import off', async () => {
    await open();
    const el = await paste('name: a\nBAD\n');
    expect(JSON.parse(el.dataset.errors!)).toEqual([{ line: 2, column: 3, code: 'yaml_syntax', message: 'The YAML is not well formed' }]);
    expect(screen.getByRole('list', { name: 'Problems' })).toBeTruthy();
    expect(button('Import').disabled).toBe(true);
    expect(summary()).toBeNull();
    fireEvent.click(within(screen.getByRole('list', { name: 'Problems' })).getByRole('button'));
    expect(el.dataset.reveal).toBe('2:3:1');
  });

  it('marks a flow that exists as replaced only with Overwrite, and keeps Import off without it', async () => {
    await open();
    await paste('name: big-orders\ntitle: New title\n');
    expect(within(rowOf('big-orders')).getByText('Already exists')).toBeTruthy();
    expect(button('Import').disabled).toBe(true);
    const box = screen.getByLabelText(/Overwrite existing flows/) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(within(rowOf('big-orders')).getByText('Replaces “big-orders”')).toBeTruthy();
    expect(button('Import').disabled).toBe(false);
  });

  it('a code flow of that name cannot be replaced, even with Overwrite', async () => {
    await open();
    await paste('name: from-file\n');
    expect(within(rowOf('from-file')).getByText('Comes from a source: cannot be replaced')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Overwrite existing flows/));
    expect(within(rowOf('from-file')).getByText('Comes from a source: cannot be replaced')).toBeTruthy();
    expect(button('Import').disabled).toBe(true);
  });

  it('shows the Overwrite checkbox only when one of the flows exists', async () => {
    await open();
    await paste('name: brand-new\n');
    expect(screen.queryByLabelText(/Overwrite existing flows/)).toBeNull();
    await paste('name: brand-new\n---\nname: nightly-report\n');
    expect(screen.getByLabelText(/Overwrite existing flows/)).toBeTruthy();
  });

  it('imports new flows: sends the text, notifies and opens the flow when there is exactly one', async () => {
    const s = await open();
    await paste('name: only-one\n');
    fireEvent.click(button('Import'));
    await waitFor(() => expect(calls(s, 'POST', '/import')).toHaveLength(1));
    expect(calls(s, 'POST', '/import')[0].body).toEqual({ yaml: 'name: only-one\n' });
    await waitFor(() => expect(fake.state.path).toBe('/id-only-one'));
    expect(fake.state.notices).toContainEqual({ message: 'Imported 1 flows', kind: 'success' });
  });

  it('imports several and goes to the list; sends overwrite when ticked', async () => {
    const s = await open();
    await paste('name: one\n---\nname: big-orders\n');
    fireEvent.click(screen.getByLabelText(/Overwrite existing flows/));
    fireEvent.click(button('Import'));
    await waitFor(() => expect(calls(s, 'POST', '/import')).toHaveLength(1));
    expect(calls(s, 'POST', '/import')[0].body).toEqual({ yaml: 'name: one\n---\nname: big-orders\n', overwrite: true });
    await waitFor(() => expect(fake.state.path).toBe('/'));
    expect(fake.state.notices).toContainEqual({ message: 'Imported 2 flows', kind: 'success' });
  });

  it('shows 400 invalid_yaml with the errors in the editor', async () => {
    await open({ onCheck: () => undefined, onImport: () => json({ error: 'invalid_yaml', message: 'The text has errors', errors: [{ line: 3, column: 2, code: 'unknown_key', field: 'foo', message: 'unknown key foo' }] }, 400) });
    const el = await paste('name: late-error\n');
    fireEvent.click(button('Import'));
    expect((await screen.findByRole('alert')).textContent).toBe('The text has problems, shown in the editor');
    expect(JSON.parse(el.dataset.errors!)).toEqual([{ line: 3, column: 2, code: 'unknown_key', field: 'foo', message: 'Unknown key: unknown key foo' }]);
    expect(fake.state.path).toBe('/import');
  });

  it('shows 409 name_taken naming the flow', async () => {
    await open({ onImport: () => json({ error: 'name_taken', message: 'exists', name: 'big-orders' }, 409) });
    await paste('name: sneaky\n');
    fireEvent.click(button('Import'));
    expect((await screen.findByRole('alert')).textContent).toBe('A flow named “big-orders” already exists');
    expect(fake.state.path).toBe('/import');
  });

  it('shows 409 code_flow naming the flow', async () => {
    await open({ onImport: () => json({ error: 'code_flow', message: 'x', name: 'from-file' }, 409) });
    await paste('name: sneaky\n');
    fireEvent.click(button('Import'));
    expect((await screen.findByRole('alert')).textContent).toBe('“from-file” comes from a source and cannot be replaced');
  });

  it('shows any other error as its message', async () => {
    await open({ onImport: () => json({ error: 'boom', message: 'The store is down' }, 500) });
    await paste('name: sneaky\n');
    fireEvent.click(button('Import'));
    expect((await screen.findByRole('alert')).textContent).toBe('The store is down');
  });

  it('keeps Import off while checking, and while the lookup of existing flows is not back', async () => {
    let release: (r: Response) => void = () => {};
    const inner = flowsServer({ flows: FLOWS });
    fake = fakeConsole('flows', {
      server: (p, i) => (p.startsWith('/api/v1/qcli/flows?') && p.includes('q=slow') ? new Promise<Response>(r => { release = r; }) : inner.server(p, i)),
      permissions: ['*'],
      path: '/import',
    });
    unmount = await mountExtension(module, fake.context);
    await paste('name: warm-up\n');
    fireEvent.change(await editor(), { target: { value: 'name: slow\n' } });
    await wait(100);
    expect(button('Import').disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Checking…');
    await wait(400);
    expect(button('Import').disabled).toBe(true);
    await act(async () => release(json({ items: [], total: 0 })));
    await wait(1);
    expect(button('Import').disabled).toBe(false);
  });

  it('Cancel goes back to the list', async () => {
    await open();
    await editor();
    fireEvent.click(button('Cancel'));
    await waitFor(() => expect(fake.state.path).toBe('/'));
  });

  it('is reachable from the list’s Import button', async () => {
    fake = fakeConsole('flows', { server: flowsServer({ flows: [flow('a')] }).server, permissions: ['*'], path: '/' });
    unmount = await mountExtension(module, fake.context);
    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() => expect(fake.state.path).toBe('/import'));
    expect(await editor()).toBeTruthy();
  });
});
