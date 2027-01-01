// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanup, screen } from '@testing-library/react';
import { consoleRuntime, type ConsoleExtension } from '@qodalis/console-kit';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import { provideRuntime } from './provide';
import { ensureRuntime } from './loadRuntime';

const CONFIG = join(process.cwd(), 'kit/src/vite/fixtures/vite.config.ts');
let dir: string;
let code: string;

/** The fixture module built as a module is (one file, the runtime plugin), by the Vite command line. */
function buildFixture(out: string): string {
  // esbuild cannot run inside jsdom, so the build is its own process
  execFileSync(process.execPath, [join(process.cwd(), 'node_modules/vite/bin/vite.js'), 'build', '-c', CONFIG, '--outDir', out, '--logLevel', 'silent'], { cwd: process.cwd(), stdio: 'pipe', env: { ...process.env, NODE_ENV: 'production' } });
  return readFileSync(join(out, 'extension.js'), 'utf8');
}

beforeAll(() => {
  // inside the project: Vite's module loader only takes files it may serve
  mkdirSync(join(process.cwd(), 'node_modules/.cache'), { recursive: true });
  dir = mkdtempSync(join(process.cwd(), 'node_modules/.cache/qd-runtime-'));
  code = buildFixture(join(dir, 'out'));
}, 60_000);

afterAll(() => {
  cleanup();
  rmSync(dir, { recursive: true, force: true });
});

describe('a module built for the runtime', () => {
  it('holds only its own code: no React, no React DOM, no kit, no CodeMirror', () => {
    expect(code).not.toContain('__SECRET_INTERNALS');
    expect(code).not.toContain('cm-editor');
    expect(code).not.toContain('scheduler');
    expect(code).toContain('qodalis.console.runtime');
    expect(code.length).toBeLessThan(20_000);
  });

  it('says the Console is too old when there is no runtime', async () => {
    expect(consoleRuntime()).toBeUndefined();
    const file = join(dir, 'early.mjs');
    writeFileSync(file, code);
    await expect(import(/* @vite-ignore */ `${pathToFileURL(file).href}`)).rejects.toThrow('This page needs Qodalis Console 3.7.0 or newer.');
  });

  it('runs on the Console\'s React and kit once the shell provided them, in its own style scope', async () => {
    await ensureRuntime();
    expect(consoleRuntime()?.api).toBe(2);
    // providing again (another caller) changes nothing
    provideRuntime();
    const file = join(dir, 'late.mjs');
    writeFileSync(file, code);
    const extension = ((await import(/* @vite-ignore */ `${pathToFileURL(file).href}`)) as { default: ConsoleExtension }).default;
    const { context } = fakeConsole('other-id', { server: () => new Response('{}') });
    const unmount = await mountExtension(extension, context);
    expect(screen.getByText(/^Hello /)).toBeTruthy();
    // the module's id (from its build), not the id the host registered it under
    const scope = screen.getByRole('dialog').closest('.qd-extension');
    expect(scope?.getAttribute('data-qd-ext')).toBe('fixture');
    expect(scope?.parentElement).toBe(document.body);
    unmount();
  });
});
