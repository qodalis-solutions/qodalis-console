import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { moduleExtensionIds } from './tailwind.module.js';

/**
 * The build of a Console module (modules/<name>): one ES module, `dist/extension.js` (React, the kit and every lazy
 * import bundled in), and its stylesheet `dist/extension.css`, served by a server plugin and loaded by the Console as
 * an extension. Exactly these two files: the marketplace records and the servers install only them, so a lazy chunk
 * next to them would be missing on a server that installed the module from the marketplace. In this repo the kit
 * comes from its sources.
 *
 * An app build rather than library mode: library mode leaves ES output unminified (it is meant for bundlers), while
 * this file goes to the browser as is. The entry keeps its exports (the extension).
 */
export function moduleConfig(extra: UserConfig = {}, dir = process.cwd()) {
  return defineConfig({
    plugins: [react(), moduleBanner(dir)],
    define: { 'process.env.NODE_ENV': JSON.stringify('production'), ...moduleDefine(dir) },
    resolve: {
      alias: { '@qodalis/console-kit': fileURLToPath(new URL('../kit/src/index.ts', import.meta.url)) },
    },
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
 * The ids this module's CSS is scoped to (`__QD_EXTENSION_IDS__`), from the same package.json and the same rule as its
 * Tailwind config (`moduleExtensionIds`), so the kit puts exactly those in `data-qd-ext` at run time.
 */
export function moduleDefine(dir = process.cwd()): Record<string, string> {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  // `__QD_HOSTED_EDITOR__`: the kit's code editor comes from the Console shell (see kit/src/components/code/host.ts), so
  // CodeMirror is not bundled into the module
  return { __QD_EXTENSION_IDS__: JSON.stringify(moduleExtensionIds(pkg)), __QD_HOSTED_EDITOR__: 'true' };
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
