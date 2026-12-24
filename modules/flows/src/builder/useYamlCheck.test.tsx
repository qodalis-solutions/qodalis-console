// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { defineExtension } from '@qodalis/console-kit';
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import { flowsServer, type Options } from '../test/fixtures';
import { CHECK_DELAY_MS, MAX_YAML_BYTES, problemText, useYamlCheck, withDefaults } from './useYamlCheck';

function Probe({ initial, enabled, defaults }: { initial: string; enabled?: boolean; defaults?: { name: string; title?: string } }) {
  const [text, setText] = useState(initial);
  const r = useYamlCheck(text, { enabled, defaults });
  return (
    <div>
      <textarea aria-label="text" value={text} onChange={e => setText(e.target.value)} />
      <output data-testid="out">{JSON.stringify({ checking: r.checking, errors: r.errors, flows: r.result?.flows.map(f => `${f.name}@${f.line}`), failure: r.failure })}</output>
    </div>
  );
}

let unmount: (() => void) | undefined;
async function mount(initial: string, options: Options = {}, props: { enabled?: boolean; defaults?: { name: string; title?: string } } = {}) {
  const server = flowsServer(options);
  const fake = fakeConsole('flows', { server: server.server, permissions: ['*'] });
  unmount = await mountExtension(defineExtension(() => <Probe initial={initial} {...props} />), fake.context);
  return server;
}
const out = () => JSON.parse(screen.getByTestId('out').textContent ?? '{}');
const checks = (s: Awaited<ReturnType<typeof mount>>) => s.calls.filter(c => c.path.endsWith('/yaml/check'));
const type = (value: string) => fireEvent.change(screen.getByLabelText('text'), { target: { value } });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  unmount?.();
  unmount = undefined;
  cleanup();
  vi.useRealTimers();
});

