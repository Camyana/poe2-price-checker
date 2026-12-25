import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
let server: MockTradeServer;
let app: ElectronApplication;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')) },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

// 2026-12-24: the player doesn't care whether a mod is fractured or desecrated.
test('shows fractured and desecrated mods like any other prefix or suffix', async () => {
  const windowPromise = app.waitForEvent('window');
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, readFileSync(join(root, 'test/fixtures/items/rare-amulet-quality-advanced.txt'), 'utf8'));
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');

  const line = (text: string) => page.locator('.tt-line', { has: page.locator('.tt-text', { hasText: text }) });
  for (const text of ['+26% to Lightning Resistance', '+103 to maximum Life']) {
    await expect(line(text)).toHaveClass(/tone-explicit/);
    await expect(line(text).locator('.tt-tag')).toHaveCount(0);
  }
});
