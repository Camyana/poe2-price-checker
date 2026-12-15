import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

// The price overlay must leave the keyboard with the game, so Ctrl+click in
// the game (sell, disenchant) still has Ctrl while the overlay is up. Only a
// number field borrows the keyboard, and closing gives it back.

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');

let server: MockTradeServer;
let app: ElectronApplication;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

async function priceCheck(text: string): Promise<Page> {
  const windowPromise = app.waitForEvent('window');
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, text);
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

/** Whether the price overlay window can take focus right now. */
const focusable = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('/renderer/index.html'))!
      .isFocusable(),
  );

test('leaves the keyboard to the game until a number field is clicked', async () => {
  const page = await priceCheck(item('rare-body-quality.txt'));
  const armour = page.locator('.tt-line', { has: page.locator('.tt-text', { hasText: /^Armour/ }) });
  await expect(armour.locator('input[type=number]').first()).toBeVisible();
  expect(await focusable()).toBe(false);

  // Lines switch by mouse without taking the keyboard.
  await armour.locator('.tt-text').click();
  await expect(armour).toHaveAttribute('aria-checked', 'false');
  // Its boxes stay in view, greyed out and disabled while it is off.
  await expect(armour.locator('input[type=number]').first()).toBeDisabled();
  await armour.locator('.tt-text').click();
  await expect(armour).toHaveAttribute('aria-checked', 'true');
  await expect(armour.locator('input[type=number]').first()).toBeEnabled();
  expect(await focusable()).toBe(false);

  // A number field borrows it, so you can type a min.
  await armour.locator('input[type=number]').first().click();
  await expect.poll(focusable).toBe(true);
  await armour.locator('input[type=number]').first().fill('900');
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  expect((server.searches[1] as any).query.filters.equipment_filters.filters).toEqual({ ar: { min: 900 } });

  // Closing gives it back.
  await page.keyboard.press('Escape');
  await expect.poll(focusable).toBe(false);
});
