import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Outside this repo: import { qodalisConsoleRuntime } from '@qodalis/console-kit/vite';
import { qodalisConsoleRuntime } from '../src/vite/index.ts';

/**
 * An extension's build for the Console's shared runtime: one ES module holding only the extension's own code (React and
 * the kit come from the Console) plus its stylesheet. Outside this repo, import the plugin from
 * `@qodalis/console-kit/vite`.
 */
export default defineConfig({
  plugins: [
    react(),
    // The id in tailwind.config.js (`extensionScope('example')`): the kit puts it in `data-qd-ext` at run time
    qodalisConsoleRuntime({ ids: ['example'] }),
  ],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: { entry: 'src/index.tsx', formats: ['es'], fileName: () => 'extension.js', cssFileName: 'extension' },
    outDir: 'dist',
    emptyOutDir: true,
  },
});
