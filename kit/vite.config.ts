import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** ESM library: the kit (index), the Tailwind preset and the test helpers (testing); React stays the extension's own (peer dependency). */
export default defineConfig({
  plugins: [react()],
  define: { __QD_KIT_VERSION__: JSON.stringify(version) },
  build: {
    lib: {
      entry: { index: 'src/index.ts', 'tailwind-preset': 'src/theme/tailwind-preset.ts', testing: 'src/testing.tsx', vite: 'src/vite/index.ts' },
      formats: ['es'],
    },
    rollupOptions: {
      external: [/^node:/, 'esbuild', 'vite', 'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@testing-library/react', /^@codemirror\//, /^@lezer\//],
    },
    sourcemap: true,
    emptyOutDir: true,
  },
});
