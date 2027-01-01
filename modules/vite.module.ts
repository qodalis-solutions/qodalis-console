import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { moduleExtensionIds } from './tailwind.module.js';
// In this repo the plugin comes from the kit's sources; a module outside it imports '@qodalis/console-kit/vite'
import { qodalisConsoleRuntime } from '../kit/src/vite/index.ts';

/**
 * The build of a Console module (modules/<name>): one ES module, `dist/extension.js` (the module's own code, its own
 * libraries and every lazy import bundled in), and its stylesheet `dist/extension.css`, served by a server plugin and
 * loaded by the Console as an extension. Exactly these two files: the marketplace records and the servers install
 * only them, so a lazy chunk next to them would be missing on a server that installed the module from the marketplace.
 *
 * React, React DOM and the kit are not in it: the module is built for the Console's shared runtime (Console API 2,
 * `qodalisConsoleRuntime` of `@qodalis/console-kit/vite`), which gives them once to every module, and the Console
 * provides them when it loads the module (it needs a Console of the kit's version or newer, and says so when it is
 * older). CodeMirror stays out the same way: the kit's code editor is the Console's.
 *
 * An app build rather than library mode: library mode leaves ES output unminified (it is meant for bundlers), while
 * this file goes to the browser as is. The entry keeps its exports (the extension).
 */
export function moduleConfig(extra: UserConfig = {}, dir = process.cwd()) {
  return defineConfig({
    plugins: [react(), qodalisConsoleRuntime({ ids: moduleIds(dir), root: dir }), moduleBanner(dir)],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: 'src/index.tsx',
        preserveEntrySignatures: 'exports-only',
        output: {
          format: 'es',
          entryFileNames: 'extension.js',
          inlineDynamicImports: true,
          assetFileNames: asset => (asset.names?.some(n => n.endsWith('.css')) ? 'extension.css' : '[name]-[hash][extname]'),
        },
      },
    },
    ...extra,
  });
}

/**
 * The ids this module's CSS is scoped to, from the same package.json and the same rule as its Tailwind config
 * (`moduleExtensionIds`), so the kit puts exactly those in `data-qd-ext` at run time (`defineExtension` gets them from
 * the runtime plugin).
 */
export function moduleIds(dir = process.cwd()): string[] {
  return moduleExtensionIds(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')));
}

/**
 * `/*! <package> <version> *\/` as the first line of `extension.js`, from the module's package.json: the servers read
 * it to show a module embedded in a plugin (added in code) with its package and version on the Marketplace tab.
 * Prepended after minification, so it is always the first line.
 */
export function moduleBanner(dir = process.cwd()): Plugin {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string };
  return {
    name: 'qd-module-banner',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const entry = bundle['extension.js'];
      if (entry?.type === 'chunk') entry.code = `/*! ${pkg.name} ${pkg.version} */\n${entry.code}`;
    },
  };
}
