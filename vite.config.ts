import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { cspPlugin } from './csp';
import { messagesPlugin } from './tools/vite-messages';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://localhost:8047';

export default defineConfig({
  // The Content-Security-Policy of the built index.html (csp.ts; not in dev, where Vite needs inline scripts and HMR)
  plugins: [react(), cspPlugin(), messagesPlugin()],
  // Given to extensions (context.dashboardVersion)
  define: { __CONSOLE_VERSION__: JSON.stringify(version), __QD_KIT_VERSION__: JSON.stringify(version) },
  resolve: {
    // The kit (kit/) is used from its source, not its build
    // The kit from its sources (exact matches: `/testing` is its own entry)
    alias: [
      { find: /^@qodalis\/console-kit$/, replacement: fileURLToPath(new URL('./kit/src/index.ts', import.meta.url)) },
      { find: /^@qodalis\/console-kit\/testing$/, replacement: fileURLToPath(new URL('./kit/src/testing.tsx', import.meta.url)) },
    ],
  },
  base: '/qd/admin/',
  test: {
    setupFiles: ['src/test/setup.ts'],
    // A whole run uses every core: a test that takes 300 ms alone can take seconds inside it. A real hang still fails, only later.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The panel's own packages are compiled with the tests (CliPanelTab.test.tsx mocks xterm.js under them)
    server: { deps: { inline: [/@qodalis\/(react-cli|cli-panel|cli)\b/] } },
    // The portal (portal/) is its own workspace with its own config: `npm test -w portal`
    exclude: [...configDefaults.exclude, 'portal/**', 'kit/example/**'],
  },
  server: {
    proxy: {
      '/api': proxyTarget,
      // The server's color scheme (admin plugin `theme` option)
      '/qd/admin/theme.json': proxyTarget,
      // Plugins' pages (extension.js/.css) are served by their plugins outside the Console's base
      '^/qd/(?!admin/)': proxyTarget,
      '/ws': {
        target: proxyTarget.replace(/^http/, 'ws'),
        ws: true,
      },
    },
  },
});
