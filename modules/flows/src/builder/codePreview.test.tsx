// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { PlainSchemaCodeEditor, fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import { defineExtension } from '@qodalis/console-kit';
import { flowsServer, sampleDefinition, yamlOf } from '../test/fixtures';
import CodePreview from './CodePreview';

vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), SchemaCodeEditor: PlainSchemaCodeEditor }));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.restoreAllMocks();
});

const definition = sampleDefinition();
async function mount(server = flowsServer().server, props: Partial<Parameters<typeof CodePreview>[0]> = {}) {
  const fake = fakeConsole('flows', { server, permissions: ['*'] });
  unmount = await mountExtension(defineExtension(() => <CodePreview name="big-orders" title="Big orders" definition={definition} {...props} />), fake.context);
  return fake;
}

describe('CodePreview', () => {
  it('asks the server for the YAML of the definition and shows it read-only', async () => {
    const s = flowsServer();
    await mount(s.server);
    const area = (await screen.findByLabelText('Flow as YAML')) as HTMLTextAreaElement;
    expect(area.value).toBe(yamlOf('big-orders', 'Big orders', definition));
    expect(area.readOnly).toBe(true);
    expect(area.dataset.language).toBe('yaml');
    const call = s.calls.find(c => c.path.endsWith('/yaml'))!;
    expect(call).toMatchObject({ method: 'POST', body: { name: 'big-orders', title: 'Big orders', definition: { schema: 1 } } });
  });

  it('leaves out an empty title and description, and shows a given label', async () => {
    const s = flowsServer();
    await mount(s.server, { title: undefined, label: 'Version 2' });
    await screen.findByLabelText('Version 2');
    expect(s.calls.find(c => c.path.endsWith('/yaml'))!.body).not.toHaveProperty('title');
    expect(s.calls.find(c => c.path.endsWith('/yaml'))!.body).not.toHaveProperty('description');
  });

  it('copies the text to the clipboard', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    const fake = await mount();
    await screen.findByLabelText('Flow as YAML');
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(yamlOf('big-orders', 'Big orders', definition)));
    expect(fake.state.notices).toContainEqual({ message: 'Copied to the clipboard', kind: 'success' });
  });

  it('says when copying is not possible', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });
    const fake = await mount();
    await screen.findByLabelText('Flow as YAML');
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(fake.state.notices).toContainEqual({ message: 'Could not copy', kind: 'error' }));
  });

  it('asks again when the definition changes', async () => {
    const s = flowsServer();
    const next = { ...definition, nodes: definition.nodes.slice(0, 2) };
    const fake = fakeConsole('flows', { server: s.server, permissions: ['*'] });
    let set: (d: typeof definition) => void = () => {};
    const Host = () => {
      const [d, setD] = useState(definition);
      set = setD;
      return <CodePreview name="big-orders" definition={d} />;
    };
    unmount = await mountExtension(defineExtension(Host), fake.context);
    await screen.findByLabelText('Flow as YAML');
    await waitFor(() => expect(s.calls.filter(c => c.path.endsWith('/yaml'))).toHaveLength(1));
    set(next);
    await waitFor(() => expect(s.calls.filter(c => c.path.endsWith('/yaml'))).toHaveLength(2));
  });

  it('shows a failed request with Retry', async () => {
    let fail = true;
    const inner = flowsServer().server;
    await mount((p, i) => (fail ? json({ error: 'boom', message: 'No writer' }, 500) : inner(p, i)));
    expect(await screen.findByText('The YAML could not be produced')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(((await screen.findByLabelText('Flow as YAML')) as HTMLTextAreaElement).value).toContain('name: big-orders');
  });
});
