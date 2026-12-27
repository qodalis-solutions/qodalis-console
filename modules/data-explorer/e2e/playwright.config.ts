import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

// Run with a Playwright installed outside the repo, see README.md. Everything about the server comes from the environment.
export default defineConfig({
  testDir: __dirname,
  testMatch: '**/*.e2e.ts',
  globalSetup: join(__dirname, 'global-setup.ts'),
  globalTeardown: join(__dirname, 'global-teardown.ts'),
  outputDir: process.env.E2E_OUTPUT ?? 'test-results',
  // One server, one set of test databases: the specs share them, so they run one after the other
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    viewport: { width: 1440, height: 900 },
    storageState: process.env.E2E_STATE ?? 'e2e-state.json',
    trace: 'off',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
});
