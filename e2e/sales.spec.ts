import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

const root = join(__dirname, '..');
const screenshots = join(__dirname, 'screenshots');
const fetched = JSON.parse(readFileSync(join(root, 'test/fixtures/listings/fetched-items.json'), 'utf8')) as Record<string, Record<string, unknown>[]>;

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let userData: string;

const twoDigits = (n: number) => String(n).padStart(2, '0');
/** "HH:00", some hours from now. */
const hour = (offset: number) => `${twoDigits((new Date().getHours() + offset) % 24)}:00`;

/**
 * Items never price checked, in three tabs, that automatic checks get to in
 * two hours. The mock server doesn't know them, so listings are only looked
 * at by hand.
 */
function seed(): void {
  const now = Date.now();
  const items: Record<string, unknown> = {};
  const add = (raw: Record<string, unknown>, id: string, tab: string, instant: boolean, x: number) => {
    items[id] = {
      id,
      name: raw.name,
      baseType: raw.baseType,
      rarity: 'Rare',
      location: { tab, instant, x, y: 0, w: raw.w, h: raw.h },
      price: { amount: 5 + x, currency: 'exalted' },
      firstSeen: now - 3_600_000,
      lastSeen: now,
      raw,
      valuations: [],
    };
  };
  add(fetched.ring![0]!, 'ring', 'Rings', true, 0);
  add(fetched.bow![0]!, 'bow1', 'Bows ~price', false, 2);
  add(fetched.bow![1]!, 'bow2', 'Bows ~price', false, 4);
  add(fetched.staff![0]!, 'staff', 'Dump', false, 0);
  const book = { account: 'Seller#1234', league: 'Mock League', items, log: [], lastScan: now, queue: { now: [], night: Object.keys(items) } };
  writeFileSync(join(userData, 'sales.json'), JSON.stringify({ version: 1, books: { 'Mock League|seller#1234': book } }));
  writeFileSync(join(userData, 'config.json'), JSON.stringify({ sales: { account: 'Seller#1234', nightStart: hour(2), nightEnd: hour(4), scanMinutes: 0 } }));
}

const saved = () => (JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')) as { sales: Record<string, unknown> }).sales;

test.beforeEach(async () => {
  mkdirSync(screenshots, { recursive: true });
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  seed();
  trade = await startMockTradeServer();
  ninja = await startNinja();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-filters-')),
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

async function openSettings(): Promise<Page> {
  await app.evaluate(() => (globalThis as any).__poe2pc.openSales());
  const page = await appPage(app, '/sales/');
  await page.setViewportSize({ width: 1240, height: 860 });
  await expect(page.locator('.row')).toHaveCount(4);
  await page.locator('#open-settings').click();
  await expect(page.locator('.set-head')).toHaveText('Price checks');
  return page;
}

const tab = (page: Page, name: string) => page.locator('.tab-check', { hasText: name }).locator('input');

test('price check settings: hours, tabs and how often, saved as they change', async () => {
  const page = await openSettings();
  const status = page.locator('.set-status').first();
  await expect(status).toContainText('4 waiting, from');

  // A tab left out leaves the queue, the buttons' count and the sidebar's row says so.
  await tab(page, 'Dump').uncheck();
  await expect(status).toContainText('3 waiting');
  await expect(page.locator('.act .badge')).toHaveText('3');
  await expect(page.locator('.place.skipped')).toContainText('Dump');
  await expect.poll(() => saved().skipTabs).toEqual(['Dump']);
  // Once the drawer has slid open.
  await expect.poll(async () => (await page.locator('.drawer').boundingBox())!.width).toBe(400);
  await page.screenshot({ path: join(screenshots, 'sales-settings.png') });

  // Typing a time saves it once, and keeps the field while the page updates around it.
  const from = page.locator('input.time').first();
  await from.fill(hour(3));
  await expect.poll(() => saved().nightStart).toBe(hour(3));
  await expect(from).toBeFocused();

  await page.locator('[data-k="recheck"]').selectOption({ label: 'Every day' });
  await page.locator('[data-k="scan"]').selectOption({ label: 'Every 2 hours' });
  await expect.poll(() => [saved().recheckHours, saved().scanMinutes]).toEqual([24, 120]);

  await page.locator('[data-k="none"]').click();
  await expect(page.locator('.tab-check input:checked')).toHaveCount(0);
  await expect(page.locator('.act .badge')).toHaveCount(0);
  await page.locator('[data-k="all"]').click();
  await expect(page.locator('.tab-check input:checked')).toHaveCount(3);
  await expect(status).toContainText('4 waiting');

  // Off: nothing waits any more, and Esc closes the drawer.
  await page.locator('[data-k="auto"]').uncheck();
  await expect(status).toContainText('Off.');
  await expect(page.locator('.stat.night')).toHaveCount(0);
  await expect.poll(() => saved().autoCheck).toBe(false);
  await page.screenshot({ path: join(screenshots, 'sales-settings-off.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('.set-head')).toHaveCount(0);
  expect(trade.searches).toHaveLength(0);
});

test('checks as found, in the picked tabs only, until switched off', async () => {
  test.setTimeout(60_000);
  const page = await openSettings();
  await tab(page, 'Dump').uncheck();
  await tab(page, 'Bows').uncheck();
  await page.locator('[data-k="when-false"]').click();
  const cheapest = (name: string) => page.locator('.row', { hasText: name }).locator('td').nth(3);
  await expect(cheapest('Hypnotic Twirl').locator('.money')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.set-status').first()).toHaveText('Nothing waiting.', { timeout: 15_000 });
  await expect(cheapest('Onslaught Chant')).toHaveText('—');

  // A tab ticked again starts on its items; switching off stops after the one being checked.
  await tab(page, 'Bows').check();
  await expect(page.locator('.dock.show')).toBeVisible();
  await page.locator('[data-k="auto"]').uncheck();
  await expect(page.locator('.dock.show')).toHaveCount(0, { timeout: 20_000 });
  const searches = trade.searches.length;
  await page.waitForTimeout(1_000);
  expect(trade.searches).toHaveLength(searches);
  await expect(cheapest('Morbid Branch')).toHaveText('—');
});
