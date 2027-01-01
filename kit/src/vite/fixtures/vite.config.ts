import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { qodalisConsoleRuntime } from '../index';

/** The build of the fixture module, as a module's own config has it (used by src/runtime/runtime.test.tsx). */
export default defineConfig({
  root: fileURLToPath(new URL('../../../..', import.meta.url)),
  plugins: [react(), qodalisConsoleRuntime({ ids: ['fixture'] })],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: { minify: false, lib: { entry: fileURLToPath(new URL('./module.tsx', import.meta.url)), formats: ['es'], fileName: () => 'extension.js' } },
});
