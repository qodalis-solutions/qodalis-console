import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
// @ts-expect-error plain ESM script
import { check, parseIndexHtml, parseLocales, staticImports } from './check-sizes.mjs';

const budgets = {
  entry: { budget: 2000 },
  chunks: [
    { name: 'terminal', pattern: '^assets/useConsoleCli-[^/]+\\.js$', budget: 3000, notStaticImportOfEntry: true },
    { name: 'runtime', pattern: '^assets/provide-[^/]+\\.js$', budget: 3000 },
  ],
  languages: { pattern: '^assets/_virtual_qd-messages-<lang>-[^/]+\\.js$', budget: 3000, sourceLocale: 'en' },
  modules: {
    files: ['extension.css', 'extension.js'],
    forbiddenMarkers: ['ReactCurrentDispatcher', 'EditorView'],
    budgets: { a: 3000 },
  },
};
const locales = ['en', 'de', 'fr'];
const entryCode = 'console.log("entry");';

let root: string;
const put = (file: string, content: string | Buffer) => {
  const full = join(root, file);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
};
/** A healthy tree; tests break one thing each. */
const build = (o: { entry?: string; terminal?: string } = {}) => {
  put('dist/index.html', '<script type="module" crossorigin src="/qd/admin/assets/index-abc.js"></script>');
  put('dist/assets/index-abc.js', o.entry ?? entryCode);
  put('dist/assets/useConsoleCli-abc.js', o.terminal ?? 'export default 1;');
  put('dist/assets/provide-abc.js', 'export default 2;');
  for (const l of ['de', 'fr']) put(`dist/assets/_virtual_qd-messages-${l}-abc.js`, `export default "${l}";`);
  put('modules/a/package.json', '{}');
  put('modules/a/dist/extension.js', 'export default 3;');
  put('modules/a/dist/extension.css', 'a{}');
};
const run = () => check({ distDir: join(root, 'dist'), modulesDir: join(root, 'modules'), budgets, locales }) as { rows: { ok: boolean }[]; errors: string[] };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-sizes-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('check', () => {
  it('passes on a healthy tree', () => {
    build();
    expect(run().errors).toEqual([]);
  });

  it('fails when a file is over its budget and says which, by how much and how to change it', () => {
    build({ entry: randomBytes(4000).toString('hex') });
    const { errors } = run();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/entry assets\/index-abc\.js is \d+ bytes over its budget/);
    expect(errors[0]).toContain('tools/size-budgets.json');
  });

  it('fails when a language chunk is missing', () => {
    build();
    rmSync(join(root, 'dist/assets/_virtual_qd-messages-fr-abc.js'));
    expect(run().errors.join('\n')).toMatch(/language chunk for "fr" is missing/);
  });

  it('fails when a module has no budget', () => {
    build();
    put('modules/b/package.json', '{}');
    put('modules/b/dist/extension.js', 'export default 4;');
    put('modules/b/dist/extension.css', '');
    expect(run().errors.join('\n')).toMatch(/module b has no budget/);
  });

  it('fails when a module bundles a forbidden marker', () => {
    build();
    put('modules/a/dist/extension.js', 'var x = "ReactCurrentDispatcher";');
    expect(run().errors.join('\n')).toMatch(/module a contains "ReactCurrentDispatcher"/);
  });

  it('fails when a module dist holds an extra file', () => {
    build();
    put('modules/a/dist/extension.js.map', '{}');
    expect(run().errors.join('\n')).toMatch(/module a: dist\/ holds unexpected file\(s\) extension\.js\.map/);
  });

  it('fails when the entry statically imports the terminal chunk', () => {
    build({ entry: 'import{a}from"./useConsoleCli-abc.js";console.log(a);' });
    expect(run().errors.join('\n')).toMatch(/imported statically by the entry/);
  });

  it('counts a static import toward the entry and passes when the sum is under budget', () => {
    build({ entry: 'import{a}from"./shared-abc.js";console.log(a);' });
    put('dist/assets/shared-abc.js', 'export const a = 1;');
    expect(run().errors).toEqual([]);
  });

  it('fails when entry plus static imports are over budget and lists the files counted', () => {
    build({ entry: 'import{a}from"./shared-abc.js";console.log(a);' });
    put('dist/assets/shared-abc.js', randomBytes(4000).toString('hex'));
    const { errors } = run();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/over its budget/);
    expect(errors[0]).toContain('Files counted: assets/index-abc.js, assets/shared-abc.js');
  });

  it('does not count a dynamic import()', () => {
    build({ entry: 'import("./useConsoleCli-abc.js").then(console.log);' });
    expect(run().errors).toEqual([]);
  });
});

describe('parsers', () => {
  it('finds the entry script and modulepreload links', () => {
    const html = '<script type="module" src="/qd/admin/assets/index-1.js"></script><link rel="modulepreload" crossorigin href="/qd/admin/assets/x-2.js">';
    expect(parseIndexHtml(html)).toEqual({ entry: 'assets/index-1.js', preloads: ['assets/x-2.js'] });
  });
  it('finds static imports only', () => {
    const code = 'import{a as b}from"./a.js";import"./b.js";export{c}from"./c.js";const d=()=>import("./d.js");import x from"https://x/y.js";';
    expect(staticImports(code).sort()).toEqual(['./a.js', './b.js', './c.js']);
  });
  it('reads the locale codes', () => {
    expect(parseLocales("{ code: 'en', name: 'English' },\n{ code: 'de', name: 'Deutsch' }")).toEqual(['en', 'de']);
  });
});
