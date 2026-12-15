import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, UNIQUE_SHORTSWORDS, type MockTradeServer } from './mock-trade-server';

/*
 * An unidentified unique could be any unique on its base: the overlay shows
 * them by their art (an unidentified unique wears its own art in the game),
 * names one on hover, and prices the one picked.
 */

const root = join(__dirname, '..');

/** A real unidentified unique Shortsword, copied 2026-12-15. */
const UNID_SHORTSWORD = `Item Class: One Hand Swords
Rarity: Unique
Shortsword
--------
One Hand Sword
Physical Damage: 6-9
Critical Hit Chance: 5.00%
Attacks per Second: 1.55
--------
Requires: Level 6, 11 Str, 11 Dex
--------
Item Level: 79
--------
Unidentified
`;

let server: MockTradeServer;
let app: ElectronApplication | undefined;
let userData: string;

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: userData },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

async function priceCheck(text: string): Promise<Page> {
  const windowPromise = app!.waitForEvent('window');
  await app!.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, text);
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function snapshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}

type Query = { query: { name?: string; type?: string; status: { option: string }; filters?: any } };
const queries = () => server.searches as Query[];
const artSearches = () => queries().filter((q) => q.query.status.option === 'any');
const priceSearches = () => queries().filter((q) => q.query.status.option !== 'any');

test.beforeEach(async () => {
  server = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  await launch();
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

test('picks which unique an unidentified item is by its art', async () => {
  const page = await priceCheck(UNID_SHORTSWORD);
  const tiles = page.locator('.unique-tile');
  const caption = page.locator('.unique-caption');

  // Any, then both unique Shortswords; at first every unique on the base is searched.
  await expect(tiles).toHaveCount(3);
  await expect(tiles.nth(0)).toHaveClass(/\bon\b/);
  await expect(caption).toHaveText('Any of 2 uniques. Pick the art that matches yours.');
  expect(priceSearches()[0]!.query).toMatchObject({ type: 'Shortsword', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } } });
  expect(priceSearches()[0]!.query.name).toBeUndefined();

  // Their art is looked up after the result shows: one search by name each.
  const redbeak = page.locator('.unique-tile[data-unique="Redbeak"]');
  const bluefang = page.locator('.unique-tile[data-unique="Bluefang"]');
  await expect(redbeak.locator('img')).toHaveAttribute('src', UNIQUE_SHORTSWORDS.Redbeak!);
  await expect(bluefang.locator('img')).toHaveAttribute('src', UNIQUE_SHORTSWORDS.Bluefang!);
  expect(artSearches().map((q) => q.query.name).sort()).toEqual(['Bluefang', 'Redbeak']);

  // Hovering a tile names it; leaving it shows the pick again.
  await bluefang.hover();
  await expect(caption).toHaveText('Bluefang');
  await snapshot(page, 'unique-picker-hover');
  await page.locator('#item-name').hover();
  await expect(caption).toHaveText(/Any of 2 uniques/);

  // Picking one prices just that unique.
  const before = priceSearches().length;
  await redbeak.click();
  await expect.poll(() => priceSearches().length).toBe(before + 1);
  expect(priceSearches().at(-1)!.query).toMatchObject({ name: 'Redbeak', type: 'Shortsword' });
  await expect(page.locator('.unique-tile[data-unique="Redbeak"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('.unique-tile[data-unique="Redbeak"] img')).toHaveAttribute('src', UNIQUE_SHORTSWORDS.Redbeak!);
  await expect(page.locator('.unique-caption')).toHaveText('Redbeak');
  await expect(page.locator('.listing').first()).toBeVisible();
  await snapshot(page, 'unique-picker-picked');

  // Any searches them all again.
  await page.locator('.unique-tile[data-unique=""]').click();
  await expect.poll(() => priceSearches().length).toBe(before + 2);
  expect(priceSearches().at(-1)!.query.name).toBeUndefined();

  // The art is kept on disk: after a restart it shows at once, with no lookups.
  expect(existsSync(join(userData, 'unique-art.json'))).toBe(true);
  expect(JSON.parse(readFileSync(join(userData, 'unique-art.json'), 'utf8'))).toEqual({
    Redbeak: UNIQUE_SHORTSWORDS.Redbeak,
    Bluefang: UNIQUE_SHORTSWORDS.Bluefang,
  });
  await app!.close();
  app = undefined;
  const looked = artSearches().length;
  await launch();
  const again = await priceCheck(UNID_SHORTSWORD);
  await expect(again.locator('.unique-tile img')).toHaveCount(2);
  await again.waitForTimeout(500);
  expect(artSearches().length).toBe(looked);
});
