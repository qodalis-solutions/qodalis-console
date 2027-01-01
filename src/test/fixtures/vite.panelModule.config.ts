import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * Builds panelModule.tsx the way a module was built before the shared runtime (Console API 1): its own React, React DOM and
 * kit bundled in (no `qodalisConsoleRuntime` plugin). Such modules keep loading in the Console; the test passes the output
 * folder in QD_TEST_OUT.
 */
const root = fileURLToPath(new URL('../../../modules/ai', import.meta.url));
export default defineConfig({
  root,
  plugins: [react()],
  css: { postcss: {} },
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), __QD_EXTENSION_IDS__: JSON.stringify(['ai']), __QD_HOSTED_EDITOR__: 'true' },
  resolve: { alias: { '@qodalis/console-kit': fileURLToPath(new URL('../../../kit/src/index.ts', import.meta.url)) } },
  build: {
    outDir: process.env.QD_TEST_OUT,
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./panelModule.tsx', import.meta.url)),
      preserveEntrySignatures: 'exports-only',
      output: { format: 'es', entryFileNames: 'extension.js', inlineDynamicImports: true },
    },
  },
});
