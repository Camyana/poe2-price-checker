import { defineConfig } from '@playwright/test';

// The pages open with every control showing (view-mode.ts); a test that wants
// a new player's view passes POE2PC_VIEW=simple itself.
process.env.POE2PC_VIEW ??= 'advanced';

// End-to-end tests: launch the real Electron app against a mock trade API.
// Run `npm run test:e2e` (it builds first).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1, // One Electron instance at a time; the app holds a single-instance lock.
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { trace: 'retain-on-failure' },
});
