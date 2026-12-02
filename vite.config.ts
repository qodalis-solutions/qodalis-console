import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { cspPlugin } from './csp';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://localhost:8047';

export default defineConfig({
  // The Content-Security-Policy of the built index.html (csp.ts; not in dev, where Vite needs inline scripts and HMR)
  plugins: [react(), cspPlugin()],
  // Given to extensions (context.dashboardVersion)
  define: { __CONSOLE_VERSION__: JSON.stringify(version) },
  resolve: {
    // The kit (kit/) is used from its source, not its build
    // The kit from its sources (exact matches: `/testing` is its own entry)
    alias: [
      { find: /^@qodalis\/cli-server-dashboard-kit$/, replacement: fileURLToPath(new URL('./kit/src/index.ts', import.meta.url)) },
      { find: /^@qodalis\/cli-server-dashboard-kit\/testing$/, replacement: fileURLToPath(new URL('./kit/src/testing.tsx', import.meta.url)) },
    ],
  },
  base: '/qcli/admin/',
  test: {
    setupFiles: ['src/test/setup.ts'],
    // The portal (portal/) is its own workspace with its own config: `npm test -w portal`
    exclude: [...configDefaults.exclude, 'portal/**', 'kit/example/**'],
  },
  server: {
    proxy: {
      '/api': proxyTarget,
      // The server's color scheme (admin plugin `theme` option)
      '/qcli/admin/theme.json': proxyTarget,
      // Plugins' pages (extension.js/.css) are served by their plugins outside the dashboard's base
      '^/qcli/(?!admin/)': proxyTarget,
      '/ws': {
        target: proxyTarget.replace(/^http/, 'ws'),
        ws: true,
      },
    },
  },
});
