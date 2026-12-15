import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');

let app: ElectronApplication;

test.beforeEach(async () => {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
});

test.afterEach(async () => {
  await app?.close();
});

type Hooks = {
  checkTiers(text: string): Promise<void>;
  setForeground(fg: { pid: number; name: string; title: string }): void;
};

const tiersShown = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('/tiers/') && w.isVisible()),
  );

const setForeground = (fg: { pid: number; name: string; title: string }) =>
  app.evaluate((_electron, f) => (globalThis as unknown as { __poe2pc: Hooks }).__poe2pc.setForeground(f), fg);

test('overlays step aside while another app is in front and come back with the game', async () => {
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { setForeground?: unknown } }).__poe2pc?.setForeground), {
      timeout: 15_000,
    })
    .toBe(true);
  await app.evaluate(
    (_electron, t) => (globalThis as unknown as { __poe2pc: Hooks }).__poe2pc.checkTiers(t),
    item('rare-ring.txt'),
  );
  await expect.poll(tiersShown, { timeout: 15_000 }).toBe(true);

  await setForeground({ pid: 1, name: 'chrome', title: 'Google - Chrome' });
  await expect.poll(tiersShown).toBe(false);

  await setForeground({ pid: 2, name: 'PathOfExileSteam', title: 'Path of Exile 2' });
  await expect.poll(tiersShown).toBe(true);
});
