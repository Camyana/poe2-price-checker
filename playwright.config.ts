import { defineConfig } from '@playwright/test';

// End-to-end tests: launch the real Electron app against a mock trade API.
// Run `npm run test:e2e` (it builds first).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1, // One Electron instance at a time; the app holds a single-instance lock.
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { trace: 'retain-on-failure' },
});
