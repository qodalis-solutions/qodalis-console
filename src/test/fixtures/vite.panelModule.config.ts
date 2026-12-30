import { fileURLToPath } from 'node:url';
import { moduleConfig } from '../../../modules/vite.module';

/** Builds panelModule.tsx like a Console module (modules/vite.module.ts); the test passes the output folder in QD_TEST_OUT. */
const root = fileURLToPath(new URL('../../../modules/ai', import.meta.url));
export default moduleConfig(
  {
    root,
    css: { postcss: {} },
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
  },
  root,
);
