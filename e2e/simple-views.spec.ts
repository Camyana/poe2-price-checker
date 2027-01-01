import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appPage } from './app-page';
import { startNinja } from './mock-ninja';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

// What a new player sees: the pages' Simple views, and the switch to Advanced
// (view-mode.ts). Every other spec runs in Advanced (playwright.config.ts).
const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;

async function launch(seed?: (userData: string) => void): Promise<void> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  const userData = mkdtempSync(join(tmpdir(), 'poe2pc-simple-'));
  seed?.(userData);
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_VIEW: 'simple',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: userData,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
    } as Record<string, string>,
  });
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__poe2pc)).toBe(true);
}
const hook = (name: string, ...args: unknown[]) =>
  app.evaluate((_e, [n, a]) => (globalThis as any).__poe2pc[n as string](...(a as unknown[])), [name, args] as const);

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

async function overlay(): Promise<Page> {
  const find = () => app.windows().find((w) => w.url().includes('/renderer/index.html'));
  await expect.poll(() => !!find()).toBe(true);
  return find()!;
}

test('price check: the price first, the stats it matched on, and every filter one click away', async () => {
  await launch();
  await hook('checkText', item('rare-ring.txt'));
  const page = await overlay();
  await expect(page.locator('.simple-price')).toBeVisible();
  await expect(page.locator('.simple-results')).toContainText('on sale');
  const lines = await page.locator('.tt-line').count();
  // The switch names the view it goes to.
  await expect(page.locator('#view-switch .on')).toHaveText('Simple');
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('#view-switch .on')).toHaveText('Advanced');
  await expect(page.locator('.simple-price')).toHaveCount(0);
  await expect(page.locator('.listing-head').first()).toBeVisible();
  expect(await page.locator('.tt-line').count()).toBeGreaterThanOrEqual(lines);
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('.simple-price')).toBeVisible();
});

test('currency exchange opens on the most traded items, as picture tiles', async () => {
  await launch();
  await hook('openCurrencyExchange');
  const page = await appPage(app, '/currency-exchange/');
  await expect(page.locator('body')).toHaveClass(/\bsimple\b/);
  await expect(page.locator('.row').first()).toBeVisible();
  const few = await page.locator('.row').count();
  expect(few).toBeLessThanOrEqual(40);
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('body')).toHaveClass(/\badvanced\b/);
});

test('valuable bases are cards with a price', async () => {
  await launch();
  await hook('openBaseValues');
  const page = await appPage(app, '/base-values/');
  await expect(page.locator('.base-card').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.lead')).toBeVisible();
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('.base-card')).toHaveCount(0);
});

test('my sales says in words if a price is right', async () => {
  await launch((userData) => {
    const raw = (JSON.parse(readFileSync(join(root, 'test/fixtures/listings/fetched-items.json'), 'utf8')) as Record<string, Record<string, unknown>[]>).ring![0]!;
    const now = Date.now();
    const ex = (amount: number) => ({ amount, currency: 'exalted' });
    const valuation = { v: 2, at: now - 60_000, value: ex(12), exalted: 12, low: ex(10), lowExalted: 10, high: ex(16), highExalted: 16, asks: [10, 12, 16], matches: 40, reliability: 'high' };
    const ring = { id: 'ring', name: raw.name, baseType: raw.baseType, rarity: 'Rare', location: { tab: 'Rings', instant: true, x: 0, y: 0, w: raw.w, h: raw.h }, price: ex(30), firstSeen: now - 60_000, lastSeen: now, raw, valuations: [valuation] };
    writeFileSync(join(userData, 'sales.json'), JSON.stringify({ version: 1, books: { 'Mock League|seller#1234': { account: 'Seller#1234', league: 'Mock League', items: { ring }, log: [], lastScan: now, queue: { now: [], night: [] } } } }));
    writeFileSync(join(userData, 'config.json'), JSON.stringify({ sales: { account: 'Seller#1234', autoCheck: false, scanMinutes: 0 } }));
  });
  await hook('openSales');
  const page = await appPage(app, '/sales/');
  const card = page.locator('.sale-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('You ask');
  await expect(card).toContainText('Too high');
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('.sale-card')).toHaveCount(0);
  await expect(page.locator('.row').first()).toContainText('200%');
});

test('money guides: pick what fits you, then a farm with the steps first', async () => {
  await launch();
  await hook('openMoneyGuides');
  const page = await appPage(app, '/money-guides/');
  await expect(page.locator('.farm').first()).toBeVisible();
  const all = await page.locator('.farm').count();
  await page.locator('.sit', { hasText: 'New to endgame' }).click();
  const picks = await page.locator('.farm').count();
  expect(picks).toBeLessThan(all);
  await page.locator('.farm').first().click();
  await expect(page.locator('.block-title').first()).toHaveText('How to run it');
  // The Atlas is drawn when asked for.
  await expect(page.locator('.atlas-holder')).toHaveCount(0);
  await page.locator('.fold > summary').click();
  await expect(page.locator('.atlas-holder')).toBeVisible();
  await page.locator('.back').click();
  // Back where the farm was picked.
  await expect(page.locator('.farm')).toHaveCount(picks);
  await page.locator('#view-switch .view-option:not(.on)').click();
  await expect(page.locator('.tier-table')).toBeVisible();
});