describe('useYamlCheck', () => {
  it('checks the first text at once and later edits 400 ms after the last keystroke, in one request', async () => {
    const s = await mount('name: a\n');
    await wait(1);
    expect(checks(s)).toHaveLength(1);
    expect(out().checking).toBe(false);
    type('name: a\nx');
    await wait(200);
    type('name: a\nxy');
    await wait(CHECK_DELAY_MS - 150);
    expect(checks(s)).toHaveLength(1);
    expect(out().checking).toBe(true);
    await wait(150);
    expect(checks(s)).toHaveLength(2);
    expect(checks(s)[1].body).toEqual({ yaml: 'name: a\nxy' });
    expect(out().checking).toBe(false);
    expect(out().flows).toEqual(['a@1']);
  });

  it('maps errors to the editor’s line, column and a message translated by code, the server’s text for an unknown code', async () => {
    await mount('name: a\nBAD\n', { onCheck: () => json({ flows: [], errors: [{ line: 2, column: 3, code: 'yaml_syntax', message: 'did not find expected key' }, { line: 4, column: 1, code: 'missing_field', field: 'trigger', message: 'x' }, { line: 5, column: 2, code: 'brand_new', message: 'A new kind of problem' }, { line: 6, column: 1, code: 'unknown_type', field: 'type', message: 'no step type "x.y"' }] }) });
    await wait(1);
    expect(out().errors).toEqual([
      { line: 2, column: 3, code: 'yaml_syntax', message: 'The YAML is not well formed' },
      { line: 4, column: 1, code: 'missing_field', field: 'trigger', message: 'A required value is missing: trigger' },
      { line: 5, column: 2, code: 'brand_new', message: 'A new kind of problem' },
      { line: 6, column: 1, code: 'unknown_type', field: 'type', message: 'Unknown step type: no step type "x.y"' },
    ]);
  });

  it('a newer request cancels the older one and a stale answer is ignored', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    let release: (r: Response) => void = () => {};
    const s = await mount('name: a\n', {
      onCheck: (yaml, signal) => {
        if (!yaml.includes('SLOW')) return undefined;
        signals.push(signal);
        return new Promise<Response>(resolve => { release = resolve; });
      },
    });
    await wait(1);
    type('name: a\nSLOW BAD');
    await wait(CHECK_DELAY_MS);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    expect(out().checking).toBe(true);
    type('name: b\n');
    await wait(CHECK_DELAY_MS);
    expect(signals[0]?.aborted).toBe(true);
    expect(out().flows).toEqual(['b@1']);
    // the older answer arrives late: nothing changes
    await act(async () => release(json({ flows: [], errors: [{ line: 1, column: 1, code: 'yaml_syntax', message: 'late' }] })));
    await wait(1);
    expect(out().errors).toEqual([]);
    expect(out().flows).toEqual(['b@1']);
    expect(checks(s)).toHaveLength(3);
  });

  it('sends nothing for blank text or while disabled, and reports no problems', async () => {
    const s = await mount('   \n', {}, {});
    await wait(CHECK_DELAY_MS * 2);
    expect(checks(s)).toHaveLength(0);
    expect(out()).toMatchObject({ checking: false, errors: [], failure: null });
    cleanup(); unmount?.();
    const s2 = await mount('name: a\n', {}, { enabled: false });
    await wait(CHECK_DELAY_MS * 2);
    expect(checks(s2)).toHaveLength(0);
    expect(out().checking).toBe(false);
  });

  it('refuses a text over 256 KB without sending it', async () => {
    const s = await mount('name: a\n');
    await wait(1);
    type(`name: a\n# ${'x'.repeat(MAX_YAML_BYTES)}`);
    await wait(CHECK_DELAY_MS);
    expect(checks(s)).toHaveLength(1);
    expect(out().errors).toEqual([{ line: 1, column: 1, code: 'too_large', message: 'The text is over 256 KB' }]);
    expect(out().flows).toBeUndefined();
  });

  it('puts the flow’s own name and title in front of a text without them, and moves the lines back', async () => {
    // The reader sees four lines (two of them the head) and finds the problem on line 4: the text's own line is 2
    const s = await mount('command: x\nBAD\n', { onCheck: () => json({ flows: [], errors: [{ line: 4, column: 1, code: 'yaml_syntax', message: 'x' }] }) }, { defaults: { name: 'big-orders', title: 'Big orders' } });
    await wait(1);
    expect(checks(s)[0].body).toEqual({ yaml: 'name: "big-orders"\ntitle: "Big orders"\ncommand: x\nBAD\n' });
    expect(out().errors).toEqual([{ line: 2, column: 1, code: 'yaml_syntax', message: 'The YAML is not well formed' }]);
  });

  it('shows a failed check (an HTTP error) as a failure, not as problems of the text', async () => {
    await mount('name: a\n', { onCheck: () => json({ error: 'boom', message: 'The reader is down' }, 500) });
    await wait(1);
    expect(out().failure).toBe('The reader is down');
    expect(out().errors).toEqual([]);
  });
});

describe('withDefaults', () => {
  it('adds only what is missing, and not to a text of several documents', () => {
    const d = { name: 'f', title: 'F' };
    expect(withDefaults('steps: []\n', d)).toEqual({ text: 'name: "f"\ntitle: "F"\nsteps: []\n', offset: 2 });
    expect(withDefaults('name: x\nsteps: []\n', d)).toEqual({ text: 'title: "F"\nname: x\nsteps: []\n', offset: 1 });
    expect(withDefaults('name: x\ntitle: y\n', d)).toEqual({ text: 'name: x\ntitle: y\n', offset: 0 });
    expect(withDefaults('a: 1\n---\nb: 2\n', d).offset).toBe(0);
    expect(withDefaults('a: 1\n', undefined).offset).toBe(0);
  });
});

describe('problemText', () => {
  it('uses the module’s sentence by code, and the server’s message otherwise', () => {
    const t = ((key: string) => key) as never;
    expect(problemText({ code: 'nope', message: 'M' }, t)).toBe('M');
    expect(problemText({ code: 'nope', message: '' }, t)).toBe('nope');
    expect(problemText({ code: 'yaml_syntax', message: 'M' }, t)).toBe('flows.yaml.error.yaml_syntax');
  });
});
