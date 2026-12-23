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

// 2026-12-23: an amulet giving +4 to Melee Skills (a +3 roll and 34% attack
// quality) was searched as +3.
test('searches a mod at what catalyst quality raises it to', async () => {
  const windowPromise = app.waitForEvent('window');
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, readFileSync(join(root, 'test/fixtures/items/rare-amulet-quality-advanced.txt'), 'utf8'));
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');

  const melee = page.locator('.tt-line', { has: page.locator('.tt-text', { hasText: 'Melee Skills' }) });
  await expect(melee).toContainText('+4 to Level of all Melee Skills');
  await expect(melee).toHaveAttribute('aria-checked', 'true');
  await expect(melee.locator('.tt-gutter')).toHaveText('S1');
  await expect(melee.locator('.tt-tag')).toHaveText('34% increased');
  await expect(melee.locator('.tt-tag')).toHaveAttribute('title', /Rolled "\+3 to Level of all Melee Skills"/);
  await expect(melee.getByRole('textbox').or(melee.locator('input')).first()).toHaveValue('4');
  await expect(page.locator('.listing')).toHaveCount(5);

  const filters = (server.searches[0] as any).query.stats[0].filters;
  expect(filters).toContainEqual(expect.objectContaining({ id: 'explicit.stat_9187492', value: { min: 4 } }));

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots/quality-raised.png') });
});
